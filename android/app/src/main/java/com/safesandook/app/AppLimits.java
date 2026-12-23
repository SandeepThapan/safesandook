package com.safesandook.app;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Process;
import android.provider.Settings;
import android.util.Log;
import androidx.core.content.ContextCompat;
import java.util.Calendar;
import java.util.HashMap;
import java.util.Map;

/** The saved limits, and the checks shared by the screen and the background service. */
final class AppLimits {

    private AppLimits() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("app_limits", Context.MODE_PRIVATE);
    }

    /** Package name to minutes per day. */
    static Map<String, Integer> all(Context c) {
        Map<String, Integer> out = new HashMap<>();
        for (Map.Entry<String, ?> e : prefs(c).getAll().entrySet()) if (e.getValue() instanceof Integer) out.put(e.getKey(), (Integer) e.getValue());
        return out;
    }

    /** 0 minutes removes the limit. */
    static void set(Context c, String pkg, int minutes) {
        SharedPreferences.Editor e = prefs(c).edit();
        if (minutes > 0) e.putInt(pkg, minutes);
        else e.remove(pkg);
        e.commit();
        sync(c);
    }

    static void clear(Context c) {
        prefs(c).edit().clear().commit();
        sync(c);
    }

    /** Runs the service only while there is a limit to watch. */
    static void sync(Context c) {
        Intent i = new Intent(c, LimitService.class);
        try {
            if (all(c).isEmpty()) c.stopService(i);
            else ContextCompat.startForegroundService(c, i);
        } catch (RuntimeException e) {
            // Android can refuse a start from the background. Opening the app tries again.
            Log.w("AppLimits", "Service not started", e);
        }
    }

    static boolean canSeeUsage(Context c) {
        AppOpsManager ops = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName()) == AppOpsManager.MODE_ALLOWED;
    }

    static boolean canCover(Context c) {
        return Settings.canDrawOverlays(c);
    }

    static long midnight() {
        Calendar d = Calendar.getInstance();
        d.set(Calendar.HOUR_OF_DAY, 0);
        d.set(Calendar.MINUTE, 0);
        d.set(Calendar.SECOND, 0);
        d.set(Calendar.MILLISECOND, 0);
        return d.getTimeInMillis();
    }

    /** Today's usage from the start. Looks back before midnight to catch an app that was already open then. */
    static UsageTracker today(Context c, long now) {
        UsageTracker t = new UsageTracker(midnight());
        feed(c, t, t.from - 12 * 3600000L, now);
        return t;
    }

    /** Adds the events in a time window. Returns the time of the last one, or 0 if there were none. */
    static long feed(Context c, UsageTracker t, long from, long to) {
        UsageStatsManager m = (UsageStatsManager) c.getSystemService(Context.USAGE_STATS_SERVICE);
        UsageEvents events = m.queryEvents(from, to);
        long last = 0;
        if (events == null) return last;
        UsageEvents.Event e = new UsageEvents.Event();
        while (events.getNextEvent(e)) {
            last = e.getTimeStamp();
            t.add(e.getEventType(), e.getPackageName(), e.getClassName(), last);
        }
        return last;
    }

    static String name(Context c, String pkg) {
        PackageManager pm = c.getPackageManager();
        try {
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    static String duration(int minutes) {
        int h = minutes / 60, m = minutes % 60;
        String hours = h == 1 ? "1 hour" : h + " hours", mins = m == 1 ? "1 minute" : m + " minutes";
        return h == 0 ? mins : m == 0 ? hours : hours + " " + mins;
    }
}
