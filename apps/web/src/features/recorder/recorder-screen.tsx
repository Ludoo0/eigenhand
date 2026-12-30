import { paths } from "@gng/api-contract";
import type { Stroke } from "@gng/ink-core";
import { useRouter } from "@tanstack/react-router";
import { ArrowLeft, Eraser, Ruler, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useStore } from "zustand";
import { Button } from "@/components/ui/button";
import { markLibraryBuilding } from "@/features/profiles/building";
import { isOptionalField } from "@/features/profiles/paper";
import { fmtPercent, tx } from "@/i18n";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  currentDevice,
  deviceKey,
  loadCalibration,
  saveCalibration,
  suggestedMmPerPx,
} from "./calibration.ts";
import { CalibrationDialog } from "./calibration-dialog.tsx";
import { saveDemoStrokes } from "./demo-cells.ts";
import { QUALITY_MESSAGES } from "./quality.ts";
import { RecorderCell } from "./recorder-cell.tsx";
import {
  AUTO_ADVANCE_MS,
  activeCell,
  type CellInput,
  canComplete,
  capturedCells,
  createRecorderStore,
  groupCells,
  groupStatus,
  progress,
  totalCells,
} from "./store.ts";
import { type CellSave, type QueueStatus, SaveQueue } from "./sync.ts";
import { forgetSession } from "./use-recorder-session.ts";

export interface RecorderScreenProps {
  profileId: string;
  profileName: string;
  setKey: string;
  setTitle: string;
  /** null im Demo-Modus */
  sessionId: string | null;
  demo: boolean;
  cells: CellInput[];
  chars?: string | undefined;
  back: string;
}

/** Gerätedaten für CellStrokesBody.device (REQ-SMP-005). */
function deviceInfo(
  mmPerCssPx: number,
  pointerType: string,
  guideWidthMm: number,
  guideHeightMm: number,
) {
  const d = currentDevice();
  return {
    pointerType: pointerType === "touch" || pointerType === "mouse" ? pointerType : "pen",
    userAgent: navigator.userAgent.slice(0, 300),
    dpr: d.devicePixelRatio,
    mmPerPx: mmPerCssPx,
    canvasPx: [guideWidthMm / mmPerCssPx, guideHeightMm / mmPerCssPx] as [number, number],
  };
}

