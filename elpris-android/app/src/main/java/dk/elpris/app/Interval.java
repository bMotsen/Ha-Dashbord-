package dk.elpris.app;

import java.time.Instant;

/** Et prisinterval (15 min eller 1 time). Prisen er kr/kWh ekskl. moms. */
public final class Interval {
    public final Instant start;
    public final Instant end;
    public final double kwh;

    public Interval(Instant start, Instant end, double kwh) {
        this.start = start;
        this.end = end;
        this.kwh = kwh;
    }
}
