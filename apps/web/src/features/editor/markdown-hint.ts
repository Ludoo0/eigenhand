/**
 * Hinweis „Markdown wurde umgewandelt“: Der Parser (`@gng/markup`) meldet, welche Markdown-Formatierungen
 * er zu Text umgewandelt hat (Position im Originaltext). Hier die Anzeige-Logik (DOM-frei).
 * Die Anbindung an den Parser steckt in `extractConversions`, damit eine Änderung der Parser-Form
 * an einer Stelle landet.
 */
import { tx } from "@/i18n";

export interface MarkdownConversion {
  /** z. B. bold, italic, link, table, code, strike, quote, image, html */
  kind: string;
  start: number;
  end: number;
}

const KIND_LABEL: Record<string, string> = {
  bold: tx.editor.mdBold,
  italic: tx.editor.mdItalic,
  strike: tx.editor.mdStrike,
  link: tx.editor.mdLink,
  image: tx.editor.mdImage,
  table: tx.editor.mdTable,
  code: tx.editor.mdCode,
  code_block: tx.editor.mdCode,
  quote: tx.editor.mdQuote,
  html: "HTML",
  rule: tx.editor.mdRule,
};

export const kindLabel = (kind: string): string => KIND_LABEL[kind] ?? kind;

/** „3 Markdown-Formatierungen wurden umgewandelt: fett, Link, Tabelle“ (leer = kein Hinweis). */
export function conversionSummary(list: readonly MarkdownConversion[]): string | null {
  if (list.length === 0) return null;
  const labels = [...new Set(list.map((c) => kindLabel(c.kind)))];
  const n = list.length;
  return n === 1 ? tx.editor.mdOne(labels.join(", ")) : tx.editor.mdMany(n, labels.join(", "));
}

/**
 * Liest die Umwandlungen aus dem Parse-Ergebnis (`ast.conversions`, je `kind` + `span`). Tolerant auch für
 * `markdownConversions` und Warnungen mit Code `markdown_*`.
 * Unbekannte Form oder fehlende Liste ergibt eine leere Liste.
 */
export function extractConversions(ast: unknown): MarkdownConversion[] {
  const a = ast as {
    conversions?: unknown[];
    markdownConversions?: unknown[];
    warnings?: { code?: string; span?: { start: number; end: number } }[];
  };
  const out: MarkdownConversion[] = [];
  const push = (kind: unknown, start: unknown, end: unknown) => {
    if (
      typeof kind === "string" &&
      typeof start === "number" &&
      typeof end === "number" &&
      end > start
    ) {
      out.push({ kind, start, end });
    }
  };
  for (const c of a.conversions ?? a.markdownConversions ?? []) {
    const x = c as {
      kind?: unknown;
      start?: unknown;
      end?: unknown;
      span?: { start: number; end: number };
    };
    push(x.kind, x.span?.start ?? x.start, x.span?.end ?? x.end);
  }
  if (out.length === 0) {
    for (const w of a.warnings ?? []) {
      if (w.code?.startsWith("markdown_") && w.span) {
        push(w.code.slice("markdown_".length), w.span.start, w.span.end);
      }
    }
  }
  return out.sort((p, q) => p.start - q.start);
}
