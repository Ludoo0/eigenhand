/** InkML-Export (W3C InkML) für den Datenexport; selbst geschriebenes XML. Einheiten: mm, ms, Grad. */
import type { Stroke } from "@gng/ink-core";

export interface InkmlCell {
  label: string;
  cellKey: string;
  strokes: Stroke[];
}

export interface InkmlInput {
  title?: string;
  cells: InkmlCell[];
  device?: { userAgent?: string; pressureAvailable?: boolean; [key: string]: unknown };
}

export function xmlEscape(s: string): string {
  return (
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
      // in XML 1.0 unzulässige Steuerzeichen entfernen
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
  );
}

function num(n: number): string {
  if (!Number.isFinite(n)) return "*";
  const s = n.toFixed(3);
  const t = s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
  return t === "-0" ? "0" : t;
}

export function strokesToInkml(input: InkmlInput): string {
  const all = input.cells.flatMap((c) => c.strokes.flatMap((s) => s.points));
  const hasP = all.some((p) => p.p !== undefined);
  const hasTilt = all.some((p) => p.tiltX !== undefined || p.tiltY !== undefined);

  const ch = (name: string, type: string, units: string) =>
    `<channel name="${name}" type="${type}" units="${units}"/>`;
  const channels = [ch("X", "decimal", "mm"), ch("Y", "decimal", "mm"), ch("T", "decimal", "ms")];
  if (hasP) channels.push(`<channel name="F" type="decimal" units="dev"/>`);
  if (hasTilt) {
    channels.push(ch("OTx", "decimal", "deg"), ch("OTy", "decimal", "deg"));
  }

  const out: string[] = [];
  out.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  out.push(`<ink xmlns="http://www.w3.org/2003/InkML">`);
  if (input.title) out.push(`<annotation type="title">${xmlEscape(input.title)}</annotation>`);
  out.push(`<definitions>`);
  out.push(`<context xml:id="ctx0">`);
  out.push(`<inkSource xml:id="src0">`);
  if (input.device?.userAgent) {
    out.push(
      `<annotation type="userAgent">${xmlEscape(String(input.device.userAgent))}</annotation>`,
    );
  }
  out.push(`<traceFormat>`);
  out.push(...channels);
  out.push(`</traceFormat>`);
  out.push(`</inkSource>`);
  out.push(`</context>`);
  out.push(`</definitions>`);

  let traceNo = 0;
  input.cells.forEach((cell, ci) => {
    out.push(`<traceGroup xml:id="cell${ci}">`);
    out.push(`<annotation type="label">${xmlEscape(cell.label)}</annotation>`);
    out.push(`<annotation type="cellKey">${xmlEscape(cell.cellKey)}</annotation>`);
    for (const s of cell.strokes) {
      const pts = s.points.map((p) => {
        const v = [num(p.x), num(p.y), num(p.t)];
        if (hasP) v.push(p.p === undefined ? "*" : num(p.p));
        if (hasTilt) {
          v.push(p.tiltX === undefined ? "*" : num(p.tiltX));
          v.push(p.tiltY === undefined ? "*" : num(p.tiltY));
        }
        return v.join(" ");
      });
      out.push(`<trace xml:id="t${traceNo++}" contextRef="#ctx0">${pts.join(", ")}</trace>`);
    }
    out.push(`</traceGroup>`);
  });
  out.push(`</ink>`);
  return `${out.join("\n")}\n`;
}
