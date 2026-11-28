import { type Export, type ExportFormat, paths } from "@gng/api-contract";
import { FALLBACK_NOTICE_DE } from "@gng/pdf-export/outline";
import { AlertTriangle, Check, Download, Loader2, Share2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { errorMessage, isApiError } from "@/lib/api";
import { fetchExport, fetchJob, startExport } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import {
  canShareFile,
  exportProblemMessage,
  exportSteps,
  fallbackInfo,
  isAbortError,
  suggestFilename,
  withExtension,
} from "./logic";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  docId: string;
  title: string;
  /** Autosave vor dem Export abschließen */
  flush: () => Promise<void>;
  /** Arbeitsblatt-Modus: Sprung zum Feld einer Warnung (`fieldId`) */
  onJumpToField?: (fieldId: string) => void;
}

type Phase = "idle" | "running" | "ready" | "failed";

const POLL_MS = 1000;

export function ExportDialog({ open, onOpenChange, docId, title, flush, onJumpToField }: Props) {
  const [format, setFormat] = useState<ExportFormat>("goodnotes");
  const [filename, setFilename] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [exp, setExp] = useState<Export | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReason, setShowReason] = useState(false);
  const [blobFile, setBlobFile] = useState<File | null>(null);
  const [canShare, setCanShare] = useState(false);
  const alive = useRef(true);
  const runId = useRef(0);
  const titleRef = useRef(title);
  titleRef.current = title;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Beim Öffnen zurücksetzen und Dateinamen vorschlagen
  useEffect(() => {
    if (!open) {
      runId.current++; // Polling beenden
      return;
    }
    setPhase("idle");
    setProgress(null);
    setExp(null);
    setError(null);
    setShowReason(false);
    setBlobFile(null);
    setCanShare(false);
    setFilename(suggestFilename(titleRef.current));
  }, [open]);

  const resultFormat: ExportFormat = exp?.format ?? exp?.requestedFormat ?? format;
  const fullName = withExtension(filename, resultFormat);

  const fail = useCallback((message: string) => {
    setError(message);
    setPhase("failed");
  }, []);

  const start = async () => {
    const my = ++runId.current;
    const stale = () => !alive.current || runId.current !== my;
    setPhase("running");
    setProgress(0);
    setError(null);
    setExp(null);
    try {
      await flush();
      const res = await startExport(docId, format);
      if (stale()) return;
      setExp(res.export);
      setProgress(res.job.progress);
      const exportId = res.export.id;
      const jobId = res.job.id;
      // Polling alle 1 s
      for (;;) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (stale()) return;
        const job = await fetchJob(jobId);
        if (stale()) return;
        setProgress(job.progress);
        if (job.status === "succeeded" || job.status === "failed") {
          const e = await fetchExport(exportId);
          if (stale()) return;
          setExp(e);
          if (job.status === "failed" || e.status === "failed") {
            fail(
              exportProblemMessage(job.error?.code) ??
                "Der Export hat nicht geklappt. Versuche es noch einmal.",
            );
          } else {
            setPhase("ready");
          }
          return;
        }
      }
    } catch (e) {
      if (stale()) return;
      const msg = isApiError(e) ? exportProblemMessage(e.code) : null;
      fail(msg ?? errorMessage(e));
      if (!msg) toast.error(errorMessage(e));
    }
  };

  // Datei vorab laden, damit „Teilen“ direkt auf den Tipp reagieren kann (User-Aktivierung)
  useEffect(() => {
    if (phase !== "ready" || !exp) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(paths.exports.file(exp.id), { credentials: "same-origin" });
        if (!res.ok) return;
        const blob = await res.blob();
        const file = new File([blob], fullName, { type: "application/octet-stream" });
        if (cancelled) return;
        setBlobFile(file);
        setCanShare(canShareFile(typeof navigator === "undefined" ? undefined : navigator, file));
      } catch {
        // Teilen bleibt dann einfach aus
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, exp, fullName]);

  const share = async () => {
    if (!blobFile) return;
    const file = new File([blobFile], fullName, { type: "application/octet-stream" });
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (!isAbortError(e))
        toast.error("Teilen hat nicht geklappt. Lade die Datei stattdessen herunter.");
    }
  };

  const fb = exp ? fallbackInfo(exp) : { isFallback: false, reason: null };
  const steps = exportSteps(progress, phase === "ready");
  const busy = phase === "running";

  return (
    <Dialog open={open} onOpenChange={(o) => (busy && !o ? onOpenChange(false) : onOpenChange(o))}>
      <DialogContent data-testid="export-dialog">
        <DialogHeader>
          <DialogTitle>Exportieren</DialogTitle>
          <DialogDescription>Wähle ein Format und gib der Datei einen Namen.</DialogDescription>
        </DialogHeader>

        {(phase === "idle" || phase === "failed") && (
          <>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-small font-medium">Format</legend>
              {(
                [
                  ["goodnotes", "GoodNotes (empfohlen)", "Striche bleiben bearbeitbar"],
                  ["pdf", "PDF", "Zum Ansehen und Drucken"],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 py-2 focus-within:ring-2 focus-within:ring-ring",
                    format === value && "border-accent bg-surface-2",
                  )}
                >
                  <input
                    type="radio"
                    name="export-format"
                    data-testid={`export-format-${value}`}
                    checked={format === value}
                    onChange={() => setFormat(value)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  <span className="flex flex-col">
                    <span className="font-medium">{label}</span>
                    <span className="text-small text-muted">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="grid gap-1 text-small font-medium">
              Dateiname
              <Input
                data-testid="export-filename"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                maxLength={100}
              />
            </label>
          </>
        )}

        <div aria-live="polite" data-testid="export-status" className="grid gap-3">
          {(phase === "running" || phase === "ready") && (
            <ol data-testid="export-progress" className="grid gap-2">
              {steps.map((s) => (
                <li key={s.key} className="flex items-center gap-2">
                  {s.state === "done" ? (
                    <Check className="size-5 text-success" aria-hidden="true" />
                  ) : s.state === "active" ? (
                    <Loader2 className="size-5 animate-spin text-accent" aria-hidden="true" />
                  ) : (
                    <span className="size-5 rounded-full border border-border" aria-hidden="true" />
                  )}
                  <span className={s.state === "todo" ? "text-muted" : undefined}>
                    {s.label}
                    <span className="sr-only">
                      {s.state === "done" ? " (fertig)" : s.state === "active" ? " (läuft)" : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}

          {phase === "ready" && (
            <p data-testid="export-ready" className="font-medium text-success">
              Fertig! Deine Datei ist bereit.
            </p>
          )}

          {phase === "failed" && error && (
            <p
              role="alert"
              data-testid="export-error"
              className="flex items-start gap-2 rounded-md border border-danger bg-danger/10 px-3 py-2"
            >
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
              {error}
            </p>
          )}

          {phase === "ready" && exp && exp.warnings.length > 0 && (
            <div
              data-testid="export-warnings"
              className="rounded-md border border-warning bg-warning/10 px-3 py-2"
            >
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle className="size-5 shrink-0 text-warning" aria-hidden="true" />
                Hinweise zum Export
              </p>
              <ul className="mt-1 grid gap-1 text-small">
                {exp.warnings.map((w, i) => (
                  <li
                    key={i}
                    data-testid={w.fieldId ? `export-warning-${w.fieldId}` : "export-warning"}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span>
                      {w.pageIndex !== null && w.pageIndex !== undefined
                        ? `Seite ${w.pageIndex + 1}: `
                        : ""}
                      {w.message}
                    </span>
                    {w.fieldId && onJumpToField && (
                      <Button
                        size="sm"
                        variant="outline"
                        data-testid="export-warning-jump"
                        onClick={() => onJumpToField(w.fieldId as string)}
                      >
                        Zum Feld
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {phase === "ready" && fb.isFallback && (
            <div
              data-testid="export-fallback-notice"
              className="rounded-md border border-warning bg-warning/10 px-3 py-2"
            >
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle className="size-5 shrink-0 text-warning" aria-hidden="true" />
                Als PDF exportiert – Striche sind nicht bearbeitbar.
              </p>
              <p className="mt-1 text-small">{FALLBACK_NOTICE_DE}</p>
              {fb.reason && (
                <>
                  <button
                    type="button"
                    className="mt-1 min-h-11 text-small text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    aria-expanded={showReason}
                    onClick={() => setShowReason((s) => !s)}
                  >
                    {showReason ? "Details ausblenden" : "Details anzeigen"}
                  </button>
                  {showReason && <p className="font-mono text-small break-all">{fb.reason}</p>}
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {phase === "ready" && exp ? (
            <>
              {canShare && (
                <Button data-testid="export-share" onClick={share}>
                  <Share2 aria-hidden="true" />
                  Teilen / In GoodNotes öffnen
                </Button>
              )}
              <Button
                asChild
                data-testid="export-download"
                variant={canShare ? "outline" : "default"}
              >
                <a href={paths.exports.file(exp.id)} download={fullName}>
                  <Download aria-hidden="true" />
                  Herunterladen
                </a>
              </Button>
            </>
          ) : (
            <Button data-testid="export-start" onClick={start} disabled={busy}>
              {busy ? "Läuft …" : phase === "failed" ? "Erneut versuchen" : "Export starten"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