export function RecorderScreen(props: RecorderScreenProps) {
  const { profileId, setKey, sessionId, demo } = props;
  const router = useRouter();
  const [store] = useState(createRecorderStore);
  const state = useStore(store);

  const devKey = useRef(deviceKey(currentDevice())).current;
  const [calibrated, setCalibrated] = useState(
    () => loadCalibration(localStorage, devKey) !== null,
  );
  const [mmPerPx, setMmPerPx] = useState(() => suggestedMmPerPx(localStorage, devKey));
  const mmPerPxRef = useRef(mmPerPx);
  const pointerTypeRef = useRef("pen");
  mmPerPxRef.current = mmPerPx;
  const [dialogOpen, setDialogOpen] = useState(false);

  const [allowTouch, setAllowTouch] = useState(false);
  const [noPressure, setNoPressure] = useState(false);
  const [sync, setSync] = useState<QueueStatus>({ pending: 0, failed: 0, saving: false });
  const [completing, setCompleting] = useState(false);

  // Speicher-Warteschlange (offline-tolerant), merkt offene Zellen über Neuladen hinweg
  const queueRef = useRef<SaveQueue | null>(null);
  if (!queueRef.current) {
    queueRef.current = new SaveQueue({
      storage: localStorage,
      storageKey: `gng:recorder:queue:${sessionId ?? `demo:${profileId}:${setKey}`}`,
      save: async (cellKey: string, strokes: CellSave) => {
        if (demo) {
          saveDemoStrokes(localStorage, profileId, setKey, cellKey, strokes);
          return;
        }
        if (!sessionId) return;
        const url = paths.sampleSessions.cell(sessionId, cellKey);
        if (!strokes || strokes.length === 0) {
          await api(url, { method: "DELETE" });
        } else {
          await api(url, {
            method: "PUT",
            body: {
              strokes,
              device: deviceInfo(
                mmPerPxRef.current,
                pointerTypeRef.current,
                store.getState().cells[cellKey]?.guide.widthMm ?? 24,
                store.getState().cells[cellKey]?.guide.heightMm ?? 24,
              ),
            },
          });
        }
      },
      onChange: setSync,
      onError: (_cellKey, error) =>
        toast.error(tx.recorder.saveFailed(errorMessage(error)), {
          id: "recorder-save-error",
          action: { label: tx.common.retry, onClick: () => void queueRef.current?.flush() },
        }),
    });
  }
  const queue = queueRef.current;

  // Einmalig laden: Serverstand, darüber noch nicht gesendete lokale Änderungen
  const loaded = useRef(false);
  if (!loaded.current) {
    loaded.current = true;
    const restored = queue.restored();
    const merged = props.cells.map((c) =>
      c.cellKey in restored ? { ...c, strokes: restored[c.cellKey] ?? [] } : c,
    );
    store.getState().load(merged, { chars: props.chars });
  }

  useEffect(() => {
    void queue.flush();
    const onOnline = () => void queue.flush();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      queue.dispose();
    };
  }, [queue]);

  useEffect(() => {
    if (sync.failed === 0) toast.dismiss("recorder-save-error");
  }, [sync.failed]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => cancelTimer, [cancelTimer]);

  const persistCell = useCallback(
    (cellKey: string) => {
      const cell = store.getState().cells[cellKey];
      if (cell) queue.enqueue(cellKey, cell.strokes.length > 0 ? cell.strokes : null);
    },
    [store, queue],
  );

  /** Hinweis, wenn das verlassene Feld Striche hat, die noch nicht als geschrieben zählen. */
  const warnIfTooLittle = useCallback(() => {
    const cell = activeCell(store.getState());
    if (cell && cell.strokes.length > 0 && !cell.captured) {
      toast.message(QUALITY_MESSAGES.too_little_ink, { id: "recorder-quality" });
    }
  }, [store]);

  const goNext = useCallback(() => {
    cancelTimer();
    warnIfTooLittle();
    store.getState().advance();
  }, [store, cancelTimer, warnIfTooLittle]);

  const onStroke = useCallback(
    (cellKey: string, stroke: Stroke, pointerType: string) => {
      pointerTypeRef.current = pointerType;
      const q = store.getState().commitStroke(cellKey, stroke);
      if (!q) return;
      persistCell(cellKey);
      if (q.overflow) toast.message(QUALITY_MESSAGES.out_of_bounds, { id: "recorder-quality" });
      cancelTimer();
      timer.current = setTimeout(() => {
        timer.current = null;
        warnIfTooLittle();
        store.getState().autoAdvanceIfDue(cellKey);
      }, AUTO_ADVANCE_MS);
    },
    [store, persistCell, cancelTimer, warnIfTooLittle],
  );

  const onClear = useCallback(
    (cellKey: string) => {
      cancelTimer();
      if (store.getState().clear(cellKey)) persistCell(cellKey);
    },
    [store, persistCell, cancelTimer],
  );

  const active = activeCell(state);
  const group = state.groups[state.activeGroup];
  const cells = groupCells(state, state.activeGroup);
  const percent = Math.round(progress(state) * 100);
  const hasInk = capturedCells(state) > 0;
  const allDone = canComplete(state);

  const leave = useCallback(
    async (afterFlush: () => void) => {
      cancelTimer();
      const ok = await queue.flush();
      if (!ok) toast.error(tx.recorder.partUnsaved);
      afterFlush();
    },
    [queue, cancelTimer],
  );
  const goBack = () => void leave(() => router.history.push(props.back));

  const complete = async () => {
    setCompleting(true);
    try {
      const ok = await queue.flush();
      if (!ok) {
        toast.error(tx.recorder.notAllSaved);
        return;
      }
      if (!demo && sessionId) {
        const res = await api<{ job?: { id: string } }>(paths.sampleSessions.complete(sessionId), {
          method: "POST",
        });
        if (res?.job?.id) markLibraryBuilding(profileId, res.job.id);
        forgetSession(profileId, setKey);
      }
      toast.success(demo ? tx.recorder.practiceDone : tx.recorder.finished);
      router.history.push(props.back);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setCompleting(false);
    }
  };

  const statusText =
    sync.failed > 0
      ? tx.recorder.notSavedCount(sync.failed)
      : sync.saving || sync.pending > 0
        ? tx.common.saving
        : tx.recorder.allSaved;

  return (
    <div
      data-testid="recorder"
      className="flex h-dvh flex-col bg-bg text-text"
      data-demo={demo || undefined}
    >
      <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2">
        <Button variant="ghost" size="icon" aria-label={tx.common.back} onClick={goBack}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 truncate text-body font-medium">
          {props.profileName} · {props.setTitle}
        </div>
        <div
          data-testid="recorder-progress"
          role="progressbar"
          aria-label={tx.common.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="ml-auto flex min-w-40 flex-1 items-center gap-3 sm:max-w-sm"
        >
          <div className="h-2 flex-1 overflow-hidden rounded-lg bg-surface-2">
            <div
              className="h-full bg-accent transition-[width] duration-[var(--duration-base)] motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="w-12 text-right text-small tabular-nums">{fmtPercent(percent)}</span>
        </div>
        {calibrated && (
          <Button
            data-testid="recorder-calibrate"
            variant="outline"
            size="sm"
            onClick={() => setDialogOpen(true)}
          >
            <Ruler aria-hidden="true" />
            {tx.recorder.calibrate}
          </Button>
        )}
      </header>

      {demo && (
        <div
          data-testid="recorder-demo"
          className="border-b border-border bg-surface-2 px-4 py-1 text-center text-small text-muted"
        >
          {tx.recorder.practiceMode}
        </div>
      )}
      {!calibrated && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface-2 px-4 py-2 text-small">
          <span>{tx.recorder.calibrateHint}</span>
          <Button
            data-testid="recorder-calibrate"
            variant="outline"
            size="sm"
            onClick={() => setDialogOpen(true)}
          >
            <Ruler aria-hidden="true" />
            {tx.recorder.calibrateOnce}
          </Button>
        </div>
      )}

      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        {group && isOptionalField(`${setKey}.${group.label}`) && (
          <p data-testid="recorder-optional" className="text-small text-muted">
            {tx.recorder.optionalChar}
          </p>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p data-testid="recorder-prompt" aria-live="polite" className="text-h2">
            {tx.recorder.pleaseWrite} <span className="text-display">{group?.label ?? ""}</span>
          </p>
          <p
            data-testid="recorder-variant-label"
            aria-live="polite"
            className="text-body text-muted"
          >
            {tx.recorder.variant} {state.activeVariant + 1} {tx.common.of} {cells.length}
          </p>
        </div>

        <div
          className="flex gap-4 overflow-x-auto pb-2"
          role="group"
          aria-label={tx.recorder.cells}
        >
          {cells.map((cell, i) => (
            <RecorderCell
              key={cell.cellKey}
              index={i}
              cell={cell}
              active={cell.cellKey === active?.cellKey}
              enabled
              allowTouch={allowTouch}
              mmPerCssPx={mmPerPx}
              onActivate={(k) => {
                cancelTimer();
                store.getState().activateCell(k);
              }}
              onStrokeStart={cancelTimer}
              onStroke={onStroke}
              onClear={onClear}
              onPressureInfo={setNoPressure}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            data-testid="recorder-clear"
            variant="outline"
            disabled={!active || active.strokes.length === 0}
            onClick={() => active && onClear(active.cellKey)}
          >
            <Eraser aria-hidden="true" />
            {tx.recorder.clearCell}
          </Button>
          <Button
            data-testid="recorder-undo"
            variant="outline"
            disabled={!active || active.strokes.length === 0}
            onClick={() => {
              if (!active) return;
              cancelTimer();
              if (store.getState().undo(active.cellKey)) persistCell(active.cellKey);
            }}
          >
            <Undo2 aria-hidden="true" />
            {tx.common.undo}
          </Button>
          <Button data-testid="recorder-next" className="sm:ml-auto" onClick={goNext}>
            {tx.recorder.next}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-small">
          <label className="flex min-h-11 items-center gap-2">
            <input
              data-testid="recorder-allow-touch"
              type="checkbox"
              className="size-5 accent-accent"
              checked={allowTouch}
              onChange={(e) => setAllowTouch(e.target.checked)}
            />
            {tx.recorder.allowMouse}
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input
              data-testid="recorder-autoadvance"
              type="checkbox"
              className="size-5 accent-accent"
              checked={state.autoAdvance}
              onChange={(e) => {
                cancelTimer();
                store.getState().setAutoAdvance(e.target.checked);
              }}
            />
            {tx.recorder.autoAdvance}
          </label>
          <span
            data-testid="recorder-saving"
            aria-live="polite"
            className={cn("text-muted", sync.failed > 0 && "text-danger")}
          >
            {statusText}
          </span>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button data-testid="recorder-later" variant="outline" onClick={goBack}>
            {tx.recorder.later}
          </Button>
          {hasInk && (
            <Button
              data-testid="recorder-finish"
              disabled={completing}
              onClick={() => void complete()}
            >
              {tx.recorder.finish}
            </Button>
          )}
          {hasInk && !allDone && (
            <span className="text-small text-muted">{tx.recorder.missingLater}</span>
          )}
        </div>
        {noPressure && (
          <p className="text-small text-muted" aria-live="polite">
            {tx.recorder.noPressure}
          </p>
        )}
      </main>

      <nav
        data-testid="recorder-charbar"
        aria-label={tx.recorder.characters}
        className="flex items-center gap-1 overflow-x-auto border-t border-border bg-surface px-2 py-1"
      >
        {state.groups.map((g, i) => {
          const status = groupStatus(state, i);
          const isActive = i === state.activeGroup;
          // Ganze Sätze passen nicht in die 44-px-Taste: dort zählt die Nummer, der Text steht im Tooltip.
          const short = [...g.label].length <= 3;
          const shown = short ? g.label : String(i + 1);
          return (
            <button
              key={g.id}
              type="button"
              data-testid={`recorder-char-${shown}`}
              title={short ? undefined : g.label}
              data-status={status}
              aria-current={isActive ? "true" : undefined}
              aria-label={`${shown}${short ? "" : `: ${g.label}`}, ${status === "complete" ? tx.recorder.charDone : status === "partial" ? tx.recorder.charPartial : tx.recorder.charOpen}`}
              onClick={() => {
                cancelTimer();
                store.getState().setActive(i);
              }}
              className={cn(
                "relative flex size-11 min-h-11 min-w-11 shrink-0 flex-col items-center justify-center rounded-md text-body outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
                isActive && "bg-surface-2 ring-2 ring-accent",
              )}
            >
              <span>{shown}</span>
              <span
                aria-hidden="true"
                className={cn(
                  "text-[10px] leading-none",
                  status === "complete"
                    ? "text-success"
                    : status === "partial"
                      ? "text-warning"
                      : "text-muted",
                )}
              >
                {status === "missing" ? "○" : "●"}
              </span>
            </button>
          );
        })}
        <span className="ml-2 shrink-0 whitespace-nowrap pr-2 text-small text-muted">
          {tx.recorder.legend}
          {capturedCells(state)}/{totalCells(state)})
        </span>
      </nav>

      <CalibrationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialMmPerPx={mmPerPx}
        onSave={(v) => {
          saveCalibration(localStorage, devKey, v);
          setMmPerPx(v);
          setCalibrated(true);
        }}
      />
    </div>
  );
}
