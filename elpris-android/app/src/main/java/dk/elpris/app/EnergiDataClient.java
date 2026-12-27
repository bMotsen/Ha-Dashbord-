package dk.elpris.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Henter spotpriser fra Energi Data Service (Energinet), åbent og uden nøgle.
 * Først datasættet DayAheadPrices (15 min), derefter Elspotprices (time) som reserve.
 */
public final class EnergiDataClient {

    private static final String API = "https://api.energidataservice.dk/dataset/";
    /** Bruges kun hvis et datasæt mangler DKK-priser. */
    static final double EUR_DKK = 7.46;

    private EnergiDataClient() {}

    public static final class Result {
        public final List<Interval> intervals;
        public final int stepMin;
        public final String source;

        Result(List<Interval> intervals, int stepMin, String source) {
            this.intervals = intervals;
            this.stepMin = stepMin;
            this.source = source;
        }
    }

    /** Henter priser for området (DK1/DK2) for ca. et døgn tilbage til to døgn frem. */
    public static Result load(String area, Instant now) throws IOException {
        LocalDate today = now.atZone(PriceMath.ZONE).toLocalDate();
        String from = today.minusDays(1) + "T00:00";
        String to = today.plusDays(2) + "T00:00";
        List<String> errors = new ArrayList<>();

        for (String dataset : new String[] {"DayAheadPrices", "Elspotprices"}) {
            try {
                String body = get(buildUrl(dataset, area, from, to));
                List<Interval> intervals = parse(new JSONObject(body).optJSONArray("records"));
                if (!intervals.isEmpty()) {
                    return new Result(intervals, stepMinutes(intervals), dataset);
                }
                errors.add(dataset + ": ingen data");
            } catch (IOException | JSONException e) {
                errors.add(dataset + ": " + e.getMessage());
            }
        }
        throw new IOException(String.join("; ", errors));
    }

    static String buildUrl(String dataset, String area, String from, String to) throws IOException {
        String filter = "{\"PriceArea\":[\"" + area + "\"]}";
        return API + dataset
                + "?start=" + enc(from)
                + "&end=" + enc(to)
                + "&filter=" + enc(filter)
                + "&limit=1000";
    }

    private static String enc(String s) throws IOException {
        return URLEncoder.encode(s, StandardCharsets.UTF_8.name());
    }

    private static String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(20_000);
        c.setRequestProperty("Accept", "application/json");
        c.setRequestProperty("User-Agent", "Elpris-Android/1.0");
        try {
            int code = c.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new IOException("HTTP " + code);
            }
            try (InputStream in = c.getInputStream()) {
                return readAll(in);
            }
        } finally {
            c.disconnect();
        }
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) {
            out.write(buf, 0, n);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    /**
     * Omregner EDS-records til intervaller i kr/kWh.
     * Tidspunkter er UTC uden tidszone. DKK-priser er kr/MWh og divideres med 1000.
     */
    static List<Interval> parse(JSONArray records) {
        if (records == null) {
            return Collections.emptyList();
        }
        List<Row> rows = new ArrayList<>();
        for (int i = 0; i < records.length(); i++) {
            JSONObject r = records.optJSONObject(i);
            if (r == null) {
                continue;
            }
            String t = r.optString("TimeUTC", r.optString("HourUTC", ""));
            if (t.isEmpty()) {
                continue;
            }
            double perMWh = number(r, "DayAheadPriceDKK", "SpotPriceDKK");
            if (Double.isNaN(perMWh)) {
                double eur = number(r, "DayAheadPriceEUR", "SpotPriceEUR");
                if (Double.isNaN(eur)) {
                    continue;
                }
                perMWh = eur * EUR_DKK;
            }
            rows.add(new Row(parseUtc(t), perMWh / 1000.0));
        }
        rows.sort(Comparator.comparing(r -> r.start));

        // Fjern dubletter og find slutningen af hvert interval (= starten af det næste)
        List<Row> unique = new ArrayList<>();
        for (Row r : rows) {
            if (unique.isEmpty() || !r.start.equals(unique.get(unique.size() - 1).start)) {
                unique.add(r);
            }
        }
        long stepSec = 3600;
        if (unique.size() > 1) {
            stepSec = Long.MAX_VALUE;
            for (int i = 1; i < unique.size(); i++) {
                stepSec = Math.min(stepSec, unique.get(i).start.getEpochSecond() - unique.get(i - 1).start.getEpochSecond());
            }
        }
        List<Interval> out = new ArrayList<>(unique.size());
        for (int i = 0; i < unique.size(); i++) {
            Row r = unique.get(i);
            Instant end = i + 1 < unique.size()
                    ? unique.get(i + 1).start
                    : r.start.plusSeconds(stepSec);
            out.add(new Interval(r.start, end, r.kwh));
        }
        return out;
    }

    static int stepMinutes(List<Interval> intervals) {
        if (intervals.isEmpty()) {
            return 0;
        }
        return (int) ((intervals.get(0).end.getEpochSecond() - intervals.get(0).start.getEpochSecond()) / 60);
    }

    private static double number(JSONObject r, String... keys) {
        for (String k : keys) {
            double v = r.optDouble(k, Double.NaN);
            if (!Double.isNaN(v)) {
                return v;
            }
        }
        return Double.NaN;
    }

    /** "2026-12-28T22:45:00" (UTC uden zone) eller et tidspunkt med Z. */
    static Instant parseUtc(String s) {
        if (s.endsWith("Z")) {
            return Instant.parse(s);
        }
        return LocalDateTime.parse(s).toInstant(ZoneOffset.UTC);
    }

    private static final class Row {
        final Instant start;
        final double kwh;

        Row(Instant start, double kwh) {
            this.start = start;
            this.kwh = kwh;
        }
    }
}
