import { getStroke } from "perfect-freehand";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  computeStats,
  type LabPoint,
  type LabSession,
  type LabStats,
  type LabStroke,
  toLabPoint,
} from "./recording.ts";

const PROMPT = "Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich.";
/** Lange Seite einer Scheckkarte (ISO/IEC 7810 ID-1) */
const CARD_MM = 85.6;
/** Startwert: 11"-iPad mit 264 ppi bei DPR 2 → 132 CSS-px pro Zoll */
const DEFAULT_MM_PER_PX = 25.4 / 132;
const LINE_PITCH_MM = 8;
const STORAGE_KEY = "pencil-lab:mmPerCssPx";

const supportsCoalesced =
  typeof PointerEvent !== "undefined" && "getCoalescedEvents" in PointerEvent.prototype;
const supportsPredicted =
  typeof PointerEvent !== "undefined" && "getPredictedEvents" in PointerEvent.prototype;

interface Active {
  stroke: LabStroke;
  rect: DOMRect;
  startTs: number;
  predicted: LabPoint[];
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<LabStroke[]>([]);
  const activeRef = useRef<Active | null>(null);
  const hoverRef = useRef(0);
  const frameRef = useRef(0);

  const [mmPerPx, setMmPerPx] = useState<number>(() => {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    return stored > 0 ? stored : DEFAULT_MM_PER_PX;
  });
  const mmPerPxRef = useRef(mmPerPx);
  const [allowAll, setAllowAll] = useState(false);
  const allowAllRef = useRef(allowAll);
  const [calibrating, setCalibrating] = useState(false);
  const [stats, setStats] = useState<LabStats>(() => computeStats([]));
  const [hover, setHover] = useState(0);

