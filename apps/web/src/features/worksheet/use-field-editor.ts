/**
 * Feldzustand des Arbeitsblatt-Modus: lokal sofort, zum Server seriell (PATCH je Änderung), mit
 * Undo/Redo (Schritte werden als umgekehrte PATCHes an den Server gesendet).
 * „Löschen“ setzt `status = rejected` (umkehrbar, neue IDs gäbe es sonst bei jedem Undo).
 */
import type { CreateFieldBody, Field } from "@gng/api-contract";
import { useCallback, useRef, useState } from "react";
import { tx } from "@/i18n";
import { createField, patchField } from "./api.ts";
import { applyChanges, type Change, type Command, History } from "./history.ts";

export type SyncState = "idle" | "saving" | "error";

export interface FieldEditorDeps {
  create?: typeof createField;
  patch?: typeof patchField;
}

export function useFieldEditor(worksheetId: string, initial: Field[], deps: FieldEditorDeps = {}) {
  const create = deps.create ?? createField;
  const patch = deps.patch ?? patchField;
  const [fields, setFields] = useState<Field[]>(initial);
  const [sync, setSync] = useState<SyncState>("idle");
  const [, bump] = useState(0);
  const history = useRef(new History()).current;
  const chain = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  const enqueue = useCallback(
    (changes: readonly Change[], dir: "before" | "after") => {
      for (const c of changes) {
        pending.current++;
        setSync("saving");
        chain.current = chain.current.then(async () => {
          try {
            await patch(worksheetId, c.id, c[dir]);
            pending.current--;
            if (pending.current === 0) setSync((s) => (s === "error" ? s : "idle"));
          } catch {
            pending.current--;
            setSync("error");
          }
        });
      }
    },
    [patch, worksheetId],
  );

  const commit = useCallback(
    (label: string, changes: Change[]) => {
      if (changes.length === 0) return;
      setFields((fs) => applyChanges(fs, changes, "after"));
      history.push({ label, changes });
      bump((n) => n + 1);
      enqueue(changes, "after");
    },
    [enqueue, history],
  );

  const run = (cmd: Command | null, dir: "before" | "after") => {
    if (!cmd) return;
    setFields((fs) => applyChanges(fs, cmd.changes, dir));
    bump((n) => n + 1);
    enqueue(cmd.changes, dir);
  };
  const undo = () => run(history.undo(), "before");
  const redo = () => run(history.redo(), "after");

  /** Neues Feld anlegen (POST); der Schritt ist danach als „Feld ausblenden/einblenden“ umkehrbar. */
  const add = useCallback(
    async (body: CreateFieldBody): Promise<Field> => {
      const created = await create(worksheetId, body);
      setFields((fs) => [...fs, created]);
      history.push({
        label: tx.worksheet.createField,
        changes: [
          { id: created.id, before: { status: "rejected" }, after: { status: created.status } },
        ],
      });
      bump((n) => n + 1);
      return created;
    },
    [create, history, worksheetId],
  );

  const reset = useCallback(
    (next: Field[]) => {
      setFields(next);
      history.clear();
      bump((n) => n + 1);
    },
    [history],
  );

  return {
    fields,
    fieldsRef,
    sync,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    commit,
    undo,
    redo,
    add,
    reset,
    retry: () => setSync("idle"),
  };
}
