package dk.elpris.app;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.IOException;
import java.text.NumberFormat;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {

    private static final long DATA_EVERY_MS = 10 * 60_000L;
    private static final long VIEW_EVERY_MS = 30_000L;

    private static final int BG = 0xFF0B1220;
    private static final int CARD = 0xFF121C2F;
    private static final int LINE = 0xFF1F2D45;
    private static final int TEXT = 0xFFE8EEF9;
    private static final int MUTED = 0xFF8A9BB8;
    private static final int BLUE = 0xFF60A5FA;
    private static final int DARK = 0xFF06101F;
    private static final int GREEN = 0xFF22C55E;
    private static final int AMBER = 0xFFF59E0B;
    private static final int RED = 0xFFEF4444;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final NumberFormat nf = NumberFormat.getNumberInstance(new Locale("da", "DK"));

    private SharedPreferences prefs;
    private String area = "DK1";
    private boolean inclVat = true;
    private boolean showTomorrow = false;
    /** Øges når området skifter, så svar fra det gamle område ignoreres. */
    private int loadGen = 0;

    private List<Interval> intervals = Collections.emptyList();
    private int stepMin;
    private String source = "";
    private Instant updated;
    private String error;

    private TextView[] areaSeg;
    private TextView[] vatSeg;
    private TextView[] daySeg;
    private TextView heroLabel;
    private TextView heroLevel;
    private TextView heroPrice;
    private TextView unitView;
    private TextView heroSub;
    private TextView statMin;
    private TextView statMinT;
    private TextView statAvg;
    private TextView statAvgT;
    private TextView statMax;
    private TextView statMaxT;
    private TextView chartTitle;
    private TextView readout;
    private TextView chartNote;
    private LinearLayout cheapCard;
    private TextView cheapBody;
    private TextView status;
    private PriceChartView chart;

    private final Runnable viewTick = new Runnable() {
        @Override
        public void run() {
            render();
            main.postDelayed(this, VIEW_EVERY_MS);
        }
    };

    private final Runnable dataTick = new Runnable() {
        @Override
        public void run() {
            refresh();
            main.postDelayed(this, DATA_EVERY_MS);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("elpris", MODE_PRIVATE);
        area = "DK2".equals(prefs.getString("area", "DK1")) ? "DK2" : "DK1";
        inclVat = !"excl".equals(prefs.getString("vat", "incl"));
        nf.setMinimumFractionDigits(2);
        nf.setMaximumFractionDigits(2);
        setContentView(buildUi());
        render();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refresh();
        main.postDelayed(viewTick, VIEW_EVERY_MS);
        main.postDelayed(dataTick, DATA_EVERY_MS);
    }

    @Override
    protected void onPause() {
        main.removeCallbacks(viewTick);
        main.removeCallbacks(dataTick);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        io.shutdownNow();
        super.onDestroy();
    }

    // ---------------------------------------------------------------- UI

    private View buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);

        LinearLayout root = column();
        root.setPadding(dp(16), dp(16), dp(16), dp(24));
        scroll.addView(root);

        // Overskrift med momsvalg, og prisområde på en ny linje
        LinearLayout header = row();
        TextView title = text("Elpris", 24, TEXT, true);
        header.addView(title, weighted(1f));
        vatSeg = segment(header, new String[] {"incl", "excl"}, new String[] {"Inkl. moms", "Ekskl. moms"},
                v -> selectVat((String) v.getTag()));
        root.addView(header);

        areaSeg = segment(root, new String[] {"DK1", "DK2"}, new String[] {"DK1 · Vest", "DK2 · Øst"},
                v -> selectArea((String) v.getTag()), topMargin(10));

        // Nu
        LinearLayout hero = card();
        LinearLayout heroTop = row();
        heroLabel = text("Nu", 14, MUTED, false);
        heroTop.addView(heroLabel, weighted(1f));
        heroLevel = text("", 12, MUTED, true);
        heroLevel.setPadding(dp(10), dp(3), dp(10), dp(3));
        heroTop.addView(heroLevel);
        hero.addView(heroTop);

        LinearLayout priceRow = row();
        priceRow.setGravity(Gravity.BOTTOM);
        heroPrice = text("–", 60, TEXT, true);
        priceRow.addView(heroPrice);
        unitView = text("kr/kWh inkl. moms", 16, MUTED, false);
        LinearLayout.LayoutParams unitLp = wrap();
        unitLp.leftMargin = dp(8);
        unitLp.bottomMargin = dp(10);
        priceRow.addView(unitView, unitLp);
        hero.addView(priceRow);

        heroSub = text("Henter priser …", 14, MUTED, false);
        hero.addView(heroSub);
        addTo(root, hero, 14);

        // Dagens tal
        LinearLayout stats = row();
        Stat sMin = makeStat("Billigst");
        Stat sAvg = makeStat("Gennemsnit");
        Stat sMax = makeStat("Dyrest");
        stats.addView(sMin.view, statLp(0));
        stats.addView(sAvg.view, statLp(6));
        stats.addView(sMax.view, statLp(6));
        statMin = sMin.value;
        statMinT = sMin.sub;
        statAvg = sAvg.value;
        statAvgT = sAvg.sub;
        statMax = sMax.value;
        statMaxT = sMax.sub;
        statAvgT.setText("for dagen");
        addTo(root, stats, 14);

        // Diagram
        LinearLayout chartCard = card();
        LinearLayout chartHead = row();
        chartTitle = text("Priser i dag", 16, TEXT, true);
        chartHead.addView(chartTitle, weighted(1f));
        daySeg = segment(chartHead, new String[] {"today", "tomorrow"}, new String[] {"I dag", "I morgen"},
                v -> selectDay((String) v.getTag()));
        chartCard.addView(chartHead);

        chart = new PriceChartView(this);
        chart.setOnPick(iv -> readout.setText(iv == null ? "" : PriceMath.clock(iv.start) + "–"
                + PriceMath.clock(iv.end) + " · " + money(iv.kwh) + " kr/kWh"));
        LinearLayout.LayoutParams chartLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(240));
        chartLp.topMargin = dp(8);
        chartCard.addView(chart, chartLp);

        readout = text("", 15, TEXT, false);
        LinearLayout.LayoutParams readoutLp = wrap();
        readoutLp.topMargin = dp(6);
        chartCard.addView(readout, readoutLp);

        chartNote = text("", 12, MUTED, false);
        chartCard.addView(chartNote);
        addTo(root, chartCard, 14);

        // Billigste 3 timer
        cheapCard = card();
        cheapCard.setVisibility(View.GONE);
        cheapCard.addView(text("Billigste 3 timer fra nu", 14, MUTED, false));
        cheapBody = text("", 18, TEXT, true);
        LinearLayout.LayoutParams cheapLp = wrap();
        cheapLp.topMargin = dp(4);
        cheapCard.addView(cheapBody, cheapLp);
        addTo(root, cheapCard, 14);

        // Bund
        status = text("", 12, MUTED, false);
        LinearLayout.LayoutParams statusLp = wrap();
        statusLp.topMargin = dp(16);
        root.addView(status, statusLp);
        root.addView(text("Spotpris fra Energi Data Service (Energinet). Nettarif, elafgift og dit elselskabs tillæg kommer oveni.",
                12, MUTED, false));

        return scroll;
    }

    /** Et lille statistik-kort: overskrift, værdi i kr/kWh og en undertekst. */
    private static final class Stat {
        LinearLayout view;
        TextView value;
        TextView sub;
    }

    private Stat makeStat(String label) {
        Stat s = new Stat();
        s.view = column();
        s.view.setPadding(dp(12), dp(12), dp(12), dp(12));
        s.view.setBackground(roundRect(CARD, LINE, 16, 1));
        s.view.addView(text(label, 13, MUTED, false));

        LinearLayout valueRow = row();
        valueRow.setGravity(Gravity.BOTTOM);
        s.value = text("–", 22, TEXT, true);
        valueRow.addView(s.value);
        TextView unit = text("kr/kWh", 11, MUTED, false);
        LinearLayout.LayoutParams ulp = wrap();
        ulp.leftMargin = dp(4);
        ulp.bottomMargin = dp(3);
        valueRow.addView(unit, ulp);
        s.view.addView(valueRow);

        s.sub = text("", 12, MUTED, false);
        s.view.addView(s.sub);
        return s;
    }

    private LinearLayout.LayoutParams statLp(int leftDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lp.leftMargin = dp(leftDp);
        return lp;
    }

    /** Pille med valg. Returnerer et felt pr. valg, med nøglen som tag. */
    private TextView[] segment(LinearLayout parent, String[] keys, String[] labels, View.OnClickListener onClick) {
        return segment(parent, keys, labels, onClick, null);
    }

    private TextView[] segment(LinearLayout parent, String[] keys, String[] labels, View.OnClickListener onClick,
                               LinearLayout.LayoutParams lp) {
        LinearLayout seg = new LinearLayout(this);
        seg.setOrientation(LinearLayout.HORIZONTAL);
        seg.setBackground(roundRect(CARD, LINE, 50, 1));
        seg.setPadding(dp(3), dp(3), dp(3), dp(3));
        TextView[] tabs = new TextView[keys.length];
        for (int i = 0; i < keys.length; i++) {
            TextView tv = text(labels[i], 14, MUTED, false);
            tv.setTag(keys[i]);
            tv.setGravity(Gravity.CENTER);
            tv.setPadding(dp(12), dp(7), dp(12), dp(7));
            tv.setOnClickListener(onClick);
            seg.addView(tv);
            tabs[i] = tv;
        }
        if (lp == null) {
            lp = wrap();
        }
        parent.addView(seg, lp);
        return tabs;
    }

    private void paint(TextView[] tabs, String selected) {
        for (TextView tv : tabs) {
            boolean on = selected.equals(tv.getTag());
            tv.setBackground(on ? roundRect(BLUE, 0, 50, 0) : null);
            tv.setTextColor(on ? DARK : MUTED);
            tv.setTypeface(null, on ? Typeface.BOLD : Typeface.NORMAL);
        }
    }

    // ---------------------------------------------------------------- handlers

    private void selectArea(String key) {
        if (key.equals(area)) {
            return;
        }
        area = key;
        prefs.edit().putString("area", area).apply();
        loadGen++;
        intervals = Collections.emptyList();
        stepMin = 0;
        source = "";
        updated = null;
        error = null;
        render();
        refresh();
    }

    private void selectVat(String key) {
        inclVat = "incl".equals(key);
        prefs.edit().putString("vat", inclVat ? "incl" : "excl").apply();
        render();
    }

    private void selectDay(String key) {
        showTomorrow = "tomorrow".equals(key);
        render();
    }

    // ---------------------------------------------------------------- data

    private void refresh() {
        final int gen = loadGen;
        final String a = area;
        io.execute(() -> {
            try {
                EnergiDataClient.Result r = EnergiDataClient.load(a, Instant.now());
                main.post(() -> {
                    if (gen != loadGen) {
                        return;
                    }
                    intervals = r.intervals;
                    stepMin = r.stepMin;
                    source = r.source;
                    updated = Instant.now();
                    error = null;
                    render();
                });
            } catch (IOException e) {
                main.post(() -> {
                    if (gen != loadGen) {
                        return;
                    }
                    error = e.getMessage();
                    render();
                });
            }
        });
    }

    // ---------------------------------------------------------------- render

    private void render() {
        if (heroPrice == null) {
            return; // UI er ikke bygget endnu
        }
        Instant now = Instant.now();
        LocalDate today = now.atZone(PriceMath.ZONE).toLocalDate();
        List<Interval> todayL = PriceMath.forDay(intervals, today);
        List<Interval> tomorrowL = PriceMath.forDay(intervals, today.plusDays(1));
        if (showTomorrow && tomorrowL.isEmpty()) {
            showTomorrow = false;
        }
        paint(areaSeg, area);
        paint(vatSeg, inclVat ? "incl" : "excl");
        paint(daySeg, showTomorrow ? "tomorrow" : "today");
        daySeg[1].setEnabled(!tomorrowL.isEmpty());
        daySeg[1].setAlpha(tomorrowL.isEmpty() ? 0.4f : 1f);

        unitView.setText(inclVat ? "kr/kWh inkl. moms" : "kr/kWh ekskl. moms");

        // Nu
        Interval cur = PriceMath.current(intervals, now);
        if (cur != null) {
            PriceMath.Level lvl = PriceMath.level(cur.kwh, PriceMath.thresholds(todayL));
            int color = levelColor(lvl);
            heroPrice.setText(money(cur.kwh));
            heroPrice.setTextColor(color);
            heroLabel.setText("Nu · " + PriceMath.clock(cur.start) + "–" + PriceMath.clock(cur.end));
            heroLevel.setText(levelText(lvl));
            heroLevel.setTextColor(color);
            heroLevel.setBackground(roundRect(withAlpha(color, 0x26), 0, 50, 0));
            heroLevel.setVisibility(View.VISIBLE);
            heroSub.setText(todayL.isEmpty() ? "" : "Gennemsnit i dag: " + money(PriceMath.average(todayL)) + " kr/kWh");
        } else {
            heroPrice.setText("–");
            heroPrice.setTextColor(TEXT);
            heroLabel.setText("Nu");
            heroLevel.setVisibility(View.GONE);
            heroSub.setText(!intervals.isEmpty() ? "Ingen pris for dette tidspunkt"
                    : error != null ? "Kunne ikke hente priser: " + error : "Henter priser …");
        }

        // Dagens tal og diagram
        List<Interval> dayList = showTomorrow ? tomorrowL : todayL;
        String dayName = showTomorrow ? "i morgen" : "i dag";
        chartTitle.setText("Priser " + dayName);
        if (!dayList.isEmpty()) {
            Interval mn = dayList.get(0);
            Interval mx = dayList.get(0);
            for (Interval iv : dayList) {
                if (iv.kwh < mn.kwh) mn = iv;
                if (iv.kwh > mx.kwh) mx = iv;
            }
            statMin.setText(money(mn.kwh));
            statMinT.setText("kl. " + PriceMath.clock(mn.start));
            statAvg.setText(money(PriceMath.average(dayList)));
            statMax.setText(money(mx.kwh));
            statMaxT.setText("kl. " + PriceMath.clock(mx.start));
        } else {
            statMin.setText("–");
            statMinT.setText("");
            statAvg.setText("–");
            statMax.setText("–");
            statMaxT.setText("");
        }
        statAvgT.setText(showTomorrow ? "for i morgen" : "for i dag");
        chart.setData(dayList, inclVat ? 1 + PriceMath.VAT : 1);
        chartNote.setText(tomorrowL.isEmpty() ? "Morgendagens priser offentliggøres typisk ca. kl. 13." : "");

        // Billigste 3 timer fra nu
        PriceMath.Window cheap = PriceMath.cheapest(intervals, now, 3);
        cheapCard.setVisibility(cheap == null ? View.GONE : View.VISIBLE);
        if (cheap != null) {
            boolean nextDay = !cheap.start.atZone(PriceMath.ZONE).toLocalDate().equals(today);
            cheapBody.setText((nextDay ? "i morgen " : "") + PriceMath.clock(cheap.start) + "–"
                    + PriceMath.clock(cheap.end) + " · " + money(cheap.kwh) + " kr/kWh i snit");
        }

        // Status
        StringBuilder sb = new StringBuilder();
        if (updated != null) {
            sb.append("Opdateret kl. ").append(PriceMath.clock(updated));
        }
        if (!source.isEmpty()) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(source).append(", ").append(stepMin).append(" min");
        }
        if (error != null && !intervals.isEmpty()) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append("Sidste hentning fejlede: ").append(error);
        }
        status.setText(sb.toString());
    }

    private String money(double kwh) {
        double v = kwh * (inclVat ? 1 + PriceMath.VAT : 1);
        if (Math.abs(v) < 0.005) {
            v = 0; // undgår "-0,00" for priser lige under nul
        }
        return nf.format(v);
    }

    private static int levelColor(PriceMath.Level lvl) {
        switch (lvl) {
            case LOW: return GREEN;
            case HIGH: return RED;
            default: return AMBER;
        }
    }

    private static String levelText(PriceMath.Level lvl) {
        switch (lvl) {
            case LOW: return "Billig";
            case HIGH: return "Dyr";
            default: return "Normal";
        }
    }

    // ---------------------------------------------------------------- små hjælpere

    private int dp(float v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    private LinearLayout row() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }

    private LinearLayout card() {
        LinearLayout c = column();
        c.setPadding(dp(16), dp(16), dp(16), dp(16));
        c.setBackground(roundRect(CARD, LINE, 16, 1));
        return c;
    }

    private LinearLayout.LayoutParams wrap() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private LinearLayout.LayoutParams weighted(float weight) {
        return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, weight);
    }

    private LinearLayout.LayoutParams topMargin(int dpValue) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(dpValue);
        return lp;
    }

    private void addTo(LinearLayout parent, View v, int topDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(topDp);
        parent.addView(v, lp);
    }

    private TextView text(String s, float sp, int color, boolean bold) {
        TextView tv = new TextView(this);
        tv.setText(s);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        tv.setTextColor(color);
        if (bold) {
            tv.setTypeface(null, Typeface.BOLD);
        }
        return tv;
    }

    private GradientDrawable roundRect(int fill, int stroke, int radiusDp, int strokeDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) {
            g.setStroke(dp(strokeDp), stroke);
        }
        return g;
    }

    private static int withAlpha(int color, int alpha) {
        return (color & 0x00FFFFFF) | (alpha << 24);
    }
}
