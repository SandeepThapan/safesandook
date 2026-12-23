package com.safesandook.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import java.util.Map;

/** Watches the limited apps while the screen is on, and covers one when its time for today is used up. */
public class LimitService extends Service {

    private static final String CHANNEL = "app_limits";
    private static final int NOTE_ID = 9001;
    private static final long TICK = 1500, RECOUNT = 60000, COVER_FOR = 8000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private HandlerThread thread;
    private Handler worker;
    private volatile boolean stopped;

    // Used only on the worker thread.
    private UsageTracker tracker;
    private long lastEvent, countedAt;

    // Used only on the main thread.
    private View cover;
    private long coveredAt;
    private Boolean noteOk;

    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            worker.removeCallbacks(tick);
            if (Intent.ACTION_SCREEN_ON.equals(i.getAction())) worker.post(tick);
        }
    };

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (stopped) return;
            try {
                check();
            } catch (RuntimeException e) {
                Log.w("AppLimits", "Check failed", e);
            }
            worker.removeCallbacks(this);
            if (!stopped && getSystemService(PowerManager.class).isInteractive()) worker.postDelayed(this, TICK);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "App limits", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        thread = new HandlerThread("app-limits");
        thread.start();
        worker = new Handler(thread.getLooper());
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_SCREEN_OFF);
        registerReceiver(screen, f);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean ok = allowed();
        try {
            startForeground(NOTE_ID, note(ok));
            noteOk = ok;
        } catch (RuntimeException e) {
            Log.w("AppLimits", "Not allowed to run in the background", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        worker.removeCallbacks(tick);
        worker.post(tick);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        unregisterReceiver(screen);
        thread.quitSafely();
        main.removeCallbacksAndMessages(null);
        uncover();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private boolean allowed() {
        return AppLimits.canSeeUsage(this) && AppLimits.canCover(this);
    }

    private void check() {
        boolean ok = allowed();
        String blocked = null;
        int minutes = 0;
        if (ok) {
            long now = System.currentTimeMillis();
            count(now);
            for (Map.Entry<String, Integer> e : AppLimits.all(this).entrySet()) {
                if (tracker.isOpen(e.getKey()) && tracker.used(e.getKey(), now) >= e.getValue() * 60000L) {
                    blocked = e.getKey();
                    minutes = e.getValue();
                    break;
                }
            }
        } else tracker = null;
        final String name = blocked == null ? null : AppLimits.name(this, blocked);
        final int limit = minutes;
        main.post(() -> show(ok, name, limit));
    }

    /** Reads only new events, with a full recount each minute, at midnight and when the clock is changed. */
    private void count(long now) {
        if (tracker == null || tracker.from != AppLimits.midnight() || Math.abs(now - countedAt) > RECOUNT) {
            tracker = AppLimits.today(this, now);
            lastEvent = now;
            countedAt = now;
            return;
        }
        long last = AppLimits.feed(this, tracker, lastEvent, now);
        if (last > 0) lastEvent = last + 1;
    }

    private void show(boolean ok, String name, int minutes) {
        if (stopped) return;
        if (noteOk == null || noteOk != ok) {
            noteOk = ok;
            getSystemService(NotificationManager.class).notify(NOTE_ID, note(ok));
        }
        if (name != null) {
            cover(name, minutes);
            goHome();
        } else if (cover != null && SystemClock.elapsedRealtime() - coveredAt > COVER_FOR) {
            // The app is closed now. Don't stay on top of a phone call or anything else.
            uncover();
        }
    }

    private Notification note(boolean ok) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_sandook)
            .setColor(0xFF1F5A4C)
            .setContentTitle(ok ? "App limits are on" : "App limits are not working")
            .setContentText(ok ? "Counting today's use of your limited apps" : "A permission is missing. Open SafeSandook to fix it.")
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }

    /** Leaving the app also stops its video and sound. */
    private void goHome() {
        try {
            startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            Log.w("AppLimits", "Could not go to the home screen", e);
        }
    }

    private void cover(String name, int minutes) {
        if (cover != null) return;
        int pad = dp(28);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(0xFF1F5A4C);
        box.setClickable(true);
        box.addView(text("Time's up", 36, true, Color.WHITE));
        TextView info = text("You have used " + name + " for " + AppLimits.duration(minutes) + " today. It is locked until midnight.", 19, false, 0xFFD3E2DB);
        info.setPadding(0, dp(12), 0, dp(32));
        box.addView(info);
        Button ok = new Button(this);
        ok.setText("OK");
        ok.setAllCaps(false);
        ok.setTextSize(19);
        ok.setTextColor(0xFF1F5A4C);
        ok.setBackgroundColor(0xFFF0F5F2);
        ok.setOnClickListener(v -> uncover());
        box.addView(ok, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(58)));

        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, type,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.OPAQUE);
        if (Build.VERSION.SDK_INT >= 30) {
            p.setFitInsetsTypes(0);
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        }
        try {
            getSystemService(WindowManager.class).addView(box, p);
            cover = box;
            coveredAt = SystemClock.elapsedRealtime();
        } catch (RuntimeException e) {
            Log.w("AppLimits", "Could not show the lock screen", e);
        }
    }

    private void uncover() {
        if (cover == null) return;
        getSystemService(WindowManager.class).removeView(cover);
        cover = null;
    }

    private TextView text(String s, int size, boolean bold, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private int dp(int n) {
        return Math.round(n * getResources().getDisplayMetrics().density);
    }
}
