import type { DocumentLayout } from "@gng/api-contract";
import type { PaperSpec } from "@gng/ink-core";
import { RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { tx } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  type BoolFieldDef,
  type ChoiceFieldDef,
  clampNumber,
  type FieldDef,
  type FieldValue,
  fieldId,
  fieldsFor,
  formatNumber,
  GROUP_LABELS,
  GROUP_ORDER,
  getField,
  type Inherited,
  inheritedValue,
  type LayoutGroup,
  type NumberFieldDef,
  parseNumberInput,
  resetAll,
  setField,
  textHint,
} from "./layout-fields";

export interface LayoutPanelProps {
  layout: DocumentLayout;
  onChange: (next: DocumentLayout) => void;
  paper: PaperSpec;
  /** Geerbte Profilwerte für die Platzhalter */
  inheritedCtx: Parameters<typeof inheritedValue>[1];
  /** Nicht anwendbare Felder (`gruppe.schlüssel`), z. B. von der Engine */
  inapplicable?: ReadonlySet<string>;
  onClose: () => void;
  /** Gesetzte Felder, die auf diesem Papier nicht wirken (Engine) */
  ignored?: readonly string[];
  /** Felder, die die Engine anpassen musste (Ränder zu groß) */
  adjusted?: readonly string[];
  /** true: Seitenleiste (breit); false: Blatt am unteren Rand */
  side: boolean;
}

const tid = (f: FieldDef, part: string) => `layout-${part}-${f.group}-${f.key}`;

function Hint({ inherited, def }: { inherited: Inherited; def: NumberFieldDef }) {
  const v =
    inherited.value === undefined
      ? ""
      : `: ${formatNumber(def, inherited.value)}${def.unit ? ` ${def.unit}` : ""}`;
  return (
    <span className="text-small text-muted">
      {inherited.source === "Profil" ? tx.layout.sourceProfile : tx.layout.sourceDefault}
      {v}
    </span>
  );
}

function ResetButton({ def, onReset }: { def: FieldDef; onReset: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-testid={tid(def, "reset")}
      aria-label={tx.editor.resetField(def.label)}
      title={tx.editor.resetToDefault}
      onClick={onReset}
    >
      <RotateCcw aria-hidden="true" />
    </Button>
  );
}

function NumberRow({
  def,
  value,
  inherited,
  disabled,
  onChange,
}: {
  def: NumberFieldDef;
  value: number | undefined;
  inherited: Inherited;
  disabled: boolean;
  onChange: (v: number | undefined) => void;
}) {
  const shown = value ?? inherited.value;
  const [text, setText] = useState(value === undefined ? "" : formatNumber(def, value));
  useEffect(() => {
    setText(value === undefined ? "" : formatNumber(def, value));
  }, [value, def]);

  const onText = (t: string) => {
    setText(t);
    const n = parseNumberInput(t);
    if (n !== undefined && n >= def.min && n <= def.max) onChange(n);
  };
  const onBlur = () => {
    const n = parseNumberInput(text);
    if (n === undefined) {
      if (text.trim() === "") onChange(undefined);
      else setText(value === undefined ? "" : formatNumber(def, value));
      return;
    }
    const c = clampNumber(def, n);
    onChange(c);
    setText(formatNumber(def, c));
  };

  return (
    <div className={cn("flex flex-col gap-1", disabled && "opacity-50")}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={tid(def, "num")} className="text-body">
          {def.label}
        </label>
        {value !== undefined && !disabled && (
          <ResetButton def={def} onReset={() => onChange(undefined)} />
        )}
      </div>
      <div className="flex items-center gap-3">
        <input
          type="range"
          data-testid={tid(def, "slider")}
          aria-label={tx.editor.slider(def.label)}
          min={def.min}
          max={def.max}
          step={def.step}
          disabled={disabled}
          value={shown ?? def.min}
          onChange={(e) => onChange(clampNumber(def, Number(e.target.value)))}
          className="h-11 min-w-0 flex-1 touch-pan-y accent-[var(--color-accent)]"
        />
        <div className="flex items-center gap-1">
          <input
            id={tid(def, "num")}
            data-testid={tid(def, "input")}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={text}
            placeholder={shown === undefined ? "" : formatNumber(def, shown)}
            onChange={(e) => onText(e.target.value)}
            onBlur={onBlur}
            className="h-11 w-20 rounded-md border border-input bg-surface-2 px-2 text-right text-body outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <span className="w-6 text-small text-muted">{def.unit}</span>
        </div>
      </div>
      {value === undefined && !disabled && (
        <span data-testid={tid(def, "hint")}>
          <Hint inherited={inherited} def={def} />
        </span>
      )}
    </div>
  );
}

