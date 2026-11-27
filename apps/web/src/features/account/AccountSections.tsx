import type { Role } from "@gng/api-contract";
import { Link } from "@tanstack/react-router";
import { AdminCard } from "@/features/account/AdminCard";
import { ConsentsCard } from "@/features/account/ConsentsCard";
import { DataCard } from "@/features/account/DataCard";
import { settingsVisibility } from "@/features/account/logic";
import { MembersCard } from "@/features/account/MembersCard";
import { PasskeysCard } from "@/features/account/PasskeysCard";
import { QuotaCard } from "@/features/account/QuotaCard";
import { SessionsCard } from "@/features/account/SessionsCard";

/** Konto-Bereiche der Einstellungen (Phase 4). Sichtbarkeit nach Rolle; die API prüft unabhängig. */
export function AccountSections({ role, isAdmin }: { role: Role; isAdmin: boolean }) {
  const v = settingsVisibility({ role, isAdmin });
  return (
    <>
      <PasskeysCard />
      <SessionsCard />
      {v.consents && <ConsentsCard isOwner={v.profileConsents} />}
      {v.members && <MembersCard isOwner={v.invitations} />}
      <QuotaCard />
      {v.dataAndDeletion && <DataCard />}
      {v.admin && <AdminCard />}
      <p className="text-small text-muted">
        <Link
          to={"/privacy" as "/"}
          className="underline underline-offset-2"
          data-testid="link-privacy"
        >
          Datenschutzinfo und Nutzungsregeln
        </Link>
      </p>
    </>
  );
}
