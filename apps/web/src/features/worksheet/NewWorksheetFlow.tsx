/**
 * Import eines Arbeitsblatts (REQ-PAP-010–012, REQ-UX-008): Datei oder Kamera wählen, HEIC umwandeln, Grenzen
 * vorab prüfen, hochladen, Analyse abwarten, bei Fotos entzerren, Dokument anlegen und öffnen.
 * Genau eine gewählte Datei startet sofort; mehrere Fotos und Kamera-Fotos laufen über eine Liste mit „Weiter“.
 */
import type { Worksheet } from "@gng/api-contract";
import { useNavigate } from "@tanstack/react-router";
import { Camera, FileUp, Loader2, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { serverText, tx } from "@/i18n";
import { ApiError, errorMessage } from "@/lib/api";
import { useCreateDocument } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { JobFailedError, uploadWorksheet, waitForAnalysis, waitForJob } from "./api.ts";
import { RectifyEditor } from "./RectifyEditor.tsx";
import {
  classifyFile,
  fmtMb,
  prepareFiles,
  UploadPrepError,
  validateSelection,
} from "./upload-prep.ts";

type Step =
  | { name: "pick" }
  | { name: "working"; label: string; fraction: number | null }
  | { name: "rectify"; worksheet: Worksheet; page: number; version: number }
  | { name: "error"; message: string };

const ACCEPT =
  "application/pdf,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

const LABEL = {
  prepare: tx.worksheet.stepPrepare,
  upload: tx.worksheet.stepUpload,
  analyze: tx.worksheet.stepAnalyze,
  reanalyze: tx.worksheet.stepReanalyze,
  create: tx.worksheet.stepCreate,
} as const;

export const stripExt = (name: string): string => name.replace(/\.[^./\\]+$/, "").trim();

export function NewWorksheetFlow({
  profileId,
  onClose,
}: {
  profileId: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const createDoc = useCreateDocument();
  const [files, setFiles] = useState<File[]>([]);
  const [lastSource, setLastSource] = useState<"file" | "camera">("file");
  const [step, setStep] = useState<Step>({ name: "pick" });
  const abort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const camInput = useRef<HTMLInputElement>(null);

  const issues = validateSelection(files);
  const busy = step.name === "working";

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [busy, onClose]);

  const add = (list: FileList | null, source: "file" | "camera") => {
    if (!list || list.length === 0) return;
    const next = [...files, ...Array.from(list)];
    setFiles(next);
    setLastSource(source);
    // Genau eine Datei aus der Dateiauswahl: gleich loslegen (die Kamera fragt vorher nach weiteren Seiten)
    if (source === "file" && next.length === 1 && validateSelection(next).length === 0)
      void start(next);
  };

  const finish = async (ws: Worksheet) => {
    setStep({ name: "working", label: LABEL.create, fraction: null });
    try {
      const doc = await createDoc.mutateAsync({
        profileId,
        title: stripExt(ws.originalName).slice(0, 120),
        background: { kind: "worksheet", worksheetId: ws.id },
      });
      await navigate({ to: "/documents/$id/worksheet", params: { id: doc.id } });
    } catch (e) {
      const busy = e instanceof ApiError && (e.status === 422 || e.status === 409);
      setStep({
        name: "error",
        message: busy ? tx.worksheet.stillAnalyzing : errorMessage(e),
      });
    }
  };

  const start = async (selected: File[] = files) => {
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      setStep({ name: "working", label: LABEL.prepare, fraction: null });
      const prepared = await prepareFiles(selected, undefined, (d, t) =>
        setStep({ name: "working", label: LABEL.prepare, fraction: d / t }),
      );
      setStep({ name: "working", label: LABEL.upload, fraction: 0 });
      const res = await uploadWorksheet(prepared, {
        signal: ctl.signal,
        onProgress: (f) => setStep({ name: "working", label: LABEL.upload, fraction: f }),
      });
      setStep({ name: "working", label: LABEL.analyze, fraction: null });
      try {
        await waitForJob(res.jobId, {
          signal: ctl.signal,
          onProgress: (f) => setStep({ name: "working", label: LABEL.analyze, fraction: f }),
        });
      } catch (e) {
        // Fehler wie zu viele Seiten/Pixel stehen als analysisError am Arbeitsblatt (Upload ist immer 202)
        if (!(e instanceof JobFailedError)) throw e;
      }
      const ws = await waitForAnalysis(res.worksheet.id, { signal: ctl.signal });
      if (ws.analysisStatus === "failed")
        throw new JobFailedError(
          ws.analysisError ? serverText(ws.analysisError) : tx.worksheet.analysisFailed,
          null,
        );
      if (ws.pages.some((p) => p.isPhoto))
        setStep({ name: "rectify", worksheet: ws, page: firstPhoto(ws, 0), version: 0 });
      else await finish(ws);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      const message =
        e instanceof UploadPrepError || e instanceof JobFailedError ? e.message : errorMessage(e);
      setStep({ name: "error", message });
    }
  };

  const firstPhoto = (ws: Worksheet, from: number): number => {
    const i = ws.pages.findIndex((p, k) => k >= from && p.isPhoto);
    return i;
  };

  const afterRectify = async (ws: Worksheet, page: number, applied: boolean) => {
    let current = ws;
    if (applied) {
      setStep({ name: "working", label: LABEL.reanalyze, fraction: null });
      try {
        current = await waitForAnalysis(ws.id);
      } catch (e) {
        setStep({ name: "error", message: errorMessage(e) });
        return;
      }
    }
    if (current.analysisStatus === "failed") {
      setStep({
        name: "error",
        message: current.analysisError
          ? serverText(current.analysisError)
          : tx.worksheet.analysisFailed,
      });
      return;
    }
    const next = firstPhoto(current, page + 1);
    if (next >= 0) setStep({ name: "rectify", worksheet: current, page: next, version: 1 });
    else await finish(current);
  };

  const photoCount = files.filter((f) => classifyFile(f) !== "pdf").length;

  return (
    <div
      data-testid="new-worksheet-flow"
      role="dialog"
      aria-modal="true"
      aria-label={tx.worksheet.addWorksheet}
      className="fixed inset-0 z-50 flex flex-col bg-bg text-text"
    >
      <header className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
        <h2 className="text-h2">{tx.worksheet.addWorksheet}</h2>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto"
          aria-label={tx.common.close}
          data-testid="ws-flow-close"
          onClick={() => {
            abort.current?.abort();
            onClose();
          }}
        >
          <X />
        </Button>
      </header>

      {step.name === "pick" && (
        <div className="mx-auto flex w-full max-w-xl min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
          <p className="text-muted">{tx.worksheet.chooseHint}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={files.length > 0 ? "outline" : "default"}
              data-testid="ws-pick-file"
              onClick={() => fileInput.current?.click()}
            >
              <FileUp aria-hidden="true" />
              {files.length > 0 ? tx.worksheet.anotherFile : tx.worksheet.chooseFile}
            </Button>
            <Button
              variant="outline"
              data-testid="ws-pick-camera"
              onClick={() => camInput.current?.click()}
            >
              <Camera aria-hidden="true" />
              {files.length > 0 && lastSource === "camera"
                ? tx.worksheet.anotherPhoto
                : tx.worksheet.takePhoto}
            </Button>
          </div>
          <input
            ref={fileInput}
            data-testid="ws-input-file"
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              add(e.target.files, "file");
              e.target.value = "";
            }}
          />
          <input
            ref={camInput}
            data-testid="ws-input-camera"
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              add(e.target.files, "camera");
              e.target.value = "";
            }}
          />
          <p className="text-small text-muted" data-testid="ws-capture-tips">
            {tx.worksheet.photoTips}
          </p>

          {files.length > 0 && (
            <p className="text-small font-medium" data-testid="ws-selected-title">
              {files.length === 1
                ? tx.worksheet.selection
                : tx.worksheet.selectionPages(files.length)}
            </p>
          )}
          {files.length > 0 && (
            <ul data-testid="ws-selected" className="grid gap-1">
              {files.map((f, i) => (
                <li
                  key={i}
                  className="flex items-center gap-2 rounded-md border border-border bg-surface px-3"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {f.name} <span className="text-small text-muted">({fmtMb(f.size)})</span>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tx.worksheet.removeFile(f.name)}
                    onClick={() => setFiles((cur) => cur.filter((_, k) => k !== i))}
                  >
                    <Trash2 className="text-danger" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {files.length > 0 && issues.length > 0 && (
            <ul role="alert" data-testid="ws-issues" className="grid gap-1 text-danger">
              {issues.map((s, i) => (
                <li key={i}>{s.message}</li>
              ))}
            </ul>
          )}
          <div className="mt-auto flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              {tx.common.cancel}
            </Button>
            {files.length > 0 && (
              <Button
                data-testid="ws-upload"
                disabled={issues.length > 0}
                onClick={() => void start()}
              >
                {photoCount > 1 ? tx.worksheet.continuePhotos(photoCount) : tx.common.continue}
              </Button>
            )}
          </div>
        </div>
      )}

      {step.name === "working" && (
        <div
          data-testid="ws-progress"
          role="status"
          aria-live="polite"
          className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 p-6"
        >
          <Loader2 className="size-8 animate-spin text-accent" aria-hidden="true" />
          <p>{step.label}</p>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            {...(step.fraction !== null && { "aria-valuenow": Math.round(step.fraction * 100) })}
          >
            <div
              className={cn(
                "h-full bg-accent transition-all",
                step.fraction === null && "w-1/3 animate-pulse",
              )}
              style={
                step.fraction === null
                  ? undefined
                  : { width: `${Math.round(step.fraction * 100)}%` }
              }
            />
          </div>
        </div>
      )}

      {step.name === "error" && (
        <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <p role="alert" data-testid="ws-error" className="text-danger">
            {step.message}
          </p>
          <p className="text-small text-muted">{tx.worksheet.checkConnection}</p>
          <Button
            variant="outline"
            data-testid="ws-error-back"
            onClick={() => setStep({ name: "pick" })}
          >
            {tx.worksheet.retryOnce}
          </Button>
        </div>
      )}

      {step.name === "rectify" && (
        <RectifyEditor
          key={`${step.page}`}
          worksheetId={step.worksheet.id}
          pageIndex={step.page}
          pageCount={step.worksheet.pageCount}
          page={step.worksheet.pages[step.page]}
          imageVersion={step.version}
          onApplied={() => void afterRectify(step.worksheet, step.page, true)}
          onSkip={() => void afterRectify(step.worksheet, step.page, false)}
        />
      )}
    </div>
  );
}