function Segmented<T extends string | number>({
  def,
  options,
  value,
  onPick,
  testId,
}: {
  def: FieldDef;
  options: { value: T; label: string }[];
  value: T | undefined;
  onPick: (v: T) => void;
  testId: (v: T) => string;
}) {
  return (
    <div role="group" aria-label={def.label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <Button
          key={String(o.value)}
          type="button"
          variant={value === o.value ? "default" : "outline"}
          aria-pressed={value === o.value}
          data-testid={testId(o.value)}
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </div>
  );
}

function ChoiceRow({
  def,
  value,
  disabled,
  onChange,
}: {
  def: ChoiceFieldDef;
  value: number | undefined;
  disabled: boolean;
  onChange: (v: FieldValue) => void;
}) {
  return (
    <div className={cn("flex flex-col gap-1", disabled && "pointer-events-none opacity-50")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-body">{def.label}</span>
        {value !== undefined && <ResetButton def={def} onReset={() => onChange(undefined)} />}
      </div>
      <Segmented
        def={def}
        options={def.options}
        value={value}
        onPick={(v) => onChange(v)}
        testId={(v) => `layout-${def.key}-${v}`}
      />
      {value === undefined && (
        <span data-testid={tid(def, "hint")} className="text-small text-muted">
          {tx.editor.defaultPrefix} {def.options[0]?.label}
        </span>
      )}
    </div>
  );
}

function BoolRow({
  def,
  value,
  disabled,
  onChange,
}: {
  def: BoolFieldDef;
  value: boolean | undefined;
  disabled: boolean;
  onChange: (v: FieldValue) => void;
}) {
  return (
    <div className={cn("flex flex-col gap-1", disabled && "pointer-events-none opacity-50")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-body">{def.label}</span>
        {value !== undefined && <ResetButton def={def} onReset={() => onChange(undefined)} />}
      </div>
      <Segmented
        def={def}
        options={[
          { value: "on", label: tx.editor.on },
          { value: "off", label: tx.editor.off },
        ]}
        value={value === undefined ? undefined : value ? "on" : "off"}
        onPick={(v) => onChange(v === "on")}
        testId={(v) => `layout-${def.key}-${v}`}
      />
      {value === undefined && (
        <span data-testid={tid(def, "hint")} className="text-small text-muted">
          {tx.editor.profileDefault}
        </span>
      )}
    </div>
  );
}

export function LayoutPanel({
  layout,
  onChange,
  paper,
  inheritedCtx,
  inapplicable,
  onClose,
  ignored = [],
  adjusted = [],
  side,
}: LayoutPanelProps) {
  const set = (group: LayoutGroup, key: string) => (v: FieldValue) =>
    onChange(setField(layout, group, key, v));
  const anySet = GROUP_ORDER.some((g) => Object.values(layout[g]).some((v) => v !== undefined));

  return (
    <aside
      data-testid="layout-panel"
      aria-label={tx.editor.layoutLabel}
      className={cn(
        "flex min-h-0 flex-col border-border bg-surface",
        side
          ? "absolute inset-y-0 left-0 z-20 w-full min-w-80 border-r shadow-md"
          : "fixed inset-x-0 bottom-0 z-30 max-h-[60dvh] rounded-t-xl border-t shadow-md",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2 className="text-body font-semibold">{tx.common.fontAndLayout}</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="layout-close"
          aria-label={tx.editor.closePanel}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button
          type="button"
          variant="outline"
          data-testid="layout-reset-all"
          disabled={!anySet}
          onClick={() => onChange(resetAll())}
        >
          <RotateCcw aria-hidden="true" />
          {tx.editor.resetAll}
        </Button>
        {ignored.length > 0 && (
          <p data-testid="layout-ignored-note" className="text-small text-muted">
            {ignored.length === 1 ? tx.editor.ignoredOne : tx.editor.ignoredMany(ignored.length)}
          </p>
        )}
        {adjusted.length > 0 && (
          <p data-testid="layout-adjusted-note" className="text-small text-warning">
            {tx.editor.marginsAdjusted}
          </p>
        )}
        {GROUP_ORDER.map((group) => {
          const fields = fieldsFor(group, paper, inapplicable);
          const hint = group === "text" ? textHint(paper) : null;
          return (
            <section
              key={group}
              data-testid={`layout-group-${group}`}
              aria-label={GROUP_LABELS[group]}
              className="flex flex-col gap-4"
            >
              <h3 className="text-small font-semibold tracking-wide text-muted uppercase">
                {GROUP_LABELS[group]}
              </h3>
              {hint && (
                <p data-testid="layout-text-hint" className="text-small text-muted">
                  {hint}
                </p>
              )}
              {fields.map(({ def, disabled }) => {
                const value = getField(layout, def.group, def.key);
                return (
                  <div key={fieldId(def)} data-testid={`layout-field-${fieldId(def)}`}>
                    {def.kind === "number" ? (
                      <NumberRow
                        def={def}
                        value={value as number | undefined}
                        inherited={inheritedValue(def, inheritedCtx)}
                        disabled={disabled}
                        onChange={set(def.group, def.key)}
                      />
                    ) : def.kind === "choice" ? (
                      <ChoiceRow
                        def={def}
                        value={value as number | undefined}
                        disabled={disabled}
                        onChange={set(def.group, def.key)}
                      />
                    ) : (
                      <BoolRow
                        def={def}
                        value={value as boolean | undefined}
                        disabled={disabled}
                        onChange={set(def.group, def.key)}
                      />
                    )}
                    {disabled && <p className="text-small text-muted">{tx.editor.notApplicable}</p>}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
