/**
 * Felder des Panels „Schrift & Layout“ (reine Logik, DOM-frei): welche Felder zu welchem Papiertyp gehören,
 * wie ein Wert gesetzt/zurückgesetzt wird und wie der PATCH-Body entsteht. Grenzen kommen aus
 * `LAYOUT_LIMITS` im Vertrag (`@gng/api-contract`).
 */
import {
  type DocumentLayout,
  emptyDocumentLayout,
  isLayoutEmpty,
  LAYOUT_LIMITS,
} from "@gng/api-contract";
import { type LayoutFieldPath, layoutFieldApplies } from "@gng/handwriting-engine";
import type { PaperSpec } from "@gng/ink-core";

export type LayoutGroup = keyof DocumentLayout;
export type FieldKey = string;

interface BaseDef {
  group: LayoutGroup;
  key: string;
  label: string;
}
export interface NumberFieldDef extends BaseDef {
  kind: "number";
  unit: string;
  min: number;
  max: number;
  step: number;
}
export interface ChoiceFieldDef extends BaseDef {
  kind: "choice";
  options: { value: 1 | 2; label: string }[];
}
export interface BoolFieldDef extends BaseDef {
  kind: "bool";
}
export type FieldDef = NumberFieldDef | ChoiceFieldDef | BoolFieldDef;

const L = LAYOUT_LIMITS;
const num = (
  group: LayoutGroup,
  key: string,
  label: string,
  unit: string,
  r: { min: number; max: number; step: number },
): NumberFieldDef => ({ kind: "number", group, key, label, unit, ...r });

export const GROUP_LABELS: Record<LayoutGroup, string> = {
  text: "Schrift & Zeilen",
  spacing: "Abstände",
  margins: "Ränder",
  style: "Stil",
};
export const GROUP_ORDER: LayoutGroup[] = ["text", "spacing", "margins", "style"];

/** Alle Felder; die Gruppe „Schrift & Zeilen“ wird je Papiertyp gefiltert (`fieldsFor`). */
export const FIELDS: FieldDef[] = [
  num("text", "xHeightMm", "Schriftgröße (x-Höhe)", "mm", L.xHeightMm),
  num("text", "lineSpacing", "Zeilenabstand", "×", L.lineSpacing),
  {
    kind: "choice",
    group: "text",
    key: "karoCells",
    label: "Schrift über",
    options: [
      { value: 1, label: "1 Kästchen" },
      { value: 2, label: "2 Kästchen" },
    ],
  },
  {
    kind: "choice",
    group: "text",
    key: "lineStep",
    label: "Beschriebene Zeilen",
    options: [
      { value: 1, label: "Jede Zeile" },
      { value: 2, label: "Jede zweite Zeile" },
    ],
  },
  num("spacing", "wordScale", "Wortabstand", "×", L.wordScale),
  num("spacing", "letterMm", "Buchstabenabstand", "mm", L.letterMm),
  num("spacing", "paragraphMm", "Absatzabstand", "mm", L.paragraphMm),
  num("margins", "topMm", "Rand oben", "mm", L.marginMm),
  num("margins", "bottomMm", "Rand unten", "mm", L.marginMm),
  num("margins", "leftMm", "Rand links", "mm", L.marginMm),
  num("margins", "rightMm", "Rand rechts", "mm", L.marginMm),
  num("margins", "firstLineIndentMm", "Erstzeilen-Einzug", "mm", L.firstLineIndentMm),
  num("style", "neatness", "Ordentlichkeit", "", L.neatness),
  num("style", "slantDeg", "Neigung", "°", L.slantDeg),
  { kind: "bool", group: "style", key: "connected", label: "Verbundene Schrift" },
];

export const fieldId = (f: Pick<FieldDef, "group" | "key">): string => `${f.group}.${f.key}`;

/** Hinweis unter der Gruppe „Schrift & Zeilen“ (nur Lineatur: die Größe ergibt sich aus der Lineatur). */
export function textHint(paper: PaperSpec): string | null {
  return paper.kind === "ruled" ? "Größe gibt die Lineatur vor." : null;
}

