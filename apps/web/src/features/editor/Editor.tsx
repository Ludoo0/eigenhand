import {
  type Document,
  type DocumentLayout,
  isLayoutEmpty,
  type PageFormat,
  type PenSpec,
  paths,
} from "@gng/api-contract";
import type { InkDocument, PaperSpec } from "@gng/ink-core";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CloudOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLibraryBuilding } from "@/features/profiles/building";
import { tx } from "@/i18n";
import { api, errorMessage, isRevisionConflict } from "@/lib/api";
import { patchDocument, qk, useProfile } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { ExportDialog } from "../export/ExportDialog";
import { Autosave, type AutosaveStatus } from "./autosave";
import { ConflictDialog } from "./ConflictDialog";
import { ensureMathSupport, getDemoLibrary, renderPreview } from "./engine";
import { LayoutPanel } from "./LayoutPanel";
import { layoutPatch } from "./layout-fields";
import { useGlyphLibrary } from "./library";
import type { MarkdownConversion } from "./markdown-hint";
import { DEFAULT_FORMAT, PEN_WIDTH_MM, pageSizeOf, penToEngine } from "./options";
import { PreviewPane } from "./PreviewPane";
import { recordTargetFor } from "./record-target";
import { TextPane } from "./TextPane";
import { Toolbar } from "./Toolbar";
import { Warnings } from "./Warnings";

const SPLIT_KEY = "gng.editor.split";
const clampSplit = (v: number) => Math.min(0.7, Math.max(0.25, v));

function readSplit(): number {
  try {
    const v = Number(localStorage.getItem(SPLIT_KEY));
    return v > 0 ? clampSplit(v) : 0.4;
  } catch {
    return 0.4;
  }
}

/** Querformat/breit: Zwei Spalten; sonst Tabs. */
function useWide(): boolean {
  const query = "(min-width: 900px) and (orientation: landscape)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

const randomSeed = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] ?? 0) % 2 ** 31;
};

function SaveStatus({
  status,
  offline,
  onRetry,
}: {
  status: AutosaveStatus;
  offline: boolean;
  onRetry: () => void;
}) {
  let text = tx.common.saved;
  if (status === "dirty" || status === "saving") text = tx.common.saving;
  if (status === "conflict") text = tx.common.conflict;
  return (
    <div
      data-testid="editor-save-status"
      aria-live="polite"
      className="flex items-center gap-2 text-small text-muted"
    >
      {status === "error" ? (
        <>
          <CloudOff className="size-4 text-danger" aria-hidden="true" />
          <span>
            {offline ? tx.common.offline : tx.common.error} {tx.common.notSaved}
          </span>
          <Button size="sm" variant="outline" onClick={onRetry}>
            {tx.common.retry}
          </Button>
        </>
      ) : (
        <span>{text}</span>
      )}
    </div>
  );
}

