import type { PageFormat, PenSpec, PenWidth } from "@gng/api-contract";
import type { Lineatur, PaperSpec } from "@gng/ink-core";
import { Dices, Download, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { tx } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  buildPageFormat,
  type FormatSize,
  LINEATUREN,
  normalizeHex,
  type Orientation,
  PAPER_KINDS,
  type PaperKind,
  PEN_PRESETS,
  PEN_WIDTH_LABEL,
  PEN_WIDTH_NAME,
  paperOfKind,
} from "./options";

const selectClass =
  "h-11 rounded-md border border-border bg-surface px-2 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5 text-small text-muted">
      {label}
      {children}
    </label>
  );
}

interface Props {
  profileName: string | null;
  paper: PaperSpec;
  onPaper: (p: PaperSpec) => void;
  format: PageFormat;
  onFormat: (f: PageFormat) => void;
  pen: PenSpec;
  onPen: (p: PenSpec) => void;
  onReroll: () => void;
  onExport: () => void;
  /** Panel „Schrift & Layout“ */
  layoutOpen: boolean;
  layoutCustomized: boolean;
  onToggleLayout: () => void;
}

export function Toolbar({
  profileName,
  paper,
  onPaper,
  format,
  onFormat,
  pen,
  onPen,
  onReroll,
  onExport,
  layoutOpen,
  layoutCustomized,
  onToggleLayout,
}: Props) {
  const isPreset = PEN_PRESETS.some((p) => p.color.toLowerCase() === pen.color.toLowerCase());
  return (
    <div
      role="toolbar"
      aria-label={tx.editor.tools}
      className="flex flex-wrap items-end gap-x-3 gap-y-2"
    >
      {profileName && (
        <div className="flex flex-col gap-0.5 text-small text-muted">
          {tx.common.handwriting}
          <span
            data-testid="toolbar-profile"
            className="flex h-11 items-center text-body text-text"
          >
            {profileName}
          </span>
        </div>
      )}

      <Field label={tx.editor.paper}>
        <select
          data-testid="toolbar-paper"
          className={selectClass}
          value={paper.kind}
          onChange={(e) => onPaper(paperOfKind(e.target.value as PaperKind, paper))}
        >
          {PAPER_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
      </Field>

      {paper.kind === "ruled" && (
        <Field label={tx.editor.ruling}>
          <select
            data-testid="toolbar-lineatur"
            className={selectClass}
            value={paper.lineatur}
            onChange={(e) => onPaper({ ...paper, lineatur: e.target.value as Lineatur })}
          >
            {LINEATUREN.map((l) => (
              <option key={l.id} value={l.id} disabled={!l.supported}>
                {l.label}
                {l.supported ? "" : ` (${tx.editor.soon})`}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label={tx.editor.format}>
        <select
          data-testid="toolbar-format"
          className={selectClass}
          value={format.size}
          onChange={(e) =>
            onFormat(buildPageFormat(e.target.value as FormatSize, format.orientation))
          }
        >
          <option value="A4">A4</option>
          <option value="A5">A5</option>
        </select>
      </Field>
      <Field label={tx.editor.orientation}>
        <select
          data-testid="toolbar-orientation"
          className={selectClass}
          value={format.orientation}
          onChange={(e) => onFormat(buildPageFormat(format.size, e.target.value as Orientation))}
        >
          <option value="portrait">{tx.editor.portrait}</option>
          <option value="landscape">{tx.editor.landscape}</option>
        </select>
      </Field>

      <fieldset className="flex flex-col gap-0.5 text-small text-muted">
        <legend className="sr-only">{tx.editor.penColor}</legend>
        <span aria-hidden="true">{tx.editor.color}</span>
        <div data-testid="toolbar-pen-color" className="flex items-center">
          {PEN_PRESETS.map((p) => {
            const active = p.color.toLowerCase() === pen.color.toLowerCase();
            return (
              <button
                key={p.id}
                type="button"
                aria-label={p.label}
                aria-pressed={active}
                title={p.label}
                onClick={() => onPen({ ...pen, color: p.color })}
                className="flex size-11 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={cn(
                    "size-6 rounded-full border border-border",
                    active && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
                  )}
                  style={{ backgroundColor: p.color }}
                />
              </button>
            );
          })}
          <label
            title={tx.editor.customColor}
            className="relative flex size-11 cursor-pointer items-center justify-center rounded-md focus-within:ring-2 focus-within:ring-ring"
          >
            <span className="sr-only">{tx.editor.customColor}</span>
            <span
              className={cn(
                "size-6 rounded-full border border-dashed border-muted",
                !isPreset && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
              )}
              style={{ backgroundColor: isPreset ? "transparent" : pen.color }}
            />
            <input
              type="color"
              value={normalizeHex(pen.color, "#1e3a8a").toLowerCase()}
              onChange={(e) => onPen({ ...pen, color: normalizeHex(e.target.value, pen.color) })}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-0.5 text-small text-muted">
        <legend className="sr-only">{tx.editor.penWidth}</legend>
        <span aria-hidden="true">{tx.editor.width}</span>
        <div data-testid="toolbar-pen-width" className="flex items-center gap-1">
          {(["fine", "medium", "bold"] as PenWidth[]).map((w) => (
            <Button
              key={w}
              type="button"
              size="icon"
              variant={pen.width === w ? "default" : "outline"}
              aria-pressed={pen.width === w}
              aria-label={tx.editor.widthLabel(PEN_WIDTH_NAME[w])}
              onClick={() => onPen({ ...pen, width: w })}
            >
              {PEN_WIDTH_LABEL[w]}
            </Button>
          ))}
        </div>
      </fieldset>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={layoutOpen ? "default" : "outline"}
          data-testid="toolbar-layout"
          aria-pressed={layoutOpen}
          onClick={onToggleLayout}
        >
          <SlidersHorizontal aria-hidden="true" />
          {tx.common.fontAndLayout}
          {layoutCustomized && (
            <span
              data-testid="layout-customized"
              className="size-2 rounded-full bg-accent"
              title={tx.editor.customized}
            />
          )}
        </Button>
        <Button type="button" variant="outline" data-testid="toolbar-reroll" onClick={onReroll}>
          <Dices aria-hidden="true" />
          {tx.editor.reroll}
        </Button>
        <span data-testid="export-open" className="inline-flex">
          <Button type="button" data-testid="toolbar-export" onClick={onExport}>
            <Download aria-hidden="true" />
            {tx.editor.export}
          </Button>
        </span>
      </div>
    </div>
  );
}
