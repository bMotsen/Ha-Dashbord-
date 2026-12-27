package dk.elpris.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.junit.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

public class PriceMathTest {

    private static List<Interval> hourly(Instant t0, double... values) {
        List<Interval> out = new ArrayList<>();
        for (int i = 0; i < values.length; i++) {
            Instant s = t0.plusSeconds(3600L * i);
            out.add(new Interval(s, s.plusSeconds(3600), values[i]));
        }
        return out;
    }

    @Test
    public void forDayUsesDanishDate() {
        // 23:15 UTC den 27. er 00:15 dansk tid den 28.
        Interval iv = new Interval(Instant.parse("2026-12-27T23:15:00Z"), Instant.parse("2026-12-27T23:30:00Z"), 0.2);
        List<Interval> all = new ArrayList<>();
        all.add(iv);

        assertEquals(1, PriceMath.forDay(all, LocalDate.parse("2026-12-28")).size());
        assertEquals(0, PriceMath.forDay(all, LocalDate.parse("2026-12-27")).size());
    }

    @Test
    public void clockIsShownInDanishTimeWithDot() {
        assertEquals("14.05", PriceMath.clock(Instant.parse("2026-12-27T13:05:00Z")));
    }

    @Test
    public void currentFindsIntervalThatContainsNow() {
        List<Interval> all = hourly(Instant.parse("2026-12-27T10:00:00Z"), 0.1, 0.2, 0.3);
        assertEquals(0.2, PriceMath.current(all, Instant.parse("2026-12-27T11:30:00Z")).kwh, 1e-9);
        assertNull(PriceMath.current(all, Instant.parse("2026-12-27T13:00:00Z")));
    }

    @Test
    public void levelsSplitDayIntoThirds() {
        List<Interval> day = hourly(Instant.parse("2026-12-27T00:00:00Z"), 0.6, 0.1, 0.4, 0.2, 0.5, 0.3);
        double[] th = PriceMath.thresholds(day);

        assertEquals(PriceMath.Level.LOW, PriceMath.level(0.1, th));
        assertEquals(PriceMath.Level.MID, PriceMath.level(0.4, th));
        assertEquals(PriceMath.Level.HIGH, PriceMath.level(0.6, th));
    }

    @Test
    public void averageIsMeanOfKwh() {
        List<Interval> day = hourly(Instant.parse("2026-12-27T00:00:00Z"), 0.1, 0.2, 0.3);
        assertEquals(0.2, PriceMath.average(day), 1e-9);
    }

    @Test
    public void cheapestWindowPicksLowestAverageFromNow() {
        Instant t0 = Instant.parse("2026-12-27T10:00:00Z");
        List<Interval> all = hourly(t0, 0.5, 0.4, 0.1, 0.1, 0.1, 0.9);

        PriceMath.Window w = PriceMath.cheapest(all, t0, 3);
        assertNotNull(w);
        assertEquals(t0.plusSeconds(2 * 3600), w.start);
        assertEquals(t0.plusSeconds(5 * 3600), w.end);
        assertEquals(0.1, w.kwh, 1e-9);
    }

    @Test
    public void cheapestWindowIgnoresPastIntervals() {
        Instant t0 = Instant.parse("2026-12-27T10:00:00Z");
        List<Interval> all = hourly(t0, 0.05, 0.05, 0.9, 0.9, 0.9, 0.9);

        // Klokken er 12:30, så de to billige timer er allerede gået
        PriceMath.Window w = PriceMath.cheapest(all, Instant.parse("2026-12-27T12:30:00Z"), 3);
        assertNotNull(w);
        assertEquals(0.9, w.kwh, 1e-9);
    }

    @Test
    public void cheapestWindowIsNullWithoutEnoughData() {
        Instant t0 = Instant.parse("2026-12-27T10:00:00Z");
        assertNull(PriceMath.cheapest(hourly(t0, 0.1, 0.2), t0, 3));
        assertNull(PriceMath.cheapest(new ArrayList<>(), t0, 3));
    }
}
