import type { ArithRow, SourceSpan, Warning } from "./ast.ts";

/** Nicht-leere Inhaltszeile eines ```rechnen-Blocks (roh, ohne nachgestellte Leerzeichen). */
export interface ArithLine {
  text: string;
  /** Quellbereich der getrimmten Zeile */
  span: SourceSpan;
}

export interface ArithResult {
  rows: ArithRow[];
  auto: boolean;
  warnings: Warning[];
}

const RE_LINE = /^(?:─+|-{3,}|={3,})$/;
const RE_AUTO = /^(\d+(?:[.,]\d+)?(?:\s*[+\-−]\s*\d+(?:[.,]\d+)?)+)\s*=\s*(\d+(?:[.,]\d+)?)$/;

function trimEndNulls(cells: (string | null)[]): (string | null)[] {
  let n = cells.length;
  while (n > 0 && cells[n - 1] === null) n--;
  return cells.slice(0, n);
}

function rowOf(text: string, span: SourceSpan): ArithRow {
  const trimmed = text.trim();
  const lead = text.length - text.trimStart().length;
  if (RE_LINE.test(trimmed)) {
    return {
      kind: "line",
      from: lead,
      to: lead + trimmed.length - 1,
      ...(trimmed[0] === "=" ? { double: true } : {}),
      span,
    };
  }
  const small = trimmed.startsWith("ü");
  const cells: (string | null)[] = [];
  let carryDone = false;
  for (const ch of text) {
    if (ch === " ") cells.push(null);
    else if (small && !carryDone && ch === "ü") {
      carryDone = true;
      cells.push(null);
    } else cells.push(ch === "*" ? "·" : ch);
  }
  const row: ArithRow = { kind: "digits", cells: trimEndNulls(cells), span };
  if (small) {
    row.small = true;
  } else {
    const first = trimmed[0];
    if (first === "+" || first === ":" || first === "·" || first === "*") {
      row.op = first === "*" ? "·" : first;
    } else if (first === "-" || first === "−") {
      row.op = "-";
    }
  }
  return row;
}

/** Layout für `rechnen auto`: `345 + 128 = 473` untereinander, nichts wird berechnet. */
function autoRows(line: ArithLine): ArithRow[] | null {
  const m = RE_AUTO.exec(line.text.trim());
  if (!m) return null;
  const parts: { op: string | null; num: string }[] = [];
  const re = /([+\-−])?\s*(\d+(?:[.,]\d+)?)/g;
  for (let p = re.exec(m[1] as string); p !== null; p = re.exec(m[1] as string)) {
    parts.push({ op: p[1] ?? null, num: p[2] as string });
  }
  const result = m[2] as string;
  const width = 1 + Math.max(result.length, ...parts.map((p) => p.num.length));
  const span = line.span;
  const placed = (s: string, op: string | null): (string | null)[] => {
    const cells: (string | null)[] = new Array(width).fill(null);
    for (let k = 0; k < s.length; k++) cells[width - s.length + k] = s[k] as string;
    if (op !== null) cells[0] = op;
    return cells;
  };
  const rows: ArithRow[] = parts.map((p) => {
    const row: ArithRow = { kind: "digits", cells: placed(p.num, p.op), span };
    if (p.op !== null) row.op = p.op === "+" ? "+" : "-";
    return row;
  });
  rows.push({ kind: "line", from: 0, to: width - 1, span });
  rows.push({ kind: "digits", cells: placed(result, null), span });
  return rows;
}

export function buildArithmetic(
  lines: ArithLine[],
  wantAuto: boolean,
  block: SourceSpan,
): ArithResult {
  const warnings: Warning[] = [];
  const indent = Math.min(...lines.map((l) => l.text.length - l.text.trimStart().length));
  const dedented = lines.map((l) => ({ text: l.text.slice(indent), span: l.span }));

  if (wantAuto) {
    const rows = dedented.length === 1 ? autoRows(dedented[0] as ArithLine) : null;
    if (rows) return { rows, auto: true, warnings };
    warnings.push({
      code: "unknown",
      message:
        "„rechnen auto“ erwartet genau eine Zeile wie 345 + 128 = 473 (nur + und −, mit Ergebnis) – der Block wird als normaler Rechenblock gesetzt.",
      span: block,
    });
  }

  const rows = dedented.map((l) => rowOf(l.text, l.span));
  const bad = dedented.find((l) => /\p{L}{2,}/u.test(l.text));
  if (bad) {
    warnings.push({
      code: "unknown",
      message:
        "Im Rechenblock stehen Wörter oder unbekannte Zeichen; sie werden Zeichen für Zeichen ins Raster gesetzt.",
      span: bad.span,
    });
  }
  return { rows, auto: false, warnings };
}
