/**
 * Autosave-Logik (REQ-RMP-017): Debounce, serialisierte Speicherung (nie parallel),
 * Revision-Nachführung und Konflikt-Behandlung. Rein, mit injizierbarer save-Funktion.
 */
import type { DocumentLayout, FieldOptionsMap, PageFormat, PenSpec } from "@gng/api-contract";
import type { PaperSpec } from "@gng/ink-core";

export interface SavePatch {
  title?: string;
  source?: string;
  seed?: number;
  /** Arbeitsblatt-Modus: Text je Feld-ID und Optionen je Feld, jeweils als Ganzes */
  fieldTexts?: Record<string, string>;
  fieldOptions?: FieldOptionsMap;
  pen?: PenSpec;
  paper?: PaperSpec;
  format?: PageFormat;
  /** Schrift & Layout; ersetzt als Ganzes, `null` = zurücksetzen */
  layout?: DocumentLayout | null;
}

export type AutosaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export interface AutosaveOptions {
  revision: number;
  save: (revision: number, patch: SavePatch) => Promise<{ revision: number }>;
  isConflict: (e: unknown) => boolean;
  debounceMs?: number;
  onStatus?: (status: AutosaveStatus, error?: unknown) => void;
  onSaved?: (result: { revision: number }) => void;
}

export class Autosave {
  private revision: number;
  private pending: SavePatch | null = null;
  private status: AutosaveStatus = "saved";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private readonly debounceMs: number;

  constructor(private readonly opts: AutosaveOptions) {
    this.revision = opts.revision;
    this.debounceMs = opts.debounceMs ?? 800;
  }

  get currentRevision(): number {
    return this.revision;
  }
  get currentStatus(): AutosaveStatus {
    return this.status;
  }
  get hasUnsaved(): boolean {
    return this.pending !== null || this.status === "saving";
  }

  /** Änderung vormerken; später (debounced) speichern. Spätere Werte überschreiben frühere. */
  update(patch: SavePatch): void {
    this.pending = { ...(this.pending ?? {}), ...patch };
    if (this.status === "conflict") return;
    if (this.status !== "saving") this.setStatus("dirty");
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.drain();
    }, this.debounceMs);
  }

  /** Sofort speichern (vor Export/Verlassen) und warten, bis nichts mehr aussteht. */
  async flush(): Promise<void> {
    this.clearTimer();
    await this.drain();
  }

  /** Nach Fehler erneut versuchen. */
  retry(): Promise<void> {
    return this.flush();
  }

  /** Revision von außen nachführen (z. B. nach Seiten-Änderungen, die die Revision erhöhen). */
  setRevision(revision: number): void {
    this.revision = Math.max(this.revision, revision);
  }

  /** Konflikt: eigene Version behalten und mit der aktuellen Server-Revision erneut speichern. */
  overwrite(serverRevision: number): Promise<void> {
    this.revision = serverRevision;
    this.setStatus(this.pending ? "dirty" : "saved");
    return this.flush();
  }

  /** Konflikt: eigene Änderungen verwerfen (danach neu laden). */
  discard(): void {
    this.clearTimer();
    this.pending = null;
    this.setStatus("saved");
  }

  dispose(): void {
    this.clearTimer();
  }

  private drain(): Promise<void> {
    if (this.status === "conflict") return Promise.resolve();
    if (!this.running) {
      this.running = this.loop().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async loop(): Promise<void> {
    while (this.pending) {
      const patch = this.pending;
      this.pending = null;
      this.setStatus("saving");
      try {
        const result = await this.opts.save(this.revision, patch);
        this.revision = result.revision;
        this.opts.onSaved?.(result);
      } catch (e) {
        // Der ältere Patch bleibt erhalten, neuere Werte haben Vorrang.
        this.pending = { ...patch, ...(this.pending ?? {}) };
        this.setStatus(this.opts.isConflict(e) ? "conflict" : "error", e);
        return;
      }
    }
    this.setStatus("saved");
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private setStatus(status: AutosaveStatus, error?: unknown): void {
    this.status = status;
    this.opts.onStatus?.(status, error);
  }
}
