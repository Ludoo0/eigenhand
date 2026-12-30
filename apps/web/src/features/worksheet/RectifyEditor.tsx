/**
 * 4-Punkt-Entzerrung (REQ-PAP-012): Ecken mit Finger/Stift ziehen, Lupe am Griff, Ziel A4/A4 quer/auto,
 * Scan-Look. „Übernehmen“ sendet die Ecken normiert 0–1 (`POST rectify`), wartet auf den Job und meldet zurück.
 */
import type { WorksheetPageMeta } from "@gng/api-contract";
import { Camera, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { tx } from "@/i18n";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { imageWidthFor, pageImageUrl, rectifyWorksheet, waitForJob } from "./api.ts";
import {
  type Corners,
  defaultCorners,
  fromNormalized,
  isValidQuad,
  loupePlacement,
  loupeSourceRect,
  type Pt,
  toNormalized,
} from "./geometry.ts";

const LOUPE_PX = 120;
const LOUPE_FACTOR = 3;
const HIT_PX = 44;
const LABELS = [
  tx.worksheet.topLeft,
  tx.worksheet.topRight,
  tx.worksheet.bottomRight,
  tx.worksheet.bottomLeft,
] as const;

type Target = "a4" | "a4_landscape" | "auto";
const TARGETS: { id: Target; label: string }[] = [
  { id: "auto", label: tx.worksheet.auto },
  { id: "a4", label: tx.worksheet.a4Portrait },
  { id: "a4_landscape", label: tx.worksheet.a4Landscape },
];

export function initialCorners(
  page: Pick<WorksheetPageMeta, "suggestedCorners"> | undefined,
): Corners {
  const s = page?.suggestedCorners?.corners;
  return s ? ([{ ...s[0] }, { ...s[1] }, { ...s[2] }, { ...s[3] }] as Corners) : defaultCorners();
}

export function RectifyEditor(props: {
  worksheetId: string;
  pageIndex: number;
  pageCount: number;
  page: WorksheetPageMeta | undefined;
  imageVersion: number;
  /** Nach erfolgreichem Entzerren (Job fertig) */
  onApplied: () => void;
  /** Foto unverändert verwenden / Schließen */
  onSkip: () => void;
  /** Beschriftung des Weglassen-Links (Standard: „Foto unverändert verwenden“; im Editor „Abbrechen“) */
  skipLabel?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 320, height: 420 });
  const [corners, setCorners] = useState<Corners>(() => initialCorners(props.page));
  const [active, setActive] = useState<number | null>(null);
  const [target, setTarget] = useState<Target>("auto");
  const [scanLook, setScanLook] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Neue Seite: Startwerte neu setzen
  const metaKey = `${props.pageIndex}:${props.imageVersion}`;
  useEffect(() => {
    setCorners(initialCorners(props.page));
    setLoaded(false);
    setError(null);
  }, [metaKey]);

  const [fitW, setFitW] = useState(360);
  useEffect(() => {
    const el = boxRef.current?.parentElement;
    if (!el) return;
    const measure = () => setFitW(Math.max(240, Math.min(el.clientWidth - 24, 900)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onImgLoad = () => {
    const img = imgRef.current;
    if (!img) return;
    setSize({ width: fitW, height: (fitW * img.naturalHeight) / img.naturalWidth });
    setLoaded(true);
  };
  // Größe bei Breitenänderung nachführen
  useEffect(() => {
    const img = imgRef.current;
    if (img?.naturalWidth)
      setSize({ width: fitW, height: (fitW * img.naturalHeight) / img.naturalWidth });
  }, [fitW]);

  const px = corners.map((c) => fromNormalized(c, size));
  const valid = isValidQuad(corners);

  const drawLoupe = (i: number, c: Corners) => {
    const cv = loupeRef.current;
    const img = imgRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !img || !ctx || !img.naturalWidth) return;
    const p = c[i] as Pt;
    const r = loupeSourceRect(
      p,
      { width: img.naturalWidth, height: img.naturalHeight },
      LOUPE_PX,
      LOUPE_FACTOR,
    );
    ctx.clearRect(0, 0, LOUPE_PX, LOUPE_PX);
    ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, LOUPE_PX, LOUPE_PX);
    // Fadenkreuz am Griff (Mitte, außer an den Bildrändern)
    const cx = ((p.x * img.naturalWidth - r.sx) / r.sw) * LOUPE_PX;
    const cy = ((p.y * img.naturalHeight - r.sy) / r.sh) * LOUPE_PX;
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();
  };

  const moveTo = (i: number, e: React.PointerEvent) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    const n = toNormalized({ x: e.clientX - r.left, y: e.clientY - r.top }, r);
    const next = corners.map((c, k) => (k === i ? n : c)) as Corners;
    setCorners(next);
  };

  useEffect(() => {
    if (active !== null) drawLoupe(active, corners);
  }, [active, corners]);

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await rectifyWorksheet(props.worksheetId, {
        pageIndex: props.pageIndex,
        corners,
        target,
        scanLook,
      });
      await waitForJob(res.job.id);
      props.onApplied();
    } catch (e) {
      const msg = errorMessage(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const activePx = active !== null ? (px[active] as Pt) : null;
  const loupePos = activePx ? loupePlacement(activePx, size, LOUPE_PX) : null;
  const polygon = px.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <div data-testid="rectify-editor" className="flex min-h-0 flex-1 flex-col bg-bg">
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {props.pageCount > 1 && (
          <p data-testid="rectify-step" className="mb-1 text-h2">
            {tx.common.page} {props.pageIndex + 1} {tx.common.of} {props.pageCount}
          </p>
        )}
        <p className="mb-2 flex items-start gap-2 text-body" data-testid="rectify-hint">
          <Camera className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {tx.worksheet.dragCorners}
            <span className="block text-small text-muted">{tx.worksheet.loupeHint}</span>
          </span>
        </p>
        <div
          ref={boxRef}
          className="relative mx-auto select-none"
          style={{ width: size.width, height: size.height, touchAction: "none" }}
        >
          <img
            ref={imgRef}
            data-testid="rectify-image"
            src={pageImageUrl(
              props.worksheetId,
              props.pageIndex,
              imageWidthFor(fitW, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1),
              props.imageVersion,
            )}
            alt={tx.worksheet.photoPage(props.pageIndex + 1)}
            draggable={false}
            onLoad={onImgLoad}
            onError={() => setError(tx.worksheet.photoFailed)}
            className="absolute inset-0 size-full"
          />
          {!loaded && !error && (
            <div className="absolute inset-0 grid place-items-center">
              <Loader2
                className="size-6 animate-spin text-muted"
                aria-label={tx.worksheet.photoLoading}
              />
            </div>
          )}
          <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
            <polygon
              points={polygon}
              fill="var(--color-accent)"
              fillOpacity={0.12}
              stroke={valid ? "var(--color-accent)" : "var(--color-danger)"}
              strokeWidth={2}
            />
          </svg>
          {px.map((p, i) => (
            <button
              key={i}
              type="button"
              data-testid={`rectify-corner-${i}`}
              aria-label={tx.worksheet.corner(LABELS[i])}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setActive(i);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(i, e);
              }}
              onPointerUp={() => setActive(null)}
              onPointerCancel={() => setActive(null)}
              className="absolute grid place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{
                left: p.x - HIT_PX / 2,
                top: p.y - HIT_PX / 2,
                width: HIT_PX,
                height: HIT_PX,
                touchAction: "none",
              }}
            >
              <span
                className={cn(
                  "size-5 rounded-full border-2 border-accent bg-paper shadow",
                  active === i && "bg-accent",
                )}
              />
            </button>
          ))}
          {loupePos && (
            <canvas
              ref={loupeRef}
              data-testid="rectify-loupe"
              width={LOUPE_PX}
              height={LOUPE_PX}
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full border-2 border-accent bg-paper shadow-lg"
              style={{ left: loupePos.x, top: loupePos.y, width: LOUPE_PX, height: LOUPE_PX }}
            />
          )}
          {/* Lupen-Canvas bleibt gemountet, sobald ein Griff aktiv war (ref muss existieren) */}
          {!loupePos && (
            <canvas
              ref={loupeRef}
              width={LOUPE_PX}
              height={LOUPE_PX}
              className="hidden"
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      <div className="border-t border-border bg-surface px-3 py-2">
        <details className="mb-2" data-testid="rectify-options">
          <summary className="min-h-11 cursor-pointer py-2.5 text-small text-muted">
            {tx.worksheet.moreOptions}
          </summary>
          <div className="grid gap-2 pb-2">
            <fieldset
              className="flex flex-wrap items-center gap-1"
              aria-label={tx.worksheet.sheetFormat}
            >
              <legend className="sr-only">{tx.worksheet.sheetFormat}</legend>
              {TARGETS.map((t) => (
                <label
                  key={t.id}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-small",
                    target === t.id ? "border-accent bg-accent/10" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name="rectify-target"
                    data-testid={`rectify-target-${t.id}`}
                    className="sr-only"
                    checked={target === t.id}
                    onChange={() => setTarget(t.id)}
                  />
                  {t.label}
                </label>
              ))}
            </fieldset>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-small">
              <input
                type="checkbox"
                data-testid="rectify-scanlook"
                className="size-5"
                checked={scanLook}
                onChange={(e) => setScanLook(e.target.checked)}
              />
              <span>
                {tx.worksheet.scanLook}
                <span className="block text-muted">{tx.worksheet.scanLookHint}</span>
              </span>
            </label>
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            data-testid="rectify-apply"
            onClick={() => void apply()}
            disabled={busy || !valid}
          >
            {busy ? tx.worksheet.rectifying : tx.worksheet.looksGood}
          </Button>
          <button
            type="button"
            data-testid="rectify-skip"
            onClick={props.onSkip}
            disabled={busy}
            className="min-h-11 text-small text-accent underline underline-offset-4 disabled:opacity-50"
          >
            {props.skipLabel ?? tx.worksheet.useUnchanged}
          </button>
          {error && (
            <span role="alert" data-testid="rectify-error" className="text-small text-danger">
              {error}
            </span>
          )}
        </div>
      </div>
      {!valid && (
        <p role="status" className="px-3 pb-2 text-small text-danger" data-testid="rectify-invalid">
          {tx.worksheet.cornersInvalid}
        </p>
      )}
    </div>
  );
}
