import type { Quota } from "@gng/api-contract";

export interface QuotaRow {
  key: "profiles" | "documents" | "storageBytes";
  label: string;
  text: string;
  percent: number;
}

const fmtBytes = (n: number): string =>
  n >= 1024 ** 3
    ? `${(n / 1024 ** 3).toFixed(1).replace(".", ",")} GB`
    : `${Math.round(n / 1024 ** 2)} MB`;

const pct = (used: number, limit: number): number =>
  limit <= 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));

/** Zeilen für die Kontingent-Anzeige. */
export function quotaRows(q: Quota): QuotaRow[] {
  const rows: QuotaRow[] = [
    {
      key: "profiles",
      label: "Profile",
      text: `${q.profiles.used} von ${q.profiles.limit}`,
      percent: pct(q.profiles.used, q.profiles.limit),
    },
    {
      key: "documents",
      label: "Dokumente",
      text: `${q.documents.used} von ${q.documents.limit}`,
      percent: pct(q.documents.used, q.documents.limit),
    },
    {
      key: "storageBytes",
      label: "Speicherplatz",
      text: `${fmtBytes(q.storageBytes.used)} von ${fmtBytes(q.storageBytes.limit)}`,
      percent: pct(q.storageBytes.used, q.storageBytes.limit),
    },
  ];
  return rows;
}
