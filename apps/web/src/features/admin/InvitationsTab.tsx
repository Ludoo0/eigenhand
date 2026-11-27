import type { AdminInvitation } from "@gng/api-contract";
import { Copy, Link2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useAdminAccounts,
  useAdminInvitations,
  useCreateAdminInvite,
  useRevokeAdminInvite,
} from "@/features/account/hooks";
import { formatDay, isValidEmail } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { copyText } from "./shared";

const describeTarget = (i: AdminInvitation): string =>
  i.kind === "account" ? "Neues eigenes Konto" : `Mitglied in „${i.accountName ?? "?"}“`;

export function InvitationsTab() {
  const list = useAdminInvitations(true);
  const accounts = useAdminAccounts(true);
  const create = useCreateAdminInvite();
  const revoke = useRevokeAdminInvite();
  const [target, setTarget] = useState<"account" | "member">("account");
  const [accountId, setAccountId] = useState("");
  const [email, setEmail] = useState("");
  const [sendMail, setSendMail] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AdminInvitation | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreated(null);
    if (email.trim() && !isValidEmail(email)) {
      setError("Bitte gib eine gültige E-Mail-Adresse ein.");
      return;
    }
    if (target === "member" && !accountId) {
      setError("Bitte wähle das Konto.");
      return;
    }
    create.mutate(
      {
        ...(email.trim() ? { email: email.trim(), sendMail } : {}),
        ...(target === "member" ? { accountId } : {}),
      },
      {
        onSuccess: (inv) => {
          setCreated(inv);
          setEmail("");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <div className="flex flex-col gap-6" data-testid="admin-invitations">
      <form
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-3 rounded-md border border-border p-4"
        data-testid="admin-invite-form"
      >
        <h2 className="text-h2">Einladungslink erzeugen</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-small text-muted">Ziel</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="invite-target"
              data-testid="admin-invite-target-account"
              checked={target === "account"}
              onChange={() => setTarget("account")}
            />
            Neues eigenes Konto (Inhaber)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="invite-target"
              data-testid="admin-invite-target-member"
              checked={target === "member"}
              onChange={() => setTarget("member")}
            />
            Mitglied in bestehendem Konto
          </label>
          {target === "member" && (
            <select
              aria-label="Konto"
              data-testid="admin-invite-account"
              className="h-11 rounded-md border border-input bg-surface-2 px-3"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              <option value="">Konto wählen …</option>
              {(accounts.data ?? []).map((a) => (
                <option key={a.id} value={a.id} disabled={a.memberCount >= 4}>
                  {a.name} ({a.memberCount}/4)
                </option>
              ))}
            </select>
          )}
        </fieldset>
        <div className="flex flex-col gap-2">
          <Label htmlFor="admin-invite-email">E-Mail (optional)</Label>
          <Input
            id="admin-invite-email"
            data-testid="admin-invite-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="leer lassen für einen Link an die erste Person"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {email.trim() && (
            <label className="flex items-center gap-2 text-small">
              <input
                type="checkbox"
                data-testid="admin-invite-sendmail"
                checked={sendMail}
                onChange={(e) => setSendMail(e.target.checked)}
              />
              Link zusätzlich per E-Mail verschicken (gilt dann nur für diese Adresse)
            </label>
          )}
        </div>
        {error && (
          <p role="alert" data-testid="admin-invite-error" className="text-small text-danger">
            {error}
          </p>
        )}
        <Button
          type="submit"
          className="self-start"
          disabled={create.isPending}
          data-testid="admin-invite-submit"
        >
          <Link2 aria-hidden="true" />
          Link erzeugen
        </Button>
        <p className="text-small text-muted">
          Der Link gilt 7 Tage und lässt sich einmal einlösen. Er wird nur jetzt angezeigt.
        </p>
      </form>

      {created?.link && (
        <div
          role="status"
          data-testid="admin-invite-created"
          className="flex flex-col gap-2 rounded-md border border-accent bg-accent/10 p-4"
        >
          <p className="font-medium">Link erzeugt ({describeTarget(created)})</p>
          <p data-testid="admin-invite-link" className="select-all break-all text-small">
            {created.link}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            data-testid="admin-invite-copy"
            onClick={async () =>
              toast(
                (await copyText(created.link ?? ""))
                  ? "Link kopiert."
                  : "Kopieren nicht möglich, bitte markieren.",
              )
            }
          >
            <Copy aria-hidden="true" />
            Link kopieren
          </Button>
        </div>
      )}

      <div>
        <h2 className="mb-2 text-h2">Offene Einladungen</h2>
        {list.isPending ? (
          <CardSkeletons count={1} />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <ul className="flex flex-col gap-2" data-testid="admin-invitation-list">
            {list.data.map((i) => (
              <li
                key={i.id}
                data-testid={`admin-invitation-${i.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{i.email ?? "Link ohne feste Adresse"}</p>
                  <p className="text-small text-muted">
                    {describeTarget(i)} · von {i.invitedByEmail ?? "?"} · gültig bis{" "}
                    {formatDay(i.expiresAt)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  data-testid={`admin-invitation-revoke-${i.id}`}
                  onClick={() =>
                    revoke.mutate(i.id, {
                      onSuccess: () => toast.success("Einladung widerrufen."),
                      onError: (e) => toast.error(errorMessage(e)),
                    })
                  }
                >
                  <X aria-hidden="true" />
                  Widerrufen
                </Button>
              </li>
            ))}
            {list.data.length === 0 && (
              <li className="text-small text-muted" data-testid="admin-invitations-empty">
                Keine offenen Einladungen.
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
