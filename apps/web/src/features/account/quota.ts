import type { Quota } from "@gng/api-contract";
import { fmtDecimal, tx } from "@/i18n";

export interface QuotaRow {
  key: "profiles" | "documents" | "storageBytes";
  label: string;
  text: string;
  percent: number;
}

const fmtBytes = (n: number): string =>
  n >= 1024 ** 3 ? `${fmtDecimal(n / 1024 ** 3)} GB` : `${Math.round(n / 1024 ** 2)} MB`;

const pct = (used: number, limit: number): number =>
  limit <= 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));

/** Zeilen für die Kontingent-Anzeige. */
export function quotaRows(q: Quota): QuotaRow[] {
  const rows: QuotaRow[] = [
    {
      key: "profiles",
      label: tx.common.profiles,
      text: tx.account.xOfY(q.profiles.used, q.profiles.limit),
      percent: pct(q.profiles.used, q.profiles.limit),
    },
    {
      key: "documents",
      label: tx.common.documents,
      text: tx.account.xOfY(q.documents.used, q.documents.limit),
      percent: pct(q.documents.used, q.documents.limit),
    },
    {
      key: "storageBytes",
      label: tx.common.storage,
      text: tx.account.xOfY(fmtBytes(q.storageBytes.used), fmtBytes(q.storageBytes.limit)),
      percent: pct(q.storageBytes.used, q.storageBytes.limit),
    },
  ];
  return rows;
}
