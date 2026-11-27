/**
 * Validierung einer erzeugten .goodnotes-Datei vor der Auslieferung (REQ-EXP: Writer → Reader → Prüfung).
 * Strukturfehler führen später zum PDF-Fallback (ADR-0006).
 */
import { readGoodnotes } from "./reader.ts";
import { SCHEMA_VERSION } from "./writer.ts";

export interface ValidationResult {
  ok: boolean;
  issues: string[];
  pages: number;
  strokes: number;
}

export function validateGoodnotes(
  file: Uint8Array,
  expect?: { pages?: number; strokesPerPage?: number[] },
): ValidationResult {
  const issues: string[] = [];
  let doc: ReturnType<typeof readGoodnotes>;
  try {
    doc = readGoodnotes(file);
  } catch (e) {
    return { ok: false, issues: [`unreadable: ${String(e)}`], pages: 0, strokes: 0 };
  }
  issues.push(...doc.warnings);
  if (doc.schemaVersion !== SCHEMA_VERSION) issues.push(`schema ${doc.schemaVersion}`);
  if (!doc.documentId) issues.push("no document event (30)");

  for (const att of doc.attachments.values()) {
    if (!att.data) issues.push(`attachment ${att.id}: file ${att.path} missing`);
    else if (String.fromCharCode(...att.data.subarray(0, 4)) !== "%PDF")
      issues.push(`attachment ${att.id}: not a PDF`);
    if (att.size === undefined) issues.push(`attachment ${att.id}: no event 6`);
    else if (att.data && att.size !== att.data.length)
      issues.push(`attachment ${att.id}: size ${att.size} != ${att.data.length}`);
    if (!att.pageRange || att.pageRange.count < 1)
      issues.push(`attachment ${att.id}: no pageRange`);
  }

  let strokes = 0;
  doc.pages.forEach((p, i) => {
    if (!p.layer) issues.push(`page ${i}: no paper layer`);
    else {
      if (!p.layer.attachmentId || !doc.attachments.has(p.layer.attachmentId))
        issues.push(`page ${i}: layer without known attachment`);
      if (!(p.layer.width > 0 && p.layer.height > 0)) issues.push(`page ${i}: no page size`);
    }
    for (const s of p.strokes) {
      if (s.pen !== 0)
        issues.push(`page ${i}: stroke ${s.id} pen ${s.pen} (only ballpoint allowed)`);
      if (!s.geometry) issues.push(`page ${i}: stroke ${s.id} geometry unreadable`);
      else if (s.geometry.commands.length !== s.geometry.quads.length + s.geometry.moves.length)
        issues.push(`page ${i}: stroke ${s.id} command count mismatch`);
    }
    strokes += p.strokes.length;
    const want = expect?.strokesPerPage?.[i];
    if (want !== undefined && want !== p.strokes.length)
      issues.push(`page ${i}: ${p.strokes.length} strokes, expected ${want}`);
  });
  if (expect?.pages !== undefined && expect.pages !== doc.pages.length)
    issues.push(`${doc.pages.length} pages, expected ${expect.pages}`);

  return { ok: issues.length === 0, issues, pages: doc.pages.length, strokes };
}
