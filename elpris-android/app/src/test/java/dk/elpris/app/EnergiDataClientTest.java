package dk.elpris.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.junit.Test;

import java.time.Instant;
import java.util.List;

public class EnergiDataClientTest {

    @Test
    public void dkkPerMWhIsConvertedToKrPerKwh() throws Exception {
        JSONArray records = new JSONArray(
                "[{\"TimeUTC\":\"2026-12-28T22:45:00\",\"DayAheadPriceDKK\":237.724073},"
                + "{\"TimeUTC\":\"2026-12-28T22:30:00\",\"DayAheadPriceDKK\":335.504935}]");
        List<Interval> out = EnergiDataClient.parse(records);

        assertEquals(2, out.size());
        // Sorteret efter tid: først 22:30, så 22:45
        assertEquals(Instant.parse("2026-12-28T22:30:00Z"), out.get(0).start);
        assertEquals(0.335504935, out.get(0).kwh, 1e-9);
        assertEquals(Instant.parse("2026-12-28T22:45:00Z"), out.get(0).end);
        assertEquals(0.237724073, out.get(1).kwh, 1e-9);
        assertEquals(15, EnergiDataClient.stepMinutes(out));
    }

    @Test
    public void eurIsUsedWhenDkkIsMissing() throws Exception {
        JSONArray records = new JSONArray("[{\"TimeUTC\":\"2026-12-28T10:00:00\",\"DayAheadPriceEUR\":10.0}]");
        List<Interval> out = EnergiDataClient.parse(records);

        assertEquals(1, out.size());
        assertEquals(10.0 * EnergiDataClient.EUR_DKK / 1000.0, out.get(0).kwh, 1e-9);
    }

    @Test
    public void hourlyFallbackUsesHourUtcAndSpotPrice() throws Exception {
        JSONArray records = new JSONArray(
                "[{\"HourUTC\":\"2026-12-28T10:00:00\",\"SpotPriceDKK\":400.0},"
                + "{\"HourUTC\":\"2026-12-28T11:00:00\",\"SpotPriceDKK\":500.0}]");
        List<Interval> out = EnergiDataClient.parse(records);

        assertEquals(2, out.size());
        assertEquals(0.4, out.get(0).kwh, 1e-9);
        assertEquals(60, EnergiDataClient.stepMinutes(out));
    }

    @Test
    public void recordsWithoutPriceOrTimeAreSkippedAndDuplicatesRemoved() throws Exception {
        JSONArray records = new JSONArray(
                "[{\"TimeUTC\":\"2026-12-28T10:00:00\"},"
                + "{\"DayAheadPriceDKK\":100.0},"
                + "{\"TimeUTC\":\"2026-12-28T10:00:00\",\"DayAheadPriceDKK\":300.0},"
                + "{\"TimeUTC\":\"2026-12-28T10:00:00\",\"DayAheadPriceDKK\":300.0}]");
        List<Interval> out = EnergiDataClient.parse(records);

        assertEquals(1, out.size());
        assertEquals(0.3, out.get(0).kwh, 1e-9);
    }

    @Test
    public void emptyOrMissingRecordsGiveEmptyList() {
        assertTrue(EnergiDataClient.parse(null).isEmpty());
        assertTrue(EnergiDataClient.parse(new JSONArray()).isEmpty());
    }

    @Test
    public void parseUtcAcceptsPlainAndZuluTimestamps() {
        assertEquals(Instant.parse("2026-12-28T22:45:00Z"), EnergiDataClient.parseUtc("2026-12-28T22:45:00"));
        assertEquals(Instant.parse("2026-12-28T22:45:00Z"), EnergiDataClient.parseUtc("2026-12-28T22:45:00Z"));
    }

    @Test
    public void urlContainsAreaFilterAndDates() throws Exception {
        String url = EnergiDataClient.buildUrl("DayAheadPrices", "DK2", "2026-12-26T00:00", "2026-12-29T00:00");
        assertTrue(url.startsWith("https://api.energidataservice.dk/dataset/DayAheadPrices?"));
        assertTrue(url.contains("start=2026-12-26T00%3A00"));
        assertTrue(url.contains("filter=%7B%22PriceArea%22%3A%5B%22DK2%22%5D%7D"));
    }
}
