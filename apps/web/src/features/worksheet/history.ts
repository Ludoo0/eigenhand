/** Undo/Redo für Feldänderungen (REQ-PAP-030: mindestens 50 Schritte) und Feld-Reihenfolge. */
import type { Field } from "@gng/api-contract";

export type FieldPatch = Partial<
  Pick<Field, "kind" | "rect" | "linePitchMm" | "orderIndex" | "status">
>;

export interface Change {
  id: string;
  before: FieldPatch;
  after: FieldPatch;
}

export interface Command {
  label: string;
  changes: Change[];
}

export const HISTORY_LIMIT = 100;

export class History {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];

  constructor(private readonly limit = HISTORY_LIMIT) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get size(): number {
    return this.undoStack.length;
  }

  push(cmd: Command): void {
    if (cmd.changes.length === 0) return;
    this.undoStack.push(cmd);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Liefert den rückgängig zu machenden Befehl (der Aufrufer wendet `before` an). */
  undo(): Command | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    this.redoStack.push(cmd);
    return cmd;
  }

  /** Liefert den wiederherzustellenden Befehl (der Aufrufer wendet `after` an). */
  redo(): Command | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    this.undoStack.push(cmd);
    return cmd;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

export function applyChanges(
  fields: readonly Field[],
  changes: readonly Change[],
  dir: "before" | "after",
): Field[] {
  const byId = new Map(changes.map((c) => [c.id, c[dir]] as const));
  return fields.map((f) => {
    const p = byId.get(f.id);
    return p ? { ...f, ...p } : f;
  });
}

/** Sichtbare Felder (nicht abgelehnt) in Lesereihenfolge: orderIndex, Seite, ID. */
export function orderedFields(fields: readonly Field[]): Field[] {
  return fields
    .filter((f) => f.status !== "rejected")
    .sort(
      (a, b) => a.orderIndex - b.orderIndex || a.pageIndex - b.pageIndex || (a.id < b.id ? -1 : 1),
    );
}

/** Feld um `delta` Plätze verschieben; liefert die geänderten orderIndex-Werte (alle neu nummeriert). */
export function reorderChanges(fields: readonly Field[], id: string, delta: number): Change[] {
  const list = orderedFields(fields);
  const from = list.findIndex((f) => f.id === id);
  const to = Math.max(0, Math.min(list.length - 1, from + delta));
  if (from < 0 || from === to) return [];
  const [moved] = list.splice(from, 1);
  if (!moved) return [];
  list.splice(to, 0, moved);
  const out: Change[] = [];
  list.forEach((f, i) => {
    if (f.orderIndex !== i)
      out.push({ id: f.id, before: { orderIndex: f.orderIndex }, after: { orderIndex: i } });
  });
  return out;
}