export function Editor({ doc, onReload }: { doc: Document; onReload: () => Promise<void> }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const wide = useWide();
  const profile = useProfile(doc.profileId);
  const libQ = useGlyphLibrary(doc.profileId);
  const building = useLibraryBuilding(doc.profileId);

  const firstPage = doc.pages[0];
  const [source, setSource] = useState(doc.source);
  const [title, setTitle] = useState(doc.title);
  const [pen, setPen] = useState<PenSpec>(doc.pen);
  const [seed, setSeed] = useState(doc.seed);
  const [paper, setPaper] = useState<PaperSpec>(
    firstPage?.background.kind === "paper" ? firstPage.background.paper : { kind: "blank" },
  );
  const [format, setFormat] = useState<PageFormat>(firstPage?.format ?? DEFAULT_FORMAT);
  const [status, setStatus] = useState<AutosaveStatus>("saved");
  const [layout, setLayout] = useState<DocumentLayout>(doc.layout);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [ignoredFields, setIgnoredFields] = useState<string[]>([]);
  const [adjustedFields, setAdjustedFields] = useState<string[]>([]);
  const [conversions, setConversions] = useState<MarkdownConversion[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [tab, setTab] = useState<"text" | "preview">("text");
  const [split, setSplit] = useState(readSplit);
  const [conflictBusy, setConflictBusy] = useState(false);

  // --- Autosave ---------------------------------------------------------
  const [autosave] = useState(
    () =>
      new Autosave({
        revision: doc.revision,
        isConflict: isRevisionConflict,
        onStatus: setStatus,
        save: async (revision, patch) => {
          const saved = await patchDocument(doc.id, { revision, ...patch });
          qc.setQueryData(qk.document(doc.id), saved);
          return { revision: saved.revision };
        },
      }),
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (autosave.hasUnsaved) {
        void autosave.flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    const online = () => void autosave.retry();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("online", online);
      void autosave.flush(); // vor dem Verlassen speichern
    };
  }, [autosave]);

  const onSource = (v: string) => {
    setSource(v);
    autosave.update({ source: v });
  };
  const onTitle = (v: string) => {
    setTitle(v);
    autosave.update({ title: v });
  };
  const onPen = (p: PenSpec) => {
    setPen(p);
    autosave.update({ pen: p });
  };
  const onReroll = () => {
    const s = randomSeed();
    setSeed(s);
    autosave.update({ seed: s });
  };

  // --- Papier/Format: Teil des Dokument-PATCH (PatchDocumentBody.paper/format) ---
  const onPaper = (p: PaperSpec) => {
    setPaper(p);
    autosave.update({ paper: p });
  };
  const onFormat = (f: PageFormat) => {
    setFormat(f);
    autosave.update({ format: f });
  };

  // --- Schrift & Layout: Teil des Dokument-PATCH (ersetzt als Ganzes, null = zurücksetzen) ---
  const onLayout = (l: DocumentLayout) => {
    setLayout(l);
    autosave.update({ layout: layoutPatch(l) });
  };

  // --- Vorschau ---------------------------------------------------------
  const library = useMemo(() => libQ.data ?? getDemoLibrary(1), [libQ.data]);
  const isDemo = !libQ.isPending && !libQ.data;
  const [ink, setInk] = useState<InkDocument | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [texWarnings, setTexWarnings] = useState<string[]>([]);
  const [overflow, setOverflow] = useState(false);
  const [renderMs, setRenderMs] = useState<number | null>(null);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);

  const penEngine = useMemo(() => penToEngine(pen), [pen]);
  const renderParams = profile.data?.renderParams;
  const size = useMemo(() => pageSizeOf(format), [format]);

  useEffect(() => {
    if (libQ.isPending) return;
    setRendering(true);
    let raf = 0;
    let cancelled = false;
    const timer = setTimeout(() => {
      // Mathe (MathJax) wird erst bei Bedarf geladen, damit Texte ohne Formeln das Bundle nicht tragen.
      void ensureMathSupport(source).then(() => {
        if (cancelled) return;
        // eine Frame-Pause, damit der Fortschrittsbalken erscheint
        raf = requestAnimationFrame(renderNow);
      });
      function renderNow() {
        try {
          const out = renderPreview({
            source,
            library,
            paper,
            size,
            seed,
            layout,
            pen: penEngine,
            ...(renderParams && { renderParams }),
          });
          setInk(out.ink);
          setMissing(out.missing);
          setConversions(out.conversions);
          setIgnoredFields(out.ignoredFields);
          setAdjustedFields(out.adjustedFields);
          setTexWarnings(out.texWarnings);
          setOverflow(out.overflow);
          setRenderMs(out.renderMs);
          setRenderError(null);
        } catch (e) {
          setRenderError(e instanceof Error ? e.message : tx.common.error);
        } finally {
          setRendering(false);
        }
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [source, library, paper, size, seed, layout, penEngine, libQ.isPending, renderParams]);

  const goRecord = useCallback(
    async (chars: string[]) => {
      await autosave.flush();
      const target = recordTargetFor(chars);
      void navigate({
        to: "/profiles/$id/record",
        params: { id: doc.profileId },
        search: { chars: target.chars, set: target.set, back: `/documents/${doc.id}` },
      });
    },
    [autosave, doc.id, doc.profileId, navigate],
  );

  // --- Teiler -----------------------------------------------------------
  const rowRef = useRef<HTMLDivElement>(null);
  const saveSplit = (v: number) => {
    try {
      localStorage.setItem(SPLIT_KEY, String(v));
    } catch {
      // ohne Speicher weiter
    }
  };
  const onDividerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onDividerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !rowRef.current) return;
    const r = rowRef.current.getBoundingClientRect();
    setSplit(clampSplit((e.clientX - r.left) / r.width));
  };
  const onDividerUp = () => saveSplit(split);
  const onDividerKey = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowLeft" ? -0.02 : e.key === "ArrowRight" ? 0.02 : 0;
    if (!d) return;
    e.preventDefault();
    const v = clampSplit(split + d);
    setSplit(v);
    saveSplit(v);
  };

  // --- Konflikt ---------------------------------------------------------
  const onOverwrite = async () => {
    setConflictBusy(true);
    try {
      const fresh = await api<Document>(paths.documents.byId(doc.id));
      await autosave.overwrite(fresh.revision);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setConflictBusy(false);
    }
  };
  const onConflictReload = async () => {
    setConflictBusy(true);
    autosave.discard();
    try {
      await onReload();
    } finally {
      setConflictBusy(false);
    }
  };

  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  const bannerBuilding = building && (
    <div
      role="status"
      data-testid="library-building-banner"
      className="flex items-center gap-2 border-b border-border bg-accent/10 px-3 py-2 text-small"
    >
      {tx.editor.building}
    </div>
  );
  const bannerDemo = isDemo && !building && (
    <div
      data-testid="demo-library-banner"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-warning/10 px-3 py-2 text-small"
    >
      <span>{tx.common.demoHandwriting}</span>
      <Link
        to="/profiles/$id/record"
        params={{ id: doc.profileId }}
        search={{ back: `/documents/${doc.id}` }}
        className="inline-flex min-h-11 items-center text-accent underline-offset-4 hover:underline"
      >
        {tx.common.writeSamples}
      </Link>
    </div>
  );

  const layoutPanel = layoutOpen && (
    <LayoutPanel
      layout={layout}
      onChange={onLayout}
      paper={paper}
      side={wide}
      ignored={ignoredFields}
      adjusted={adjustedFields}
      inheritedCtx={{
        xHeightMm: library.metrics.xHeightMm,
        ...(renderParams && { renderParams }),
      }}
      onClose={() => setLayoutOpen(false)}
    />
  );

  const preview = (
    <div data-testid="editor-preview" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PreviewPane
        ink={ink}
        paper={paper}
        penColor={pen.color}
        penWidthMm={PEN_WIDTH_MM[pen.width]}
        loading={rendering}
        renderMs={renderMs}
        renderError={renderError}
        banner={bannerBuilding || bannerDemo}
        toolbar={
          <Toolbar
            profileName={profile.data?.displayName ?? null}
            paper={paper}
            onPaper={onPaper}
            format={format}
            onFormat={onFormat}
            pen={pen}
            onPen={onPen}
            onReroll={onReroll}
            onExport={() => setExportOpen(true)}
            layoutOpen={layoutOpen}
            layoutCustomized={!isLayoutEmpty(layout)}
            onToggleLayout={() => setLayoutOpen((o) => !o)}
          />
        }
      />
    </div>
  );

  const text = (
    <TextPane
      value={source}
      onChange={onSource}
      markdown={conversions}
      footer={
        <Warnings
          missing={building ? [] : missing}
          overflow={overflow}
          texWarnings={texWarnings}
          onFixChar={goRecord}
        />
      }
    />
  );

  return (
    <div data-testid="editor" className="flex h-dvh flex-col bg-bg text-text">
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2 pl-[max(0.75rem,env(safe-area-inset-left))]">
        <Button asChild variant="ghost" size="icon">
          <Link to="/" aria-label={tx.common.backToDocuments}>
            <ArrowLeft />
          </Link>
        </Button>
        <Input
          data-testid="editor-title"
          aria-label={tx.common.title}
          value={title}
          maxLength={120}
          placeholder={tx.common.title}
          onChange={(e) => onTitle(e.target.value)}
          className="max-w-md flex-1"
        />
        <div className="ml-auto">
          <SaveStatus status={status} offline={offline} onRetry={() => void autosave.retry()} />
        </div>
      </header>

      {wide ? (
        <div ref={rowRef} className="flex min-h-0 flex-1">
          {/* Das Panel liegt über der Textspalte, damit die Vorschau ihre Größe behält. */}
          <div
            className="relative flex min-h-0 min-w-0 flex-col"
            style={{ width: `${split * 100}%` }}
          >
            <div
              className={cn("flex min-h-0 flex-1 flex-col", layoutOpen && "invisible")}
              aria-hidden={layoutOpen || undefined}
            >
              {text}
            </div>
            {layoutPanel}
          </div>
          <div
            data-testid="editor-divider"
            role="separator"
            aria-orientation="vertical"
            aria-label={tx.editor.resize}
            aria-valuenow={Math.round(split * 100)}
            aria-valuemin={25}
            aria-valuemax={70}
            tabIndex={0}
            onPointerDown={onDividerDown}
            onPointerMove={onDividerMove}
            onPointerUp={onDividerUp}
            onKeyDown={onDividerKey}
            className="w-3 shrink-0 cursor-col-resize touch-none border-x border-border bg-surface-2 outline-none hover:bg-border focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">{preview}</div>
        </div>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as "text" | "preview")}
          className="min-h-0 flex-1 gap-0"
        >
          <TabsList className="m-2 self-center">
            <TabsTrigger value="text" data-testid="editor-tab-text">
              {tx.editor.text}
            </TabsTrigger>
            <TabsTrigger value="preview" data-testid="editor-tab-preview">
              {tx.common.preview}
            </TabsTrigger>
          </TabsList>
          <div className={cn("min-h-0 flex-1 flex-col", tab === "text" ? "flex" : "hidden")}>
            {text}
          </div>
          <div className={cn("min-h-0 flex-1 flex-col", tab === "preview" ? "flex" : "hidden")}>
            {preview}
          </div>
        </Tabs>
      )}

      {!wide && layoutPanel}
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        docId={doc.id}
        title={title}
        flush={() => autosave.flush()}
      />
      <ConflictDialog
        open={status === "conflict"}
        busy={conflictBusy}
        onReload={onConflictReload}
        onOverwrite={onOverwrite}
      />
    </div>
  );
}
