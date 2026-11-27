import { MailPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/features/account/ConfirmDialog";
import { useAdminAccounts, useAdminInvite, useToggleAccount } from "@/features/account/hooks";
import { formatDay, isValidEmail } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";

/** Instanz-Admin (nur `Me.isAdmin`): neue Konten einladen, Konten sperren und entsperren. */
export function AdminCard() {
  const accounts = useAdminAccounts(true);
  const invite = useAdminInvite();
  const toggle = useToggleAccount();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [disabling, setDisabling] = useState<{ id: string; name: string } | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setError("Bitte gib eine gültige E-Mail-Adresse ein.");
      return;
    }
    setError(null);
    invite.mutate(email.trim(), {
      onSuccess: () => {
        setEmail("");
        toast.success("Einladung für ein neues Konto verschickt.");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Card data-testid="admin-card">
      <CardHeader>
        <CardTitle className="text-h2">Verwaltung</CardTitle>
        <CardDescription>
          Nur für dich als Betreiber: neue Konten einladen und Konten sperren.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-2"
          data-testid="admin-invite-form"
        >
          <Label htmlFor="admin-invite-email">Neues Konto einladen</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="admin-invite-email"
              data-testid="admin-invite-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              className="min-w-48 flex-1"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "admin-invite-error" : undefined}
            />
            <Button type="submit" disabled={invite.isPending} data-testid="admin-invite-submit">
              <MailPlus aria-hidden="true" />
              Einladen
            </Button>
          </div>
          {error && (
            <p
              id="admin-invite-error"
              role="alert"
              data-testid="admin-invite-error"
              className="text-small text-danger"
            >
              {error}
            </p>
          )}
        </form>

        {accounts.isPending ? (
          <CardSkeletons count={1} />
        ) : accounts.isError ? (
          <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />
        ) : (
          <ul className="flex flex-col gap-2" data-testid="admin-account-list">
            {accounts.data.map((a) => (
              <li
                key={a.id}
                data-testid={`admin-account-${a.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {a.name}
                    {a.disabledAt && (
                      <span className="ml-2 rounded-full bg-danger/15 px-2 text-small text-danger">
                        Gesperrt
                      </span>
                    )}
                    {a.deletionRequestedAt && (
                      <span className="ml-2 rounded-full bg-warning/15 px-2 text-small text-warning">
                        Löschung beantragt
                      </span>
                    )}
                  </p>
                  <p className="text-small text-muted">
                    {a.ownerEmail} · {a.memberCount} Mitglied{a.memberCount === 1 ? "" : "er"} ·
                    seit {formatDay(a.createdAt)}
                  </p>
                </div>
                {a.disabledAt ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={toggle.isPending}
                    data-testid={`admin-enable-${a.id}`}
                    onClick={() =>
                      toggle.mutate(
                        { id: a.id, disable: false },
                        { onError: (e) => toast.error(errorMessage(e)) },
                      )
                    }
                  >
                    Aktivieren
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid={`admin-disable-${a.id}`}
                    onClick={() => setDisabling({ id: a.id, name: a.name })}
                  >
                    Deaktivieren
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <ConfirmDialog
        open={disabling !== null}
        onOpenChange={(o) => !o && setDisabling(null)}
        title="Konto deaktivieren?"
        description={`„${disabling?.name}“ wird abgemeldet und kann sich nicht mehr anmelden, bis du es wieder aktivierst. Die Daten bleiben erhalten.`}
        confirmLabel="Deaktivieren"
        destructive
        busy={toggle.isPending}
        testId="admin-disable-dialog"
        onConfirm={() =>
          disabling &&
          toggle.mutate(
            { id: disabling.id, disable: true },
            {
              onSettled: () => setDisabling(null),
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      />
    </Card>
  );
}
