/**
 * „Text auf Felder verteilen“ (Spec 05 REQ-PAP-032, Syntax Spec 03 §7). Rein, ohne Netzwerk, läuft
 * live im Client. Kompatibel zu `distributeFieldTexts` aus `@gng/api-contract` (gleiche Ergebnis-
 * felder), erkennt zusätzlich `3. Text` und schützt Uhrzeiten/Dezimalzahlen.
 */

/** Ergebnis von `distributeFieldTexts`. */
export interface DistributeResult {
  /** Feld-ID → Text (nur Felder mit Zuordnung; leere Antwort `3:` ergibt "") */
  texts: Record<string, string>;
  /** Nummern im Text ohne passendes Feld (1-basiert, aufsteigend, ohne Doppelte) */
  unmatchedNumbers: number[];
  /** Text vor der ersten Nummer (wird verworfen, hier zur Anzeige) */
  ignoredPrefix: string;
  /** Nummern, die mehrfach vorkommen (Texte werden mit Zeilenumbruch angehängt), aufsteigend */
  duplicateNumbers: number[];
  /** Felder (in Lesereihenfolge), die keinen Text bekommen haben */
  unassignedFieldIds: string[];
  /** Erkannte Schreibweise der Nummern (`null` = keine Nummer gefunden) */
  style: "colon" | "dot" | null;
}

/**
 * Nummern-Zeile: `1: Text`, `1) Text` (gleichwertig, „colon“) oder `1. Text` („dot“).
 * - Direkt nach `:`/`)` darf keine Ziffer folgen (`12:30 Uhr`, `1:2` sind Inhalt; `1: 2 Äpfel` zählt).
 * - Nach `.` muss Leerraum oder das Zeilenende folgen (`1.5 kg` ist Inhalt).
 */
const NUMBER_LINE = /^\s*(\d{1,3})\s*(?:([:)])(?!\d)|(\.)(?=\s|$))[ \t]?(.*)$/;

/**
 * Verteilt `text` auf `orderedFieldIds` (Lesereihenfolge ohne abgelehnte Felder; Nummer n ↦ Feld n,
 * 1-basiert). Zeilen ohne Nummer gehören zur vorherigen Nummer (Zeilenumbrüche bleiben, Rand-
 * Leerzeilen fallen weg).
 *
 * Mehrdeutigkeit mit nummerierten Listen im Antworttext: Die **erste** Nummern-Zeile legt die
 * Schreibweise fest. Bei `1:`/`1)` sind `1.`-Zeilen Inhalt (Listen in Antworten bleiben erhalten),
 * Nummern dürfen in beliebiger Reihenfolge kommen. Bei `1.` zählt eine Zeile nur als neue Nummer,
 * wenn sie größer als die vorige ist – eine Liste `1. … 2. …` innerhalb von Antwort 3 bleibt Inhalt.
 */
export function distributeFieldTexts(
  text: string,
  orderedFieldIds: readonly string[],
): DistributeResult {
  const parts = new Map<number, string[]>();
  const order: number[] = [];
  const dup = new Set<number>();
  const prefix: string[] = [];
  let style: DistributeResult["style"] = null;
  let current: { n: number; lines: string[] } | null = null;

  const flush = (): void => {
    if (!current) return;
    const value = current.lines
      .join("\n")
      .replace(/^\s*\n/, "")
      .trimEnd();
    const prev = parts.get(current.n);
    if (prev) {
      dup.add(current.n);
      prev.push(value);
    } else {
      parts.set(current.n, [value]);
      order.push(current.n);
    }
    current = null;
  };

  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = NUMBER_LINE.exec(line);
    let n: number | null = null;
    if (m) {
      const lineStyle = m[3] ? "dot" : "colon";
      const num = Number(m[1]);
      if (style === null) style = lineStyle;
      if (lineStyle === style && (style === "colon" || current === null || num > current.n))
        n = num;
    }
    if (n !== null) {
      flush();
      current = { n, lines: [(m?.[4] ?? "").trimStart()] };
    } else if (current) current.lines.push(line);
    else prefix.push(line);
  }
  flush();

  const texts: Record<string, string> = {};
  const unmatched: number[] = [];
  for (const n of order) {
    const id = n >= 1 ? orderedFieldIds[n - 1] : undefined;
    const value = (parts.get(n) ?? [])
      .filter((v, i) => i === 0 || v !== "")
      .join("\n")
      .trim();
    if (id === undefined) unmatched.push(n);
    else texts[id] = value;
  }
  return {
    texts,
    unmatchedNumbers: [...new Set(unmatched)].sort((a, b) => a - b),
    ignoredPrefix: prefix.join("\n").trim(),
    duplicateNumbers: [...dup].sort((a, b) => a - b),
    unassignedFieldIds: orderedFieldIds.filter((id) => !Object.hasOwn(texts, id)),
    style,
  };
}
