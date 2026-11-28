/**
 * Arbeitsblatt-Modus (REQ-UX-008, REQ-PAP-030–034, 041). Zwei Modi:
 * „Ausfüllen“ (Standard): Feld antippen, Text eintippen, mit Nächstes/Enter weiter, Live-Handschrift auf dem Blatt.
 * „Felder anpassen“: Felder zeichnen, verschieben, Größe ändern, löschen, Reihenfolge, neu erkennen.
 * Texte/Optionen/Titel speichert der Autosave, Felder gehen einzeln an die API.
 */
import {
  type Document,
  type Field,
  type FieldKind,
  type FieldOptionsMap,
  paths,
  type Worksheet,
} from "@gng/api-contract";
import type { InkDocument, Page, PaperSpec } from "@gng/ink-core";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CloudOff,
  Crop,
  Ellipsis,
  FilePlus2,
  Info,
  Plus,
  Redo2,
  Share2,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, errorMessage, isRevisionConflict } from "@/lib/api";
import { patchDocument, qk, useProfile } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { Autosave, type AutosaveStatus } from "../editor/autosave.ts";
import { ConflictDialog } from "../editor/ConflictDialog.tsx";
import { ensureMathSupport, getDemoLibrary } from "../editor/engine.ts";
import { InkPage } from "../editor/InkPage.tsx";
import { useGlyphLibrary } from "../editor/library.ts";
import { PEN_WIDTH_MM, penToEngine } from "../editor/options.ts";
import { recordTargetFor } from "../editor/record-target.ts";
import { Warnings } from "../editor/Warnings.tsx";
import { ExportDialog } from "../export/ExportDialog.tsx";
import {
  addPaperPage,
  imageWidthFor,
  patchField,
  reanalyzeWorksheet,
  waitForAnalysis,
  waitForJob,
  wk,
} from "./api.ts";
import { DistributeDialog } from "./DistributeDialog.tsx";
import { FieldCanvas } from "./FieldCanvas.tsx";
import { FieldList, SelectionBar } from "./FieldList.tsx";
import { FieldTextSheet } from "./FieldTextSheet.tsx";
import { guessKind, isSingleLineKind, KIND_LABEL } from "./field-kind.ts";
import {
  type FieldRenderOutput,
  renderFields,
  suggestEnlarged,
  suggestShrink,
} from "./field-render.ts";
import {
  dismissFillHint,
  filledCount,
  isFilled,
  isFillHintDismissed,
  neighborId,
  progressLabel,
} from "./fill-nav.ts";
import { orderedFields, reorderChanges } from "./history.ts";
import { RectifyEditor } from "./RectifyEditor.tsx";
import { useFieldEditor } from "./use-field-editor.ts";

function useMedia(query: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}

/** iPad: Die Bildschirmtastatur verkleinert nur den sichtbaren Bereich, nicht `dvh`. Dann folgt der Editor ihm. */
function useVisibleViewport(): { height: number; top: number } | null {
  const [vp, setVp] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () =>
      setVp(window.innerHeight - vv.height > 120 ? { height: vv.height, top: vv.offsetTop } : null);
    on();
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    return () => {
      vv.removeEventListener("resize", on);
      vv.removeEventListener("scroll", on);
    };
  }, []);
  return vp;
}

const EXTRA_PAPERS: { label: string; paper: PaperSpec }[] = [
  { label: "Liniert", paper: { kind: "ruled", lineatur: "L4", marginMm: 0 } },
  { label: "Kariert", paper: { kind: "squared", cellMm: 5, marginMm: 0 } },
];

const PAPER_NAME: Record<string, string> = {
  ruled: "liniert",
  squared: "kariert",
  dotted: "gepunktet",
  blank: "leer",
};

type Mode = "fill" | "edit";

