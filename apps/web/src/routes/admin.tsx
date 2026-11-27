import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAccount } from "@/features/account/hooks";
import { AccountsTab } from "@/features/admin/AccountsTab";
import { InvitationsTab } from "@/features/admin/InvitationsTab";
import { UsersTab } from "@/features/admin/UsersTab";
import { useMe } from "@/lib/hooks";

/** Verwaltung für Instanz-Admins (ADMIN_EMAILS). Die API prüft unabhängig mit `requireAdmin`. */
export function AdminPage() {
  const me = useMe();
  const account = useAccount(Boolean(me.data?.isAdmin));
  const [tab, setTab] = useState("accounts");

  if (me.isPending) return <Skeleton className="m-6 h-10 w-64" />;
  if (!me.data?.isAdmin)
    return (
      <section data-testid="admin-forbidden" className="mx-auto flex max-w-md flex-col gap-4 p-6">
        <h1 className="text-h1">Kein Zugriff</h1>
        <p className="text-muted">Dieser Bereich ist nur für den Betreiber.</p>
        <Button asChild className="self-start">
          <Link to="/">Zur Startseite</Link>
        </Button>
      </section>
    );

  return (
    <section data-testid="page-admin" className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-6">
      <h1 className="flex items-center gap-2 text-h1">
        <ShieldCheck className="size-6 text-accent" aria-hidden="true" />
        Verwaltung
      </h1>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="accounts" data-testid="admin-tab-accounts">
            Konten
          </TabsTrigger>
          <TabsTrigger value="users" data-testid="admin-tab-users">
            Nutzer
          </TabsTrigger>
          <TabsTrigger value="invitations" data-testid="admin-tab-invitations">
            Einladungen
          </TabsTrigger>
        </TabsList>
        <TabsContent value="accounts">
          <AccountsTab selfAccountIds={account.data ? [account.data.id] : []} />
        </TabsContent>
        <TabsContent value="users">
          <UsersTab selfUserId={me.data.userId} />
        </TabsContent>
        <TabsContent value="invitations">
          <InvitationsTab />
        </TabsContent>
      </Tabs>
    </section>
  );
}
