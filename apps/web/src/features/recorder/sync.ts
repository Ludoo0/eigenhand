import type { Stroke } from "@gng/ink-core";

/** Speichert Zellen sofort (REQ-SMP-010). Pro Zelle gewinnt der letzte Stand, Fehler werden wiederholt. */

export type CellSave = Stroke[] | null;

export interface QueueStatus {
  /** Noch nicht bestätigte Zellen */
  pending: number;
  /** Zellen, deren letzter Versuch scheiterte */
  failed: number;
  saving: boolean;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SaveQueueOptions {
  save: (cellKey: string, strokes: CellSave) => Promise<void>;
  onChange?: (status: QueueStatus) => void;
  /** Wird beim ersten Fehler einer Zelle (bis zum nächsten Erfolg) aufgerufen. */
  onError?: (cellKey: string, error: unknown) => void;
  /** Merkt offene Zellen über Neuladen hinweg. */
  storage?: StorageLike;
  storageKey?: string;
  retryDelayMs?: number;
  maxRetryDelayMs?: number;
}

export class SaveQueue {
  private readonly pending = new Map<string, CellSave>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly failed = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private delay: number;
  private disposed = false;

  constructor(private readonly opts: SaveQueueOptions) {
    this.delay = opts.retryDelayMs ?? 4000;
    for (const [k, v] of Object.entries(this.restore())) this.pending.set(k, v);
  }

  /** Aus dem Speicher geladene, noch offene Zellen (für das Zusammenführen beim Laden). */
  restored(): Record<string, CellSave> {
    return Object.fromEntries(this.pending);
  }

  status(): QueueStatus {
    return { pending: this.pending.size, failed: this.failed.size, saving: this.running.size > 0 };
  }

  enqueue(cellKey: string, strokes: CellSave): void {
    this.pending.set(cellKey, strokes);
    this.persist();
    void this.run(cellKey);
    this.emit();
  }

  /** Versucht alle offenen Zellen sofort. @returns true, wenn nichts mehr offen ist. */
  async flush(): Promise<boolean> {
    this.clearTimer();
    await Promise.all([...this.pending.keys()].map((k) => this.run(k)));
    return this.pending.size === 0;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private run(cellKey: string): Promise<void> {
    const existing = this.running.get(cellKey);
    if (existing) return existing;
    const p = this.loop(cellKey).finally(() => {
      this.running.delete(cellKey);
      this.emit();
    });
    this.running.set(cellKey, p);
    return p;
  }

  private async loop(cellKey: string): Promise<void> {
    while (this.pending.has(cellKey)) {
      const value = this.pending.get(cellKey) as CellSave;
      try {
        await this.opts.save(cellKey, value);
      } catch (e) {
        const first = !this.failed.has(cellKey);
        this.failed.add(cellKey);
        if (first) this.opts.onError?.(cellKey, e);
        this.scheduleRetry();
        return;
      }
      this.failed.delete(cellKey);
      this.delay = this.opts.retryDelayMs ?? 4000;
      // Wurde inzwischen ein neuerer Stand eingereiht, bleibt er offen und wird als Nächstes gesendet.
      if (this.pending.get(cellKey) === value) this.pending.delete(cellKey);
      this.persist();
    }
  }

  private scheduleRetry(): void {
    if (this.disposed || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delay);
    this.delay = Math.min(this.delay * 2, this.opts.maxRetryDelayMs ?? 30_000);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private emit(): void {
    this.opts.onChange?.(this.status());
  }

  private persist(): void {
    const { storage, storageKey } = this.opts;
    if (!storage || !storageKey) return;
    try {
      if (this.pending.size === 0) storage.removeItem(storageKey);
      else storage.setItem(storageKey, JSON.stringify(Object.fromEntries(this.pending)));
    } catch {
      // Speicher voll oder blockiert: Wiederholung klappt dann nur bis zum Neuladen.
    }
  }

  private restore(): Record<string, CellSave> {
    const { storage, storageKey } = this.opts;
    if (!storage || !storageKey) return {};
    try {
      const raw = storage.getItem(storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? (parsed as Record<string, CellSave>) : {};
    } catch {
      return {};
    }
  }
}
