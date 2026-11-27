/**
 * Rohdaten-Aufnahme für den Pencil-Messtest (Roadmap REQ-RMP-005, Spec 02 REQ-SMP-001…007).
 * Koordinaten in mm (kalibriert), Zeiten in ms.
 */

export interface LabPoint {
  /** mm relativ zur Zeichenfläche */
  x: number;
  y: number;
  /** ms seit Strichbeginn */
  t: number;
  /** PointerEvent.timeStamp (ms seit timeOrigin), für Ratenmessung */
  ts: number;
  p: number;
  tiltX: number;
  tiltY: number;
  altitude?: number;
  azimuth?: number;
}

export interface LabStroke {
  pointerType: string;
  pointerId: number;
  /** epoch ms des Strichbeginns */
  t0: number;
  points: LabPoint[];
  /** Anzahl ausgelöster pointermove-Events (ohne Coalescing) */
  moveEvents: number;
  /** Punkte, die aus getCoalescedEvents stammen */
  coalescedPoints: number;
  /** Summe der vorhergesagten Punkte (nur gezählt, nie gespeichert) */
  predictedPoints: number;
  /** coalesced Events mit abweichender pointerId (iOS-18.2-Bug) */
  pointerIdMismatches: number;
  /** touchmove-Events mit touchType "stylus" während des Strichs (Vergleich, REQ-SMP-007) */
  stylusTouchMoves: number;
  /** Höchster touch.force-Wert der Stylus-Touches (Vergleich zu pressure) */
  maxTouchForce: number;
}

export interface LabSession {
  format: "pencil-lab/1";
  createdAt: string;
  device: {
    userAgent: string;
    devicePixelRatio: number;
    screen: { width: number; height: number };
    canvasCss: { width: number; height: number };
    mmPerCssPx: number;
    secureContext: boolean;
    supportsCoalesced: boolean;
    supportsPredicted: boolean;
    maxTouchPoints: number;
  };
  promptText: string;
  hoverEvents: number;
  strokes: LabStroke[];
}

export interface LabStats {
  strokes: number;
  points: number;
  /** Median-Abstand aufeinanderfolgender Punkte in ms → Hz */
  sampleRateHz: number | null;
  /** pointermove-Events pro Sekunde Kontaktzeit */
  eventRateHz: number | null;
  /** Punkte pro pointermove-Event (>1 = Coalescing wirkt) */
  pointsPerEvent: number | null;
  /** Stylus-touchmove pro Sekunde Kontaktzeit */
  touchRateHz: number | null;
  pressure: { min: number; max: number; mean: number; distinct: number } | null;
  tiltSeen: boolean;
  altitudeSeen: boolean;
  duplicateTimestamps: number;
  pointerIdMismatches: number;
  predictedPoints: number;
  contactMs: number;
}

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

export function computeStats(strokes: readonly LabStroke[]): LabStats {
  const dts: number[] = [];
  const pressures: number[] = [];
  let points = 0;
  let moveEvents = 0;
  let touchMoves = 0;
  let contactMs = 0;
  let duplicateTimestamps = 0;
  let pointerIdMismatches = 0;
  let predictedPoints = 0;
  let tiltSeen = false;
  let altitudeSeen = false;

  for (const s of strokes) {
    points += s.points.length;
    moveEvents += s.moveEvents;
    touchMoves += s.stylusTouchMoves;
    pointerIdMismatches += s.pointerIdMismatches;
    predictedPoints += s.predictedPoints;
    const first = s.points[0];
    const last = s.points[s.points.length - 1];
    if (first && last) contactMs += last.ts - first.ts;
    for (let i = 0; i < s.points.length; i++) {
      const pt = s.points[i] as LabPoint;
      pressures.push(pt.p);
      if (pt.tiltX !== 0 || pt.tiltY !== 0) tiltSeen = true;
      if (pt.altitude !== undefined) altitudeSeen = true;
      if (i > 0) {
        const dt = pt.ts - (s.points[i - 1] as LabPoint).ts;
        if (dt === 0) duplicateTimestamps++;
        else if (dt > 0 && dt < 100) dts.push(dt);
      }
    }
  }

  const medDt = median(dts);
  const seconds = contactMs / 1000;
  const pressure =
    pressures.length === 0
      ? null
      : {
          min: Math.min(...pressures),
          max: Math.max(...pressures),
          mean: pressures.reduce((a, b) => a + b, 0) / pressures.length,
          distinct: new Set(pressures.map((p) => p.toFixed(3))).size,
        };

  return {
    strokes: strokes.length,
    points,
    sampleRateHz: medDt ? 1000 / medDt : null,
    eventRateHz: seconds > 0 ? moveEvents / seconds : null,
    pointsPerEvent: moveEvents > 0 ? points / moveEvents : null,
    touchRateHz: seconds > 0 ? touchMoves / seconds : null,
    pressure,
    tiltSeen,
    altitudeSeen,
    duplicateTimestamps,
    pointerIdMismatches,
    predictedPoints,
    contactMs,
  };
}

/** Liest einen Punkt aus einem PointerEvent (Ursprung = linke obere Ecke der Fläche). */
export function toLabPoint(
  ev: PointerEvent,
  rect: DOMRect,
  mmPerCssPx: number,
  strokeStartTs: number,
): LabPoint {
  const pt: LabPoint = {
    x: round((ev.clientX - rect.left) * mmPerCssPx, 3),
    y: round((ev.clientY - rect.top) * mmPerCssPx, 3),
    t: round(ev.timeStamp - strokeStartTs, 2),
    ts: round(ev.timeStamp, 3),
    p: ev.pressure,
    tiltX: ev.tiltX,
    tiltY: ev.tiltY,
  };
  const ext = ev as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number };
  if (typeof ext.altitudeAngle === "number") pt.altitude = round(ext.altitudeAngle, 4);
  if (typeof ext.azimuthAngle === "number") pt.azimuth = round(ext.azimuthAngle, 4);
  return pt;
}

const round = (v: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
