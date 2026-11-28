/**
 * Queue-Auswahl je Worker-Prozess: `WORKER_QUEUES` (Allow-List) und `WORKER_QUEUES_EXCLUDE`, beide
 * kommagetrennt, leer = alle. Ein Eintrag passt auf den Namen selbst oder auf eine Gruppe
 * (`worksheet` passt auf `worksheet.analyze` und `worksheet.rectify`).
 */
export interface QueueSelection {
  allow: string[];
  exclude: string[];
}

export const parseQueueList = (s: string | undefined): string[] =>
  (s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

const matches = (entry: string, name: string) => entry === name || name.startsWith(`${entry}.`);

export function isQueueEnabled(name: string, sel: QueueSelection): boolean {
  if (sel.exclude.some((e) => matches(e, name))) return false;
  return sel.allow.length === 0 || sel.allow.some((a) => matches(a, name));
}
