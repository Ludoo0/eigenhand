import { Link } from "@tanstack/react-router";
import { AdminCard } from "@/features/account/AdminCard";
import { ConsentsCard } from "@/features/account/ConsentsCard";
import { DataCard } from "@/features/account/DataCard";
import { McpCard } from "@/features/account/McpCard";
import { PasskeysCard } from "@/features/account/PasskeysCard";
import { QuotaCard } from "@/features/account/QuotaCard";
import { SessionsCard } from "@/features/account/SessionsCard";
import { tx } from "@/i18n";

/** Konto-Bereiche der Einstellungen: jede Person verwaltet alles für sich (ADR-0022). Nur die Verwaltung hängt an `isAdmin`. */
export function AccountSections({ isAdmin }: { isAdmin: boolean }) {
  return (
    <>
      <PasskeysCard />
      <SessionsCard />
      <McpCard />
      <ConsentsCard />
      <QuotaCard />
      <DataCard />
      {isAdmin && <AdminCard />}
      <p className="text-small text-muted">
        <Link
          to={"/privacy" as "/"}
          className="underline underline-offset-2"
          data-testid="link-privacy"
        >
          {tx.common.privacyAndTerms}
        </Link>
      </p>
    </>
  );
}
