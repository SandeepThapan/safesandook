package com.safesandook.app;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/** Adds up how long each app was on screen since a moment (midnight). Plain Java, so it can be unit tested. */
class UsageTracker {

    // Same numbers as android.app.usage.UsageEvents.Event.
    static final int RESUMED = 1, PAUSED = 2, SCREEN_OFF = 16, STOPPED = 23, DESTROYED = 24, SHUTDOWN = 26, STARTUP = 27;
    /** "Stopped" for an old screen can arrive just after a new screen of the same class opened. Ignore it then. */
    private static final long LATE_STOP = 15000;

    final long from;
    private long last;
    private final Map<String, Long> total = new HashMap<>();
    private final Map<String, Long> started = new HashMap<>();
    private final Map<String, Map<String, Long>> screens = new HashMap<>();

    UsageTracker(long from) {
        this.from = from;
    }

    /** Events must arrive in time order. */
    void add(int type, String pkg, String screen, long at) {
        long before = last;
        last = at;
        if (type == SCREEN_OFF || type == SHUTDOWN) closeAll(at);
        // The phone died without a goodbye: don't count the time it was off.
        else if (type == STARTUP) closeAll(before);
        if (pkg == null) return;
        String key = screen == null ? "" : screen;
        if (type == RESUMED) {
            screens.computeIfAbsent(pkg, k -> new HashMap<>()).put(key, at);
            started.putIfAbsent(pkg, at);
        } else if (type == PAUSED || type == STOPPED || type == DESTROYED) {
            Map<String, Long> open = screens.get(pkg);
            Long since = open == null ? null : open.get(key);
            if (since == null || (type != PAUSED && at - since < LATE_STOP)) return;
            open.remove(key);
            if (open.isEmpty()) close(pkg, at);
        }
    }

    boolean isOpen(String pkg) {
        return started.containsKey(pkg);
    }

    long used(String pkg, long now) {
        Long done = total.get(pkg), since = started.get(pkg);
        return (done == null ? 0 : done) + (since == null ? 0 : span(since, now));
    }

    private long span(long a, long b) {
        return Math.max(0, b - Math.max(a, from));
    }

    private void close(String pkg, long at) {
        screens.remove(pkg);
        Long since = started.remove(pkg);
        if (since != null) total.merge(pkg, span(since, at), Long::sum);
    }

    private void closeAll(long at) {
        for (String pkg : new ArrayList<>(started.keySet())) close(pkg, at);
    }
}