export function WorksheetEditor({
  doc,
  worksheet,
  initialFields,
  onReload,
}: {
  doc: Document;
  worksheet: Worksheet;
  initialFields: Field[];
  onReload: () => Promise<void>;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const wide = useMedia("(min-width: 1024px)");
  const keyboardVp = useVisibleViewport();
  const profile = useProfile(doc.profileId);
  const libQ = useGlyphLibrary(doc.profileId);
  const library = useMemo(() => libQ.data ?? getDemoLibrary(1), [libQ.data]);
  const isDemo = !libQ.isPending && !libQ.data;

  const editor = useFieldEditor(worksheet.id, initialFields);
  const { fields } = editor;

  // Keine Felder (und Analyse fertig): gleich zum Zeichnen
  const startsEmpty =
    worksheet.analysisStatus === "done" && initialFields.every((f) => f.status === "rejected");

  const [pages, setPages] = useState(doc.pages);
  const [title, setTitle] = useState(doc.title);
  const [texts, setTexts] = useState<Record<string, string>>(doc.fieldTexts);
  const [options, setOptions] = useState<FieldOptionsMap>(doc.fieldOptions ?? {});
  const [status, setStatus] = useState<AutosaveStatus>("saved");
  const [mode, setMode] = useState<Mode>(startsEmpty ? "edit" : "fill");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [textId, setTextId] = useState<string | null>(null);
  const [revealNonce, setRevealNonce] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);
  const [drawMode, setDrawMode] = useState(startsEmpty);
  const [view, setView] = useState<"page" | "list">("page");
  const [exportOpen, setExportOpen] = useState(false);
  const [distOpen, setDistOpen] = useState(false);
  const [reanalyzeOpen, setReanalyzeOpen] = useState(false);
  const [rectifyOpen, setRectifyOpen] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(() => isFillHintDismissed());
  const [imageVersion, setImageVersion] = useState(0);
  const [reloading, setReloading] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);

  // --- Autosave (Texte/Optionen/Titel) ---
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
    const online = () => void autosave.retry();
    window.addEventListener("beforeunload", warn);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("online", online);
      void autosave.flush();
    };
  }, [autosave]);

  const setText = (id: string, v: string) => {
    const next = { ...texts };
    if (v === "") delete next[id];
    else next[id] = v;
    setTexts(next);
    autosave.update({ fieldTexts: next });
  };
  const setOptionsAll = (next: FieldOptionsMap) => {
    setOptions(next);
    autosave.update({ fieldOptions: next });
  };

  // --- Abgeleitete Felddaten ---
  const ordered = useMemo(() => orderedFields(fields), [fields]);
  const rejected = useMemo(() => fields.filter((f) => f.status === "rejected"), [fields]);
  const numbers = useMemo(() => new Map(ordered.map((f, i) => [f.id, i + 1] as const)), [ordered]);
  const filledIds = useMemo(
    () => new Set(ordered.filter((f) => isFilled(texts, f.id)).map((f) => f.id)),
    [ordered, texts],
  );
  const doneCount = filledCount(ordered, texts);
  const selected = ordered.find((f) => f.id === selectedId) ?? null;
  const textField = mode === "fill" ? (ordered.find((f) => f.id === textId) ?? null) : null;

  const docPage = pages[pageIdx];
  const wsPageIndex =
    docPage?.background.kind === "worksheet" ? docPage.background.pageIndex : null;
  const wsPage = wsPageIndex !== null ? worksheet.pages[wsPageIndex] : undefined;
  const pageFields = useMemo(
    () => (wsPageIndex === null ? [] : ordered.filter((f) => f.pageIndex === wsPageIndex)),
    [ordered, wsPageIndex],
  );

  // --- Vorschau der Handschrift ---
  const penEngine = useMemo(() => penToEngine(doc.pen), [doc.pen]);
  const pageSize = useMemo(
    () => ({
      widthMm: worksheet.pages[0]?.widthMm ?? 210,
      heightMm: worksheet.pages[0]?.heightMm ?? 297,
    }),
    [worksheet.pages],
  );
  const renderParams = profile.data?.renderParams;
  const [out, setOut] = useState<FieldRenderOutput | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const renderInput = useMemo(
    () => ({
      fields: ordered,
      texts,
      options,
      library,
      pageSize,
      seed: doc.seed,
      pen: penEngine,
      layout: doc.layout,
      ...(renderParams && { renderParams }),
    }),
    [ordered, texts, options, library, pageSize, doc.seed, penEngine, doc.layout, renderParams],
  );
  useEffect(() => {
    if (libQ.isPending) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void ensureMathSupport(Object.values(texts).join("\n")).then(() => {
        if (cancelled) return;
        try {
          setOut(renderFields(renderInput));
          setRenderError(null);
        } catch (e) {
          setRenderError(e instanceof Error ? e.message : "Fehler");
        }
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [renderInput, texts, libQ.isPending]);

  const overflowIds = useMemo(() => new Set(Object.keys(out?.overflows ?? {})), [out]);
  const inkPage: Page | undefined =
    wsPageIndex !== null ? (out?.ink as InkDocument | undefined)?.pages[wsPageIndex] : undefined;

  const shrinkTo = useMemo(() => {
    if (!textField || !overflowIds.has(textField.id)) return null;
    try {
      return suggestShrink(renderInput, textField);
    } catch {
      return null;
    }
  }, [textField, overflowIds, options, library, renderInput]);

  // --- Feld-Aktionen ---
  /** Wer ein erkanntes Feld ändert, behält es auch beim erneuten Erkennen (Server ersetzt nur „Vorschläge“). */
  const keepStatus = (f: Field) =>
    f.status === "suggested"
      ? { before: { status: f.status }, after: { status: "confirmed" as const } }
      : null;
  const commitStatus = (label: string, id: string, to: Field["status"]) => {
    const f = fields.find((x) => x.id === id);
    if (!f || f.status === to) return;
    editor.commit(label, [{ id, before: { status: f.status }, after: { status: to } }]);
  };
  const onRectChange = (id: string, before: Field["rect"], after: Field["rect"]) => {
    const f = fields.find((x) => x.id === id);
    const keep = f ? keepStatus(f) : null;
    editor.commit("Feld ändern", [
      {
        id,
        before: { rect: before, ...keep?.before },
        after: { rect: after, ...keep?.after },
      },
    ]);
  };
  const onKind = (id: string, kind: FieldKind) => {
    const f = fields.find((x) => x.id === id);
    if (!f || f.kind === kind) return;
    const keep = keepStatus(f);
    editor.commit("Art ändern", [
      {
        id,
        before: { kind: f.kind, ...keep?.before },
        after: { kind, ...keep?.after },
      },
    ]);
  };
  const onDelete = (id: string) => {
    commitStatus("Feld löschen", id, "rejected");
    if (selectedId === id) setSelectedId(null);
    if (textId === id) setTextId(null);
  };
  const onMoveOrder = (id: string, delta: number) =>
    editor.commit("Reihenfolge ändern", reorderChanges(fields, id, delta));
  const onDraw = async (rect: Field["rect"]) => {
    if (wsPageIndex === null) return;
    try {
      const created = await editor.add({
        pageIndex: wsPageIndex,
        kind: guessKind(rect),
        rect,
        orderIndex: ordered.length,
      });
      setSelectedId(created.id);
      setDrawMode(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  // --- Modi und Navigation ---
  const showPageOf = (f: Field) => {
    const idx = pages.findIndex(
      (p) => p.background.kind === "worksheet" && p.background.pageIndex === f.pageIndex,
    );
    if (idx >= 0) setPageIdx(idx);
  };
  /** Ausfüllen: Feld wählen, Seite wechseln, Text öffnen, ins Bild scrollen. */
  const openField = (id: string) => {
    const f = ordered.find((x) => x.id === id);
    if (!f) return;
    showPageOf(f);
    setSelectedId(id);
    setTextId(id);
    setRevealNonce((n) => n + 1);
  };
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setTextId(null);
    setSelectedId(null);
    setDrawMode(false);
    setView("page");
  };
  const startDrawing = () => {
    setMode("edit");
    setTextId(null);
    setSelectedId(null);
    setDrawMode(true);
    setView("page");
  };
  const dismissHint = () => {
    dismissFillHint();
    setHintDismissed(true);
  };

  // Tastatur: Ctrl/Cmd+Z, Shift+Z / Y
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        editor.undo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        editor.redo();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  // --- Neu laden / Analyse ---
  const reloadFields = useCallback(
    async (opts: { goDrawIfEmpty?: boolean } = {}) => {
      setReloading(true);
      try {
        await qc.invalidateQueries({ queryKey: wk.one(worksheet.id) });
        const items = await api<{ items: Field[] }>(paths.worksheets.fields(worksheet.id));
        editor.reset(items.items);
        setSelectedId(null);
        setTextId(null);
        if (opts.goDrawIfEmpty !== false && items.items.every((f) => f.status === "rejected")) {
          setMode("edit");
          setDrawMode(true);
        }
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setReloading(false);
      }
    },
    [qc, worksheet.id],
  );

  const reanalyze = async () => {
    setReanalyzeOpen(false);
    setReloading(true);
    try {
      // Felder mit Text behalten, auch wenn sie noch unverändert sind (Server ersetzt nur „Vorschläge“)
      await Promise.all(
        fields
          .filter((f) => f.status === "suggested" && isFilled(texts, f.id))
          .map((f) => patchField(worksheet.id, f.id, { status: "confirmed" })),
      );
      const res = await reanalyzeWorksheet(worksheet.id);
      await waitForJob(res.job.id);
      await waitForAnalysis(worksheet.id);
      await reloadFields({ goDrawIfEmpty: false });
    } catch (err) {
      toast.error(errorMessage(err));
      setReloading(false);
    }
  };

  const prevAnalysis = useRef(worksheet.analysisStatus);
  useEffect(() => {
    const prev = prevAnalysis.current;
    prevAnalysis.current = worksheet.analysisStatus;
    if (prev !== "done" && worksheet.analysisStatus === "done") void reloadFields();
  }, [worksheet.analysisStatus, reloadFields]);

  // --- Zusatzseiten ---
  const addExtra = async (paper: PaperSpec) => {
    try {
      await autosave.flush();
      await addPaperPage(doc.id, paper);
      const fresh = await api<Document>(paths.documents.byId(doc.id));
      qc.setQueryData(qk.document(doc.id), fresh);
      autosave.setRevision(fresh.revision);
      setPages(fresh.pages);
      setPageIdx(fresh.pages.length - 1);
      toast.success("Zusatzseite hinzugefügt.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const goRecord = useCallback(
    async (chars: string[]) => {
      await autosave.flush();
      const target = recordTargetFor(chars);
      void navigate({
        to: "/profiles/$id/record",
        params: { id: doc.profileId },
        search: { chars: target.chars, set: target.set, back: `/documents/${doc.id}/worksheet` },
      });
    },
    [autosave, doc.id, doc.profileId, navigate],
  );

  const jumpToField = (fieldId: string) => {
    const f = fields.find((x) => x.id === fieldId);
    if (!f || f.status === "rejected") {
      toast.message("Dieses Feld gibt es nicht mehr.");
      return;
    }
    setMode("fill");
    setDrawMode(false);
    setView("page");
    setExportOpen(false);
    openField(f.id);
  };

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
  const saving = status === "dirty" || status === "saving" || editor.sync === "saving";
  const failed = status === "error" || editor.sync === "error";
  const analyzing =
    worksheet.analysisStatus === "pending" || worksheet.analysisStatus === "running";
  const editing = mode === "edit";
  const showList = editing && !wide && view === "list";
  const isPhoto = worksheet.pages.some((p) => p.isPhoto);

  const list = (
    <FieldList
      fields={ordered}
      rejected={rejected}
      texts={texts}
      selectedId={selectedId}
      overflowIds={overflowIds}
      onSelect={(id) => {
        setSelectedId(id);
        const f = fields.find((x) => x.id === id);
        if (f) showPageOf(f);
        setRevealNonce((n) => n + 1);
        if (!wide) setView("page");
      }}
      onMove={onMoveOrder}
      onRestore={(id) => commitStatus("Feld zurückholen", id, "confirmed")}
      onReload={() => setReanalyzeOpen(true)}
      reloading={reloading}
    />
  );

  const extraPaperName =
    docPage?.background.kind === "paper"
      ? (PAPER_NAME[docPage.background.paper.kind] ?? "leer")
      : "leer";

  return (
    <div
      data-testid="worksheet-editor"
      className="flex h-dvh flex-col bg-bg text-text"
      style={
        keyboardVp
          ? { height: keyboardVp.height, transform: `translateY(${keyboardVp.top}px)` }
          : undefined
      }
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-surface px-3 py-2 pl-[max(0.75rem,env(safe-area-inset-left))]">
        <Button asChild variant="ghost" size="icon">
          <Link to="/" aria-label="Zurück zu deinen Dokumenten">
            <ArrowLeft />
          </Link>
        </Button>
        <Input
          data-testid="ws-title"
          aria-label="Titel"
          value={title}
          maxLength={120}
          placeholder="Titel"
          onChange={(e) => {
            setTitle(e.target.value);
            autosave.update({ title: e.target.value });
          }}
          className="min-w-24 max-w-xs flex-1 basis-24"
        />
        <Button
          variant="ghost"
          size="icon"
          data-testid="ws-undo"
          aria-label="Rückgängig"
          disabled={!editor.canUndo}
          onClick={editor.undo}
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          data-testid="ws-redo"
          aria-label="Wiederholen"
          disabled={!editor.canRedo}
          onClick={editor.redo}
        >
          <Redo2 />
        </Button>
        <div
          role="group"
          aria-label="Bearbeitungsmodus"
          data-testid="ws-mode"
          className="flex rounded-lg border border-border bg-surface-2 p-0.5"
        >
          {(
            [
              ["fill", "Ausfüllen"],
              ["edit", "Felder anpassen"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              data-testid={`ws-mode-${m}`}
              aria-pressed={mode === m}
              onClick={() => switchMode(m)}
              className={cn(
                "min-h-11 rounded-md px-3 text-small outline-none focus-visible:ring-2 focus-visible:ring-ring",
                mode === m ? "bg-accent font-medium text-accent-fg shadow-sm" : "hover:bg-surface",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          data-testid="ws-save-status"
          aria-live="polite"
          className="ml-auto flex items-center gap-1.5 text-small text-muted"
        >
          {failed ? (
            <>
              <CloudOff className="size-4 text-danger" aria-hidden="true" />
              <span>{offline ? "Offline" : "Fehler"} – nicht gespeichert</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  editor.retry();
                  void autosave.retry();
                }}
              >
                Erneut versuchen
              </Button>
            </>
          ) : (
            <>
              {!saving && status !== "conflict" && (
                <Check className="size-4 text-success" aria-hidden="true" />
              )}
              <span className="max-[900px]:sr-only">
                {status === "conflict" ? "Konflikt" : saving ? "Speichert …" : "Gespeichert"}
              </span>
            </>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" data-testid="ws-more" aria-label="Mehr">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {isPhoto && (
              <DropdownMenuItem data-testid="ws-rectify-open" onSelect={() => setRectifyOpen(true)}>
                <Crop aria-hidden="true" />
                Foto entzerren
              </DropdownMenuItem>
            )}
            <DropdownMenuLabel>Zusatzseite anhängen</DropdownMenuLabel>
            {EXTRA_PAPERS.map((p) => (
              <DropdownMenuItem
                key={p.label}
                data-testid={`ws-extra-${p.paper.kind}`}
                onSelect={() => void addExtra(p.paper)}
              >
                <FilePlus2 aria-hidden="true" />
                {p.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button data-testid="ws-export" onClick={() => setExportOpen(true)}>
          <Share2 aria-hidden="true" />
          Exportieren
        </Button>
      </header>

      {analyzing && (
        <div
          role="status"
          data-testid="ws-analyzing"
          className="flex items-center gap-2 border-b border-border bg-accent/10 px-3 py-2 text-small"
        >
          Wir suchen die Schreibfelder auf deinem Blatt. Das dauert einen Moment, die Felder
          erscheinen gleich von selbst.
        </div>
      )}
      {worksheet.analysisStatus === "failed" && (
        <div
          role="alert"
          data-testid="ws-analysis-failed"
          className="flex flex-wrap items-center gap-2 border-b border-danger bg-danger/10 px-3 py-2 text-small"
        >
          <AlertTriangle className="size-4 shrink-0 text-danger" aria-hidden="true" />
          <span>
            {worksheet.analysisError ?? "Wir konnten die Felder auf dem Blatt nicht erkennen."} Du
            kannst die Felder auch selbst einzeichnen.
          </span>
          {!editing && (
            <Button
              size="sm"
              variant="outline"
              data-testid="ws-analysis-to-edit"
              onClick={startDrawing}
            >
              Felder anpassen
            </Button>
          )}
        </div>
      )}
      {isDemo && (
        <div
          data-testid="demo-library-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-warning/10 px-3 py-2 text-small"
        >
          <span>Demo-Handschrift – schreibe Proben im Recorder</span>
          <Link
            to="/profiles/$id/record"
            params={{ id: doc.profileId }}
            search={{ back: `/documents/${doc.id}/worksheet` }}
            className="inline-flex min-h-11 items-center text-accent underline-offset-4 hover:underline"
          >
            Proben schreiben
          </Link>
        </div>
      )}

      {rectifyOpen ? (
        <RectifyEditor
          worksheetId={worksheet.id}
          pageIndex={wsPageIndex ?? 0}
          pageCount={worksheet.pageCount}
          page={wsPage}
          imageVersion={imageVersion}
          skipLabel="Abbrechen"
          onApplied={() => {
            setRectifyOpen(false);
            setImageVersion((v) => v + 1);
            void qc.invalidateQueries({ queryKey: wk.one(worksheet.id) });
            prevAnalysis.current = "pending";
          }}
          onSkip={() => setRectifyOpen(false)}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {editing && !wide && (
              <div className="flex gap-1 border-b border-border bg-surface p-1" role="tablist">
                {(["page", "list"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={view === v}
                    data-testid={`ws-view-${v}`}
                    onClick={() => setView(v)}
                    className={cn(
                      "min-h-11 flex-1 rounded-md text-small",
                      view === v ? "bg-accent/15 font-medium" : "hover:bg-surface-2",
                    )}
                  >
                    {v === "page" ? "Seite" : `Felder (${ordered.length})`}
                  </button>
                ))}
              </div>
            )}
            {showList ? (
              <div className="flex min-h-0 flex-1 flex-col">{list}</div>
            ) : (
              <>
                {!editing && (
                  <>
                    {!hintDismissed && ordered.length > 0 && (
                      <div
                        data-testid="ws-first-hint"
                        className="flex items-center gap-2 border-b border-border bg-accent/10 px-3 py-1 text-small"
                      >
                        <Info className="size-4 shrink-0 text-accent" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          Tippe auf ein Feld und schreib los. Fehlt ein Feld? Dann geh zu{" "}
                          <button
                            type="button"
                            data-testid="ws-hint-to-edit"
                            className="min-h-11 text-accent underline underline-offset-4"
                            onClick={() => switchMode("edit")}
                          >
                            Felder anpassen
                          </button>
                          .
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          data-testid="ws-first-hint-close"
                          aria-label="Hinweis schließen"
                          onClick={dismissHint}
                        >
                          <X />
                        </Button>
                      </div>
                    )}
                    <div
                      data-testid="ws-fill-bar"
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-3 py-1"
                    >
                      <span
                        data-testid="ws-progress-count"
                        aria-live="polite"
                        className="text-small font-medium"
                      >
                        {progressLabel(doneCount, ordered.length)}
                      </span>
                      <div
                        role="progressbar"
                        aria-label="Fortschritt"
                        aria-valuemin={0}
                        aria-valuemax={ordered.length}
                        aria-valuenow={doneCount}
                        className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2"
                      >
                        <div
                          className="h-full bg-accent transition-all"
                          style={{
                            width: `${ordered.length ? Math.round((doneCount / ordered.length) * 100) : 0}%`,
                          }}
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        data-testid="ws-distribute"
                        disabled={ordered.length === 0}
                        onClick={() => setDistOpen(true)}
                      >
                        <Wand2 aria-hidden="true" />
                        Text für mehrere Felder einfügen
                      </Button>
                    </div>
                    {ordered.length === 0 && !analyzing && (
                      <div
                        data-testid="ws-no-fields"
                        className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-small"
                      >
                        Auf diesem Blatt gibt es noch keine Schreibfelder.
                        <Button size="sm" onClick={startDrawing}>
                          Felder anpassen
                        </Button>
                      </div>
                    )}
                  </>
                )}
                {editing && (
                  <div
                    data-testid="ws-edit-bar"
                    className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2"
                  >
                    <Button
                      size="sm"
                      variant={drawMode ? "default" : "outline"}
                      data-testid="ws-draw-toggle"
                      aria-pressed={drawMode}
                      onClick={() => {
                        setDrawMode((d) => !d);
                        setSelectedId(null);
                      }}
                    >
                      <Plus aria-hidden="true" />
                      {drawMode ? "Zeichnen beenden" : "Feld zeichnen"}
                    </Button>
                    <p
                      role="status"
                      data-testid={drawMode ? "ws-draw-hint" : "ws-edit-hint"}
                      className="min-w-0 flex-1 text-small text-muted"
                    >
                      {drawMode
                        ? "Zieh mit Finger oder Stift ein Rechteck dort auf, wo du schreiben willst."
                        : "Tippe ein Feld an, um es zu verschieben, die Größe zu ändern oder es zu löschen. Fehlt ein Feld? Dann zeichne es neu."}
                    </p>
                  </div>
                )}
                {editing && selected && !drawMode && (
                  <SelectionBar
                    field={selected}
                    number={numbers.get(selected.id) ?? 0}
                    onKind={(k) => onKind(selected.id, k)}
                    onDelete={() => onDelete(selected.id)}
                  />
                )}
                {wsPageIndex !== null && wsPage ? (
                  <FieldCanvas
                    key={`${wsPageIndex}`}
                    worksheetId={worksheet.id}
                    pageIndex={wsPageIndex}
                    widthMm={wsPage.widthMm}
                    heightMm={wsPage.heightMm}
                    snap={wsPage.snap}
                    imageVersion={imageVersion}
                    fields={pageFields}
                    numbers={numbers}
                    selectedId={selectedId}
                    editable={editing}
                    filledIds={filledIds}
                    revealNonce={revealNonce}
                    onSelect={(id) => {
                      if (id === null) {
                        if (editing) setSelectedId(null);
                        return;
                      }
                      if (editing) setSelectedId(id);
                      else openField(id);
                    }}
                    onRectChange={onRectChange}
                    drawMode={drawMode}
                    onDraw={(r) => void onDraw(r)}
                    overflowIds={overflowIds}
                    inkPage={inkPage}
                    penColor={doc.pen.color}
                    penWidthMm={PEN_WIDTH_MM[doc.pen.width]}
                  />
                ) : docPage ? (
                  <div
                    data-testid="ws-extra-preview"
                    className="min-h-0 flex-1 overflow-auto bg-surface-2 p-4"
                  >
                    <p className="mb-2 text-small text-muted">
                      Zusatzseite ({extraPaperName}). Sie bleibt in dieser App leer und wird beim
                      Exportieren mit angehängt. In GoodNotes kannst du darauf weiterschreiben.
                    </p>
                    <div className="mx-auto w-fit">
                      <InkPage
                        page={{
                          id: docPage.id,
                          widthMm: pageSize.widthMm,
                          heightMm: pageSize.heightMm,
                          background: docPage.background,
                          strokes: [],
                        }}
                        paper={
                          docPage.background.kind === "paper"
                            ? docPage.background.paper
                            : { kind: "blank" }
                        }
                        pxWidth={imageWidthFor(320)}
                        penColor={doc.pen.color}
                        penWidthMm={PEN_WIDTH_MM[doc.pen.width]}
                      />
                    </div>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2 border-t border-border bg-surface px-3 py-1">
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid="ws-page-prev"
                      disabled={pageIdx <= 0}
                      onClick={() => setPageIdx(pageIdx - 1)}
                    >
                      Vorherige Seite
                    </Button>
                    <span
                      data-testid="ws-page-label"
                      aria-live="polite"
                      className="text-small tabular-nums"
                    >
                      Seite {pageIdx + 1} von {pages.length}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid="ws-page-next"
                      disabled={pageIdx >= pages.length - 1}
                      onClick={() => setPageIdx(pageIdx + 1)}
                    >
                      Nächste Seite
                    </Button>
                  </div>
                  {renderError ? (
                    <span role="alert" className="text-small text-danger">
                      Die Vorschau konnte nicht erstellt werden.
                    </span>
                  ) : (
                    out &&
                    out.missing.length > 0 && (
                      <div className="min-w-0">
                        <Warnings missing={out.missing} overflow={false} onFixChar={goRecord} />
                      </div>
                    )
                  )}
                </div>
                {textField && (
                  <FieldTextSheet
                    fieldId={textField.id}
                    number={numbers.get(textField.id) ?? 0}
                    total={ordered.length}
                    kindLabel={KIND_LABEL[textField.kind]}
                    singleLine={isSingleLineKind(textField.kind)}
                    progress={progressLabel(doneCount, ordered.length)}
                    text={texts[textField.id] ?? ""}
                    onText={(v) => setText(textField.id, v)}
                    onPrev={
                      neighborId(ordered, textField.id, -1)
                        ? () => openField(neighborId(ordered, textField.id, -1) as string)
                        : null
                    }
                    onNext={
                      neighborId(ordered, textField.id, 1)
                        ? () => openField(neighborId(ordered, textField.id, 1) as string)
                        : null
                    }
                    overflowChars={out?.overflows[textField.id]?.overflowChars ?? 0}
                    overflowSpans={out?.overflows[textField.id]?.spans}
                    shrinkTo={shrinkTo}
                    xHeightMm={options[textField.id]?.xHeightMm}
                    onShrink={(xh) =>
                      setOptionsAll({ ...options, [textField.id]: { xHeightMm: xh } })
                    }
                    onResetXHeight={() => {
                      const next = { ...options };
                      delete next[textField.id];
                      setOptionsAll(next);
                    }}
                    onEnlarge={() => {
                      const page = worksheet.pages[textField.pageIndex];
                      if (!page) return;
                      const est = suggestEnlarged(
                        renderInput,
                        textField,
                        page.widthMm,
                        page.heightMm,
                      );
                      if (!est) return;
                      onRectChange(textField.id, textField.rect, est.rect);
                      if (!est.fits)
                        toast.message(
                          "Das Feld ist jetzt so groß, wie die Seite es erlaubt. Der Text passt trotzdem nicht ganz.",
                        );
                    }}
                    onClose={() => {
                      setTextId(null);
                      setSelectedId(null);
                    }}
                  />
                )}
              </>
            )}
          </div>
          {editing && wide && <div className="flex min-h-0">{list}</div>}
        </div>
      )}

      <DistributeDialog
        open={distOpen}
        onOpenChange={setDistOpen}
        orderedFieldIds={ordered.map((f) => f.id)}
        existing={texts}
        onApply={(t) => {
          const next = { ...texts, ...t };
          setTexts(next);
          autosave.update({ fieldTexts: next });
        }}
      />
      <Dialog open={reanalyzeOpen} onOpenChange={setReanalyzeOpen}>
        <DialogContent data-testid="ws-reload-dialog">
          <DialogHeader>
            <DialogTitle>Felder neu erkennen?</DialogTitle>
            <DialogDescription>
              Wir suchen die Schreibfelder auf dem Blatt noch einmal. Felder, die du selbst
              gezeichnet, verändert oder mit Text gefüllt hast, bleiben erhalten. Alle anderen
              Felder werden durch neue ersetzt.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              data-testid="ws-reload-cancel"
              onClick={() => setReanalyzeOpen(false)}
            >
              Abbrechen
            </Button>
            <Button data-testid="ws-reload-confirm" onClick={() => void reanalyze()}>
              Felder neu erkennen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        docId={doc.id}
        title={title}
        flush={() => autosave.flush()}
        onJumpToField={jumpToField}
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
