import { ADMIN_STATUS_LABEL, type AdminStatus } from "@/features/account/logic";
import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: AdminStatus }) {
  return (
    <span
      data-testid={`status-${status}`}
      className={cn(
        "ml-2 rounded-full px-2 text-small",
        status === "disabled" && "bg-danger/15 text-danger",
        status === "deletion" && "bg-warning/15 text-warning",
        status === "active" && "bg-success/15 text-success",
      )}
    >
      {ADMIN_STATUS_LABEL[status]}
    </span>
  );
}

/** Kopiert Text in die Zwischenablage; false, wenn der Browser es verweigert. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
