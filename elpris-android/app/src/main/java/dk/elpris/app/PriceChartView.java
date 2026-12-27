package dk.elpris.app;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.util.TypedValue;
import android.view.MotionEvent;
import android.view.View;

import java.text.NumberFormat;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Søjlediagram over prisintervaller. Tryk eller træk fingeren hen over for at se en enkelt søjle. */
public class PriceChartView extends View {

    public interface OnPick {
        /** Kaldes med null når fingeren løftes. */
        void onPick(Interval iv);
    }

    private static final double[] STEPS = {0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2};
    private static final int GREEN = 0xFF22C55E;
    private static final int AMBER = 0xFFF59E0B;
    private static final int RED = 0xFFEF4444;
    private static final int GRID = 0xFF1F2D45;
    private static final int AXIS = 0xFF8A9BB8;
    private static final int MUTED = 0xFF8A9BB8;

    private final float density;
    private final Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint nowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint gridPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint axisPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint emptyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final NumberFormat nf = NumberFormat.getNumberInstance(new Locale("da", "DK"));
    private final RectF rect = new RectF();

    private List<Interval> data = new ArrayList<>();
    private double vat = 1.0;
    private OnPick listener;

    public PriceChartView(Context context) {
        super(context);
        density = context.getResources().getDisplayMetrics().density;

        nowPaint.setStyle(Paint.Style.STROKE);
        nowPaint.setStrokeWidth(dp(1.5f));
        nowPaint.setColor(0xFFFFFFFF);

        gridPaint.setStyle(Paint.Style.STROKE);
        gridPaint.setStrokeWidth(dp(1));
        gridPaint.setColor(GRID);

        axisPaint.setStyle(Paint.Style.STROKE);
        axisPaint.setStrokeWidth(dp(1));
        axisPaint.setColor(AXIS);

        labelPaint.setColor(MUTED);
        labelPaint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 11,
                context.getResources().getDisplayMetrics()));

        emptyPaint.setColor(MUTED);
        emptyPaint.setTextAlign(Paint.Align.CENTER);
        emptyPaint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 14,
                context.getResources().getDisplayMetrics()));

        nf.setMinimumFractionDigits(2);
        nf.setMaximumFractionDigits(2);
    }

    /** Sætter priserne der vises. vatFactor er 1.25 inkl. moms og 1.0 ekskl. moms. */
    public void setData(List<Interval> intervals, double vatFactor) {
        this.data = new ArrayList<>(intervals);
        this.vat = vatFactor;
        invalidate();
    }

    public void setOnPick(OnPick l) {
        this.listener = l;
    }

    private float dp(float v) {
        return v * density;
    }

    private float padLeft() { return dp(40); }
    private float padRight() { return dp(8); }
    private float padTop() { return dp(10); }
    private float padBottom() { return dp(24); }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth();
        float h = getHeight();
        if (data.isEmpty()) {
            canvas.drawText("Ingen priser for denne dag endnu", w / 2f, h / 2f, emptyPaint);
            return;
        }

        float padL = padLeft();
        float padR = padRight();
        float padT = padTop();
        float padB = padBottom();
        float iw = w - padL - padR;
        float ih = h - padT - padB;
        int n = data.size();

        double[] vals = new double[n];
        double lo = 0;
        double hi = 0;
        for (int i = 0; i < n; i++) {
            vals[i] = data.get(i).kwh * vat;
            lo = Math.min(lo, vals[i]);
            hi = Math.max(hi, vals[i]);
        }
        if (hi - lo < 0.05) {
            hi = lo + 0.05;
        }
        final double fLo = lo;
        final double fHi = hi;
        double span = hi - lo;

        // Gitter og aksetal
        double step = 2;
        for (double s : STEPS) {
            if (span / s <= 5) {
                step = s;
                break;
            }
        }
        labelPaint.setTextAlign(Paint.Align.RIGHT);
        for (long k = (long) Math.ceil(lo / step); k * step <= hi + 1e-9; k++) {
            double v = k * step;
            if (v == 0) {
                v = 0; // undgår -0
            }
            float ty = yOf(v, padT, ih, fLo, fHi);
            canvas.drawLine(padL, ty, w - padR, ty, v == 0 ? axisPaint : gridPaint);
            canvas.drawText(nf.format(v), padL - dp(6), ty + labelPaint.getTextSize() / 3f, labelPaint);
        }

        // Søjler
        PriceMath.Level[] levels = new PriceMath.Level[n];
        double[] th = PriceMath.thresholds(data);
        for (int i = 0; i < n; i++) {
            levels[i] = PriceMath.level(data.get(i).kwh, th);
        }
        double slot = iw / n;
        float bw = (float) Math.max(1.0, slot * 0.8);
        long nowMs = System.currentTimeMillis();
        labelPaint.setTextAlign(Paint.Align.CENTER);
        for (int i = 0; i < n; i++) {
            Interval iv = data.get(i);
            float top = yOf(Math.max(vals[i], 0), padT, ih, fLo, fHi);
            float bot = yOf(Math.min(vals[i], 0), padT, ih, fLo, fHi);
            float x = (float) (padL + i * slot + (slot - bw) / 2);
            rect.set(x, top, x + bw, Math.max(top + 1, bot));

            barPaint.setColor(colorOf(levels[i]));
            barPaint.setStyle(Paint.Style.FILL);
            canvas.drawRoundRect(rect, dp(2), dp(2), barPaint);

            boolean isNow = nowMs >= iv.start.toEpochMilli() && nowMs < iv.end.toEpochMilli();
            if (isNow) {
                canvas.drawRoundRect(rect, dp(2), dp(2), nowPaint);
            }

            ZonedDateTime z = iv.start.atZone(PriceMath.ZONE);
            if (z.getHour() % 3 == 0 && z.getMinute() == 0) {
                canvas.drawText(PriceMath.clock(iv.start), x + bw / 2f, h - dp(6), labelPaint);
            }
        }
    }

    private static float yOf(double v, float padT, float ih, double lo, double hi) {
        return (float) (padT + ((hi - v) / (hi - lo)) * ih);
    }

    private static int colorOf(PriceMath.Level lvl) {
        switch (lvl) {
            case LOW: return GREEN;
            case HIGH: return RED;
            default: return AMBER;
        }
    }

    private void pick(float x) {
        if (listener == null || data.isEmpty()) {
            return;
        }
        float padL = padLeft();
        float iw = getWidth() - padL - padRight();
        int i = (int) Math.floor((x - padL) / (iw / data.size()));
        i = Math.max(0, Math.min(data.size() - 1, i));
        listener.onPick(data.get(i));
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (data.isEmpty()) {
            return super.onTouchEvent(e);
        }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
            case MotionEvent.ACTION_MOVE:
                pick(e.getX());
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if (listener != null) {
                    listener.onPick(null);
                }
                return true;
            default:
                return super.onTouchEvent(e);
        }
    }
}
