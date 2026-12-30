import type { AdminInvitation } from "@gng/api-contract";
import { Copy, Link2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useAdminInvitations,
  useCreateAdminInvite,
  useRevokeAdminInvite,
} from "@/features/account/hooks";
import { formatDay, isValidEmail } from "@/features/account/logic";
import { type Lang, lang, tx } from "@/i18n";
import { errorMessage } from "@/lib/api";
import { copyText } from "./shared";

export function InvitationsTab() {
  const list = useAdminInvitations(true);
  const create = useCreateAdminInvite();
  const revoke = useRevokeAdminInvite();
  const [email, setEmail] = useState("");
  const [sendMail, setSendMail] = useState(true);
  const [mailLang, setMailLang] = useState<Lang>(lang);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AdminInvitation | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreated(null);
    if (email.trim() && !isValidEmail(email)) {
      setError(tx.common.emailInvalid);
      return;
    }
    create.mutate(
      {
        ...(email.trim() ? { email: email.trim(), sendMail, lang: mailLang } : {}),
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
        <h2 className="text-h2">{tx.admin.inviteUser}</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="admin-invite-email">{tx.admin.emailOptional}</Label>
          <Input
            id="admin-invite-email"
            data-testid="admin-invite-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder={tx.admin.emailPlaceholder}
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
              {tx.admin.alsoSendMail}
            </label>
          )}
          {email.trim() && sendMail && (
            <label className="flex flex-wrap items-center gap-2 text-small">
              {tx.admin.mailLanguage}
              <select
                data-testid="admin-invite-lang"
                className="h-11 rounded-md border border-input bg-surface-2 px-3"
                value={mailLang}
                onChange={(e) => setMailLang(e.target.value as Lang)}
              >
                <option value="de">Deutsch</option>
                <option value="en">English</option>
              </select>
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
          {tx.admin.createLink}
        </Button>
        <p className="text-small text-muted">{tx.admin.linkHint}</p>
      </form>

      {created?.link && (
        <div
          role="status"
          data-testid="admin-invite-created"
          className="flex flex-col gap-2 rounded-md border border-accent bg-accent/10 p-4"
        >
          <p className="font-medium">{tx.admin.linkCreated}</p>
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
                (await copyText(created.link ?? "")) ? tx.admin.linkCopied : tx.admin.copyFailed,
              )
            }
          >
            <Copy aria-hidden="true" />
            {tx.admin.copyLink}
          </Button>
        </div>
      )}

      <div>
        <h2 className="mb-2 text-h2">{tx.admin.openInvitations}</h2>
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
                  <p className="font-medium">{i.email ?? tx.admin.linkNoEmail}</p>
                  <p className="text-small text-muted">
                    {tx.admin.invitedBy} {i.invitedByEmail ?? "?"} {tx.admin.validUntil}{" "}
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
                      onSuccess: () => toast.success(tx.admin.invitationRevoked),
                      onError: (e) => toast.error(errorMessage(e)),
                    })
                  }
                >
                  <X aria-hidden="true" />
                  {tx.admin.revoke}
                </Button>
              </li>
            ))}
            {list.data.length === 0 && (
              <li className="text-small text-muted" data-testid="admin-invitations-empty">
                {tx.admin.noInvitations}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