  useEffect(() => {
    allowAllRef.current = allowAll;
  }, [allowAll]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    const k = 1 / mmPerPxRef.current; // CSS-px pro mm
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = "#C7D2FE";
    ctx.lineWidth = 1;
    for (let y = LINE_PITCH_MM * k; y < h; y += LINE_PITCH_MM * k) {
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
      ctx.stroke();
    }

    ctx.fillStyle = "#1E3A8A";
    const paint = (pts: LabPoint[], complete: boolean) => {
      if (pts.length === 0) return;
      const outline = getStroke(
        pts.map((p) => [p.x * k, p.y * k, p.p || 0.5]),
        { size: 0.7 * k, thinning: 0.5, smoothing: 0.5, streamline: 0.3, last: complete },
      );
      if (outline.length === 0) return;
      ctx.beginPath();
      const [first, ...rest] = outline as [number, number][];
      if (!first) return;
      ctx.moveTo(first[0], first[1]);
      for (const [x, y] of rest) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    };
    for (const s of strokesRef.current) paint(s.points, true);
    const a = activeRef.current;
    if (a) paint([...a.stroke.points, ...a.predicted], false);
  }, []);

  const scheduleDraw = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      draw();
    });
  }, [draw]);

  // Canvas-Größe an CSS-Größe × DPR koppeln
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      draw();
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw]);

  // Kalibrierung übernehmen, speichern und neu zeichnen
  useEffect(() => {
    mmPerPxRef.current = mmPerPx;
    localStorage.setItem(STORAGE_KEY, String(mmPerPx));
    draw();
  }, [draw, mmPerPx]);

  // Native Listener (für getCoalescedEvents/getPredictedEvents und volle Rate)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const accepts = (e: PointerEvent) => allowAllRef.current || e.pointerType === "pen";

    const onDown = (e: PointerEvent) => {
      if (!accepts(e) || activeRef.current) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      const stroke: LabStroke = {
        pointerType: e.pointerType,
        pointerId: e.pointerId,
        t0: Math.round(performance.timeOrigin + e.timeStamp),
        points: [],
        moveEvents: 0,
        coalescedPoints: 0,
        predictedPoints: 0,
        pointerIdMismatches: 0,
        stylusTouchMoves: 0,
        maxTouchForce: 0,
      };
      activeRef.current = { stroke, rect, startTs: e.timeStamp, predicted: [] };
      stroke.points.push(toLabPoint(e, rect, mmPerPxRef.current, e.timeStamp));
      scheduleDraw();
    };

    const onMove = (e: PointerEvent) => {
      const a = activeRef.current;
      if (!a) {
        if (e.pointerType === "pen" && e.buttons === 0) {
          hoverRef.current++;
        }
        return;
      }
      // Palm Rejection: nur der aktive Zeiger-Typ zählt.
      if (e.pointerType !== a.stroke.pointerType) return;
      e.preventDefault();
      a.stroke.moveEvents++;
      const coalesced = supportsCoalesced ? e.getCoalescedEvents() : [];
      const source = coalesced.length > 0 ? coalesced : [e];
      for (const c of source) {
        // Workaround iOS 18.2 (REQ-SMP-006): Zuordnung über den aktiven Strich, nicht über die ID.
        if (c.pointerId !== a.stroke.pointerId) a.stroke.pointerIdMismatches++;
        a.stroke.points.push(toLabPoint(c, a.rect, mmPerPxRef.current, a.startTs));
      }
      if (coalesced.length > 0) a.stroke.coalescedPoints += coalesced.length;
      const predicted = supportsPredicted ? e.getPredictedEvents() : [];
      a.stroke.predictedPoints += predicted.length;
      a.predicted = predicted.map((p) => toLabPoint(p, a.rect, mmPerPxRef.current, a.startTs));
      scheduleDraw();
    };

    const onUp = (e: PointerEvent) => {
      const a = activeRef.current;
      if (!a || e.pointerType !== a.stroke.pointerType) return;
      // REQ-SMP-022: pointerup liegt auf iPadOS oft zeitlich vor dem letzten coalesced Punkt.
      const last = a.stroke.points[a.stroke.points.length - 1];
      if (!last || e.timeStamp >= last.ts) {
        a.stroke.points.push(toLabPoint(e, a.rect, mmPerPxRef.current, a.startTs));
      }
      strokesRef.current = [...strokesRef.current, a.stroke];
      activeRef.current = null;
      setStats(computeStats(strokesRef.current));
      setHover(hoverRef.current);
      scheduleDraw();
    };

    // Vergleich: liefert touchmove (touchType "stylus") eine höhere Rate? (REQ-SMP-007)
    const onTouchMove = (e: TouchEvent) => {
      const a = activeRef.current;
      if (!a) return;
      for (const t of Array.from(e.changedTouches)) {
        const touch = t as Touch & { touchType?: string };
        if (touch.touchType === "stylus") {
          a.stroke.stylusTouchMoves++;
          a.stroke.maxTouchForce = Math.max(a.stroke.maxTouchForce, touch.force);
        }
      }
    };
    const blockGesture = (e: Event) => e.preventDefault();

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("touchmove", onTouchMove, { passive: true });
    canvas.addEventListener("touchstart", blockGesture, { passive: false });
    document.addEventListener("gesturestart", blockGesture);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("touchmove", onTouchMove);
      canvas.removeEventListener("touchstart", blockGesture);
      document.removeEventListener("gesturestart", blockGesture);
    };
  }, [scheduleDraw]);

  const undo = () => {
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStats(computeStats(strokesRef.current));
    draw();
  };
  const clear = () => {
    strokesRef.current = [];
    hoverRef.current = 0;
    setHover(0);
    setStats(computeStats([]));
    draw();
  };

  const buildSession = (): LabSession => {
    const r = canvasRef.current?.getBoundingClientRect();
    return {
      format: "pencil-lab/1",
      createdAt: new Date().toISOString(),
      device: {
        userAgent: navigator.userAgent,
        devicePixelRatio: window.devicePixelRatio,
        screen: { width: screen.width, height: screen.height },
        canvasCss: { width: Math.round(r?.width ?? 0), height: Math.round(r?.height ?? 0) },
        mmPerCssPx: mmPerPx,
        secureContext: window.isSecureContext,
        supportsCoalesced,
        supportsPredicted,
        maxTouchPoints: navigator.maxTouchPoints,
      },
      promptText: PROMPT,
      hoverEvents: hoverRef.current,
      strokes: strokesRef.current,
    };
  };

  const download = async () => {
    const json = JSON.stringify({ stats, session: buildSession() }, null, 1);
    const name = `pencil-lab-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    const file = new File([json], name, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch {
        // Abbruch oder nicht möglich → normaler Download
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fmt = (v: number | null, digits = 0, unit = "") =>
    v === null ? "–" : `${v.toFixed(digits)}${unit}`;

  return (
    <div className="app">
      <header className="bar">
        <div>
          <h1>Pencil-Lab</h1>
          <p className="muted">Messung für Phase 0 – Abtastrate, Druck, Neigung</p>
        </div>
        <div className="badges">
          <Badge ok={window.isSecureContext} label="HTTPS" />
          <Badge ok={supportsCoalesced} label="Coalesced" />
          <Badge ok={supportsPredicted} label="Predicted" />
        </div>
      </header>

      <section className="prompt">
        <span className="muted">Schreib bitte in normaler Größe auf die Linien:</span>
        <strong>{PROMPT}</strong>
      </section>

      <canvas ref={canvasRef} className="pad" />

      <section className="stats">
        <Stat label="Striche" value={String(stats.strokes)} />
        <Stat label="Punkte" value={String(stats.points)} />
        <Stat
          label="Abtastrate"
          value={fmt(stats.sampleRateHz, 0, " Hz")}
          hint="Median Punktabstand"
        />
        <Stat label="Event-Rate" value={fmt(stats.eventRateHz, 0, " Hz")} hint="pointermove/s" />
        <Stat label="Punkte/Event" value={fmt(stats.pointsPerEvent, 2)} hint=">1 = Coalescing" />
        <Stat label="touchmove" value={fmt(stats.touchRateHz, 0, " Hz")} hint="Stylus-Vergleich" />
        <Stat
          label="Druck"
          value={
            stats.pressure
              ? `${stats.pressure.min.toFixed(2)}–${stats.pressure.max.toFixed(2)}`
              : "–"
          }
          hint={stats.pressure ? `${stats.pressure.distinct} Stufen` : undefined}
        />
        <Stat label="Neigung" value={stats.tiltSeen ? "ja" : "–"} />
        <Stat label="Altitude/Azimut" value={stats.altitudeSeen ? "ja" : "–"} />
        <Stat label="Hover-Events" value={String(hover)} />
        <Stat
          label="ID-Abweichungen"
          value={String(stats.pointerIdMismatches)}
          hint="iOS-18.2-Bug"
        />
        <Stat label="Gleiche Zeitstempel" value={String(stats.duplicateTimestamps)} />
      </section>

      <footer className="bar tools">
        <button type="button" onClick={undo} disabled={stats.strokes === 0}>
          Rückgängig
        </button>
        <button type="button" onClick={clear} disabled={stats.strokes === 0}>
          Leeren
        </button>
        <label className="toggle">
          <input
            type="checkbox"
            checked={allowAll}
            onChange={(e) => setAllowAll(e.target.checked)}
          />
          Finger/Maus erlauben
        </label>
        <button type="button" onClick={() => setCalibrating(true)}>
          Kalibrieren ({mmPerPx.toFixed(4)} mm/px)
        </button>
        <span className="spacer" />
        <button type="button" className="primary" onClick={download} disabled={stats.strokes === 0}>
          Messung speichern
        </button>
      </footer>

      {calibrating && (
        <div className="overlay">
          <div className="dialog">
            <h2>Kalibrieren</h2>
            <p className="muted">
              Lege eine Scheckkarte (EC-/Krankenkassenkarte) mit der langen Seite an den Balken und
              verschiebe den Regler, bis der Balken genau so lang ist wie die Karte (85,6 mm).
            </p>
            <div className="card-bar" style={{ width: `${CARD_MM / mmPerPx}px` }} />
            <input
              type="range"
              min={250}
              max={700}
              step={0.5}
              value={CARD_MM / mmPerPx}
              onChange={(e) => setMmPerPx(CARD_MM / Number(e.target.value))}
            />
            <div className="tools">
              <button type="button" onClick={() => setMmPerPx(DEFAULT_MM_PER_PX)}>
                Zurücksetzen
              </button>
              <span className="spacer" />
              <button type="button" className="primary" onClick={() => setCalibrating(false)}>
                Fertig
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Badge({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`badge ${ok ? "ok" : "bad"}`}>{label}</span>;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string | undefined }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <span className="value">{value}</span>
      {hint && <span className="muted small">{hint}</span>}
    </div>
  );
}
