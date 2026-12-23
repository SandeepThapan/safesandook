package com.safesandook.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class UsageTrackerTest {

    private static final long MIN = 60000, DAY = 1000 * MIN;
    private static final String IG = "com.instagram.android";
    private final UsageTracker t = new UsageTracker(DAY);

    @Test
    public void addsVisitsAndTheOneStillOpen() {
        t.add(UsageTracker.RESUMED, IG, "Main", DAY + 10 * MIN);
        t.add(UsageTracker.PAUSED, IG, "Main", DAY + 30 * MIN);
        assertFalse(t.isOpen(IG));
        t.add(UsageTracker.RESUMED, IG, "Main", DAY + 100 * MIN);
        assertTrue(t.isOpen(IG));
        assertEquals(25 * MIN, t.used(IG, DAY + 105 * MIN));
    }

    @Test
    public void countsOnlyAfterMidnight() {
        t.add(UsageTracker.RESUMED, IG, "Main", DAY - 50 * MIN);
        assertEquals(5 * MIN, t.used(IG, DAY + 5 * MIN));
        t.add(UsageTracker.PAUSED, IG, "Main", DAY + 7 * MIN);
        assertEquals(7 * MIN, t.used(IG, DAY + 60 * MIN));
    }

    @Test
    public void lateStopOfAnOldScreenDoesNotCloseTheNewOne() {
        t.add(UsageTracker.RESUMED, IG, "Profile", DAY);
        t.add(UsageTracker.PAUSED, IG, "Profile", DAY + MIN);
        t.add(UsageTracker.RESUMED, IG, "Profile", DAY + MIN + 10);
        t.add(UsageTracker.STOPPED, IG, "Profile", DAY + MIN + 500);
        assertTrue(t.isOpen(IG));
    }

    @Test
    public void crashAndScreenOffStopTheCount() {
        t.add(UsageTracker.RESUMED, IG, "Main", DAY);
        t.add(UsageTracker.DESTROYED, IG, "Main", DAY + 2 * MIN);
        assertFalse(t.isOpen(IG));
        t.add(UsageTracker.RESUMED, IG, "Main", DAY + 10 * MIN);
        t.add(UsageTracker.SCREEN_OFF, "android", null, DAY + 11 * MIN);
        assertEquals(3 * MIN, t.used(IG, DAY + 90 * MIN));
    }

    @Test
    public void phoneSwitchedOffIsNotCounted() {
        t.add(UsageTracker.RESUMED, IG, "Main", DAY);
        t.add(UsageTracker.RESUMED, "other", "Main", DAY + 4 * MIN);
        t.add(UsageTracker.STARTUP, "android", null, DAY + 300 * MIN);
        assertEquals(4 * MIN, t.used(IG, DAY + 301 * MIN));
    }
}
