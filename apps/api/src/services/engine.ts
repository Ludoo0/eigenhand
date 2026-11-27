/**
 * Schlanke Fassade zur Handschrift-Engine (`@gng/handwriting-engine`): Vorlagen, Zellen, Normalisierung,
 * Bibliotheksbau. Der Rest der API spricht nur mit diesem Modul.
 */
import { parseCellKey } from "@gng/api-contract";
import {
  type BuildLibraryInput,
  buildLibrary,
  computeCoverage,
  computeProfileMetrics,
  ENGINE_VERSION,
  findTemplateField,
  type NormalizedSample,
  normalizeSample,
  type ProfileMetrics,
  type SampleGuide,
  type SampleInput,
  TEMPLATE_SETS,
  type TemplateField,
  type TemplateSet,
  toSampleGuide,
} from "@gng/handwriting-engine";

export {
  type BuildLibraryInput,
  buildLibrary,
  computeCoverage,
  computeProfileMetrics,
  ENGINE_VERSION,
  findTemplateField,
  type NormalizedSample,
  normalizeSample,
  type ProfileMetrics,
  parseCellKey,
  type SampleGuide,
  type SampleInput,
  type TemplateField,
  type TemplateSet,
  toSampleGuide,
};

/** Angebotene Vorlagen-Sets (Phase 1: basis, verbindungen, saetze; Phase 2: mathe, griechisch). */
export const listTemplates = (): TemplateSet[] => TEMPLATE_SETS.filter((s) => s.phase <= 2);

export const getTemplate = (key: string): TemplateSet | undefined =>
  listTemplates().find((t) => t.key === key);

/** Zelle = ein Probenfeld einer Variante: `${fieldKey}:${n}` (n ab 0). */
export const cellKeyOf = (fieldKey: string, n: number): string => `${fieldKey}:${n}`;

export interface TemplateCell {
  cellKey: string;
  field: TemplateField;
  label: string;
  guide: SampleGuide;
}

export function templateCells(set: TemplateSet): TemplateCell[] {
  return set.fields.flatMap((f) =>
    Array.from({ length: f.variants }, (_, n) => ({
      cellKey: cellKeyOf(f.key, n),
      field: f,
      label: f.text,
      guide: toSampleGuide(f),
    })),
  );
}

export const cellCount = (set: TemplateSet): number =>
  set.fields.reduce((sum, f) => sum + f.variants, 0);

export function findCell(set: TemplateSet, cellKey: string): TemplateCell | undefined {
  const p = parseCellKey(cellKey);
  if (!p) return undefined;
  const f = set.fields.find((x) => x.key === p.fieldKey);
  if (!f || p.variant >= f.variants) return undefined;
  return { cellKey, field: f, label: f.text, guide: toSampleGuide(f) };
}
