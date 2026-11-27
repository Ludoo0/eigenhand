import type { AdminUser, LoginCodeIssued } from "@gng/api-contract";
import { Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/features/account/ConfirmDialog";
import {
  useAdminUsers,
  useIssueLoginCode,
  useSignOutUser,
  useToggleUser,
} from "@/features/account/hooks";
import { formatDateTime, matchesSearch } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { ReauthCancelledError } from "@/lib/reauth";
import { copyText } from "./shared";

export function UsersTab({ selfUserId }: { selfUserId: string }) {
  const users = useAdminUsers(true);
  const toggle = useToggleUser();
  const signOut = useSignOutUser();
  const issue = useIssueLoginCode();
  const [q, setQ] = useState("");
  const [disabling, setDisabling] = useState<AdminUser | null>(null);
  const [signingOut, setSigningOut] = useState<AdminUser | null>(null);
  const [reset, setReset] = useState(false);
  const [code, setCode] = useState<{ user: AdminUser; issued: LoginCodeIssued } | null>(null);

  const onError = (e: unknown) => {
    if (!(e instanceof ReauthCancelledError)) toast.error(errorMessage(e));
  };

  if (users.isPending) return <CardSkeletons count={1} />;
  if (users.isError) return <ErrorState error={users.error} onRetry={() => void users.refetch()} />;

  const rows = users.data.filter((u) =>
    matchesSearch(q, u.email, u.displayName, ...u.accounts.map((a) => a.accountName)),
  );

  return (
    <div className="flex flex-col gap-4" data-testid="admin-users">
      <Input
        type="search"
        aria-label="Nutzer suchen"
        placeholder="Name, E-Mail oder Konto suchen"
        data-testid="admin-users-search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {rows.length === 0 ? (
        <EmptyState title="Keine Nutzer gefunden" testId="admin-users-empty" />
      ) : (
        <ul className="flex flex-col gap-2" data-testid="admin-user-list">
          {rows.map((u) => {
            const self = u.id === selfUserId;
            return (
              <li
                key={u.id}
                data-testid={`admin-user-${u.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {u.email}
                    {self && <span className="ml-2 text-small text-muted">(du)</span>}
                    {u.disabledAt && (
                      <span
                        data-testid="status-disabled"
                        className="ml-2 rounded-full bg-danger/15 px-2 text-small text-danger"
                      >
                        Gesperrt
                      </span>
                    )}
                  </p>
                  <p className="text-small text-muted">
                    {u.accounts.length === 0
                      ? "Kein Konto"
                      : u.accounts
                          .map(
                            (a) =>
                              `${a.accountName} (${a.role === "owner" ? "Inhaber" : "Mitglied"})`,
                          )
                          .join(", ")}{" "}
                    · {u.passkeyCount} Passkey{u.passkeyCount === 1 ? "" : "s"} · {u.activeSessions}{" "}
                    Sitzung{u.activeSessions === 1 ? "" : "en"} ·{" "}
                    {u.lastLoginAt
                      ? `zuletzt ${formatDateTime(u.lastLoginAt)}`
                      : "noch nie angemeldet"}
                  </p>
                </div>
                {!self && (
                  <div className="flex flex-wrap gap-2">
                    {u.disabledAt ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={toggle.isPending}
                        data-testid={`admin-user-enable-${u.id}`}
                        onClick={() => toggle.mutate({ id: u.id, disable: false }, { onError })}
                      >
                        Entsperren
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        data-testid={`admin-user-disable-${u.id}`}
                        onClick={() => setDisabling(u)}
                      >
                        Sperren
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid={`admin-user-signout-${u.id}`}
                      onClick={() => {
                        setReset(false);
                        setSigningOut(u);
                      }}
                    >
                      Abmelden erzwingen
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={issue.isPending || Boolean(u.disabledAt)}
                      data-testid={`admin-user-code-${u.id}`}
                      onClick={() =>
                        issue.mutate(u.id, {
                          onSuccess: (issued) => setCode({ user: u, issued }),
                          onError,
                        })
                      }
                    >
                      <KeyRound aria-hidden="true" />
                      Anmelde-Code
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={disabling !== null}
        onOpenChange={(o) => !o && setDisabling(null)}
        title="Nutzer sperren?"
        description={`${disabling?.email} wird sofort abgemeldet und kann sich nicht mehr anmelden, bis du den Zugang wieder freigibst.`}
        confirmLabel="Sperren"
        destructive
        busy={toggle.isPending}
        testId="admin-user-disable-dialog"
        onConfirm={() =>
          disabling &&
          toggle.mutate(
            { id: disabling.id, disable: true },
            { onSettled: () => setDisabling(null), onError },
          )
        }
      />

      <ConfirmDialog
        open={signingOut !== null}
        onOpenChange={(o) => !o && setSigningOut(null)}
        title="Abmelden erzwingen?"
        description={`${signingOut?.email} wird auf allen Geräten abgemeldet.`}
        confirmLabel="Abmelden"
        destructive
        busy={signOut.isPending}
        testId="admin-signout-dialog"
        onConfirm={() =>
          signingOut &&
          signOut.mutate(
            { id: signingOut.id, resetPasskeys: reset },
            {
              onSuccess: () => toast.success("Abgemeldet."),
              onSettled: () => setSigningOut(null),
              onError,
            },
          )
        }
      >
        <label className="flex items-start gap-2 text-small">
          <input
            type="checkbox"
            data-testid="admin-signout-reset"
            className="mt-1 size-4"
            checked={reset}
            onChange={(e) => setReset(e.target.checked)}
          />
          <span>
            Zusätzlich alle Passkeys zurücksetzen (z. B. bei verlorenem Gerät). Die Person muss sich
            danach per E-Mail-Link oder Code anmelden und neue Passkeys einrichten.
          </span>
        </label>
      </ConfirmDialog>

      <Dialog open={code !== null} onOpenChange={(o) => !o && setCode(null)}>
        <DialogContent data-testid="admin-code-dialog">
          <DialogHeader>
            <DialogTitle>Anmelde-Code für {code?.user.email}</DialogTitle>
            <DialogDescription>
              Gilt 15 Minuten und nur einmal. Er wird nur jetzt angezeigt. Die Person gibt ihn auf
              der Anmeldeseite unter „Code eingeben“ ein oder öffnet den Link. Danach muss sie sich
              für Löschung oder Datenexport erneut per Passkey oder E-Mail-Link bestätigen.
            </DialogDescription>
          </DialogHeader>
          <p
            data-testid="admin-code-value"
            className="select-all rounded-md bg-surface-2 p-3 text-center font-mono text-h1 tracking-widest"
          >
            {code?.issued.code}
          </p>
          <p
            data-testid="admin-code-link"
            className="select-all break-all rounded-md bg-surface-2 p-2 text-small"
          >
            {code?.issued.link}
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              data-testid="admin-code-copy-link"
              onClick={async () =>
                toast(
                  (await copyText(code?.issued.link ?? ""))
                    ? "Link kopiert."
                    : "Kopieren nicht möglich, bitte markieren.",
                )
              }
            >
              <Copy aria-hidden="true" />
              Link kopieren
            </Button>
            <Button data-testid="admin-code-close" onClick={() => setCode(null)}>
              Fertig
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