/**
 * Felder einer Gruppe für ein Papier. `inapplicable` (optional, `gruppe.schlüssel`) ist die Liste nicht
 * anwendbarer Felder der Engine; solche Felder bleiben sichtbar, werden aber als `disabled` markiert.
 */
export function fieldsFor(
  group: LayoutGroup,
  paper: PaperSpec,
  inapplicable: ReadonlySet<string> = new Set(),
): { def: FieldDef; disabled: boolean }[] {
  return FIELDS.filter(
    (f) =>
      f.group === group &&
      (group !== "text" || layoutFieldApplies(paper.kind, fieldId(f) as LayoutFieldPath)),
  ).map((def) => ({ def, disabled: inapplicable.has(fieldId(def)) }));
}

export type FieldValue = number | boolean | undefined;

export function getField(layout: DocumentLayout, group: LayoutGroup, key: string): FieldValue {
  return (layout[group] as Record<string, FieldValue>)[key];
}

/** Neues Layout mit gesetztem Feld; `undefined` entfernt das Feld (= erbt Profil/Standard). */
export function setField(
  layout: DocumentLayout,
  group: LayoutGroup,
  key: string,
  value: FieldValue,
): DocumentLayout {
  const g: Record<string, FieldValue> = { ...(layout[group] as Record<string, FieldValue>) };
  if (value === undefined) delete g[key];
  else g[key] = value;
  return { ...layout, [group]: g } as DocumentLayout;
}

/** Alles zurücksetzen („Auf Profil-Standard“). */
export const resetAll = (): DocumentLayout => emptyDocumentLayout();

/** Wert in die Grenzen des Feldes klemmen und auf die Schrittweite runden. */
export function clampNumber(def: NumberFieldDef, v: number): number {
  const c = Math.min(def.max, Math.max(def.min, v));
  const decimals = (String(def.step).split(".")[1] ?? "").length;
  return Number((Math.round(c / def.step) * def.step).toFixed(decimals));
}

/** Eingabetext (deutsch mit Komma oder englisch) in eine Zahl; leer/ungültig = `undefined`. */
export function parseNumberInput(text: string): number | undefined {
  const t = text.trim().replace(",", ".");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** Zahl für die Anzeige (deutsches Komma, Dezimalstellen der Schrittweite). */
export function formatNumber(def: Pick<NumberFieldDef, "step">, v: number): string {
  const decimals = (String(def.step).split(".")[1] ?? "").length;
  return v.toLocaleString("de-DE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** PATCH-Body-Wert: leeres Layout = `null` (zurücksetzen), sonst das ganze Layout (ersetzt als Ganzes). */
export function layoutPatch(layout: DocumentLayout): DocumentLayout | null {
  return isLayoutEmpty(layout) ? null : layout;
}

export interface Inherited {
  value: number | undefined;
  source: "Profil" | "Standard";
}

/** Geerbter Wert je Feld für Platzhalter („Profil: 4,0 mm“). */
export function inheritedValue(
  def: FieldDef,
  ctx: {
    xHeightMm?: number;
    renderParams?: { neatness: number; slantDeg: number; sizeScale: number; spacingScale: number };
  },
): Inherited {
  const rp = ctx.renderParams;
  const std = (v: number): Inherited => ({ value: v, source: "Standard" });
  switch (def.key) {
    case "xHeightMm":
      return ctx.xHeightMm !== undefined
        ? { value: ctx.xHeightMm * (rp?.sizeScale ?? 1), source: "Profil" }
        : std(L.xHeightMm.default);
    case "wordScale":
      return std(L.wordScale.default);
    case "neatness":
      return rp ? { value: rp.neatness, source: "Profil" } : std(L.neatness.default);
    case "slantDeg":
      return rp ? { value: rp.slantDeg, source: "Profil" } : std(L.slantDeg.default);
    case "lineSpacing":
      return std(L.lineSpacing.default);
    case "letterMm":
      return std(L.letterMm.default);
    case "paragraphMm":
      return std(L.paragraphMm.default);
    case "firstLineIndentMm":
      return std(L.firstLineIndentMm.default);
    case "karoCells":
      return std(L.karoCells.default);
    case "lineStep":
      return std(L.lineStep.default);
    default:
      return def.group === "margins"
        ? std(L.marginMm.default)
        : { value: undefined, source: "Profil" };
  }
}
