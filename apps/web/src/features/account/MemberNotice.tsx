import type { Role } from "@gng/api-contract";
import { useAccount } from "@/features/account/hooks";
import { memberNoticeText } from "@/features/account/logic";

/** Ruhige Info für Mitglieder: Datenexport, Löschung und Einwilligungen liegen beim Inhaber. */
export function MemberNotice({ role }: { role: Role }) {
  const account = useAccount();
  if (role !== "member") return null;
  const owner = account.data?.members.find((m) => m.role === "owner");
  return (
    <p data-testid="member-notice" className="basis-full text-small text-muted">
      {memberNoticeText(owner?.displayName || owner?.email || null)}
    </p>
  );
}
