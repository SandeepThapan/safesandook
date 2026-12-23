package com.safesandook.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Turns the limits back on after the phone restarts or the app is updated. */
public class StartReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) AppLimits.sync(context);
    }
}
