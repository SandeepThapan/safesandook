package com.safesandook.app;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import android.telecom.TelecomManager;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** Lets the App limits screen talk to Android. */
@CapacitorPlugin(name = "AppLimits")
public class AppLimitsPlugin extends Plugin {

    @Override
    public void load() {
        AppLimits.sync(getContext());
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        boolean usage = AppLimits.canSeeUsage(c);
        long now = System.currentTimeMillis();
        UsageTracker today = usage ? AppLimits.today(c, now) : null;
        JSArray limits = new JSArray();
        for (Map.Entry<String, Integer> e : AppLimits.all(c).entrySet()) {
            JSObject o = app(e.getKey(), AppLimits.name(c, e.getKey()));
            o.put("minutes", e.getValue());
            o.put("used", today == null ? 0 : today.used(e.getKey(), now) / 60000);
            limits.put(o);
        }
        JSObject r = new JSObject();
        r.put("usage", usage);
        r.put("overlay", AppLimits.canCover(c));
        r.put("battery", c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()));
        r.put("limits", limits);
        call.resolve(r);
    }

    /** Apps with an icon in the launcher, leaving out those that must always open. */
    @PluginMethod
    public void apps(PluginCall call) {
        Context c = getContext();
        PackageManager pm = c.getPackageManager();
        Set<String> skip = new HashSet<>();
        skip.add(c.getPackageName());
        TelecomManager phone = c.getSystemService(TelecomManager.class);
        if (phone != null) skip.add(phone.getDefaultDialerPackage());
        for (ResolveInfo i : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)) skip.add(i.activityInfo.packageName);
        for (ResolveInfo i : pm.queryIntentActivities(new Intent(Settings.ACTION_SETTINGS), 0)) skip.add(i.activityInfo.packageName);
        JSArray list = new JSArray();
        for (ResolveInfo i : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            String pkg = i.activityInfo.packageName;
            if (skip.add(pkg)) list.put(app(pkg, AppLimits.name(c, pkg)));
        }
        JSObject r = new JSObject();
        r.put("apps", list);
        call.resolve(r);
    }

    @PluginMethod
    public void setLimit(PluginCall call) {
        String pkg = call.getString("pkg");
        Integer minutes = call.getInt("minutes");
        if (pkg == null || pkg.isEmpty() || minutes == null || minutes < 0 || minutes > 1440) {
            call.reject("This limit is not valid.");
            return;
        }
        AppLimits.set(getContext(), pkg, minutes);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        AppLimits.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String which = call.getString("which", "");
        String action = "usage".equals(which) ? Settings.ACTION_USAGE_ACCESS_SETTINGS
            : "overlay".equals(which) ? Settings.ACTION_MANAGE_OVERLAY_PERMISSION : Settings.ACTION_APPLICATION_DETAILS_SETTINGS;
        Uri self = Uri.parse("package:" + getContext().getPackageName());
        try {
            getActivity().startActivity(new Intent(action, self));
        } catch (ActivityNotFoundException | SecurityException e) {
            // Some phones only have the full list, not a page for one app.
            try {
                getActivity().startActivity(new Intent(action));
            } catch (ActivityNotFoundException | SecurityException e2) {
                call.reject("Could not open this page. Find SafeSandook in your phone's settings.");
                return;
            }
        }
        call.resolve();
    }

    private JSObject app(String pkg, String name) {
        JSObject o = new JSObject();
        o.put("pkg", pkg);
        o.put("name", name);
        o.put("icon", icon(pkg));
        return o;
    }

    private String icon(String pkg) {
        try {
            Drawable d = getContext().getPackageManager().getApplicationIcon(pkg);
            Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888);
            d.setBounds(0, 0, 96, 96);
            d.draw(new Canvas(b));
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
            b.recycle();
            return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (PackageManager.NameNotFoundException | RuntimeException e) {
            return "";
        }
    }
}
