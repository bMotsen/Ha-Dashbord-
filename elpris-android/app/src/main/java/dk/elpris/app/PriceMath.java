package dk.elpris.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Udregninger på prisintervaller. Ren Java uden Android-afhængigheder, så den kan testes på JVM. */
public final class PriceMath {

    public static final ZoneId ZONE = ZoneId.of("Europe/Copenhagen");
    public static final double VAT = 0.25;

    public enum Level { LOW, MID, HIGH }

    public static final class Window {
        public final Instant start;
        public final Instant end;
        /** Gennemsnit i kr/kWh ekskl. moms. */
        public final double kwh;

        Window(Instant start, Instant end, double kwh) {
            this.start = start;
            this.end = end;
            this.kwh = kwh;
        }
    }

    private PriceMath() {}

    /** Intervaller der starter på den givne dato i dansk tid. */
    public static List<Interval> forDay(List<Interval> all, LocalDate day) {
        List<Interval> out = new ArrayList<>();
        for (Interval iv : all) {
            if (iv.start.atZone(ZONE).toLocalDate().equals(day)) {
                out.add(iv);
            }
        }
        return out;
    }

    /** Intervallet der er i gang nu, eller null. */
    public static Interval current(List<Interval> all, Instant now) {
        for (Interval iv : all) {
            if (!now.isBefore(iv.start) && now.isBefore(iv.end)) {
                return iv;
            }
        }
        return null;
    }

    /** Klokkeslæt i dansk tid, skrevet som "14.00" (dansk skrivemåde). */
    public static String clock(Instant t) {
        ZonedDateTime z = t.atZone(ZONE);
        return String.format(Locale.ROOT, "%02d.%02d", z.getHour(), z.getMinute());
    }

    public static double average(List<Interval> list) {
        double sum = 0;
        for (Interval iv : list) {
            sum += iv.kwh;
        }
        return sum / list.size();
    }

    /** Grænser for billig / dyr: en tredjedel af dagens priser ligger under lo, en tredjedel over hi. */
    public static double[] thresholds(List<Interval> list) {
        if (list.isEmpty()) {
            return null;
        }
        double[] s = new double[list.size()];
        for (int i = 0; i < s.length; i++) {
            s[i] = list.get(i).kwh;
        }
        java.util.Arrays.sort(s);
        int lo = s.length / 3;
        int hi = Math.min(s.length - 1, (2 * s.length) / 3);
        return new double[] {s[lo], s[hi]};
    }

    public static Level level(double kwh, double[] th) {
        if (th == null) {
            return Level.MID;
        }
        if (kwh <= th[0]) {
            return Level.LOW;
        }
        if (kwh >= th[1]) {
            return Level.HIGH;
        }
        return Level.MID;
    }

    /**
     * Billigste sammenhængende periode på 'hours' timer, der starter nu eller senere.
     * Gennemsnittet er et simpelt snit af intervallerne i perioden.
     */
    public static Window cheapest(List<Interval> all, Instant now, int hours) {
        if (all.isEmpty()) {
            return null;
        }
        Instant lastEnd = all.get(all.size() - 1).end;
        long span = hours * 3600L;
        Window best = null;
        for (Interval c : all) {
            if (!c.end.isAfter(now)) {
                continue;
            }
            Instant s = c.start;
            Instant e = s.plusSeconds(span);
            if (e.isAfter(lastEnd)) {
                break;
            }
            double sum = 0;
            int n = 0;
            for (Interval x : all) {
                if (!x.start.isBefore(s) && x.start.isBefore(e)) {
                    sum += x.kwh;
                    n++;
                }
            }
            if (n > 0) {
                double avg = sum / n;
                if (best == null || avg < best.kwh) {
                    best = new Window(s, e, avg);
                }
            }
        }
        return best;
    }
}
