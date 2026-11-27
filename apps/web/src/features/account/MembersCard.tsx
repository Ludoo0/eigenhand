import type { Member } from "@gng/api-contract";
import { Crown, Link2, MailPlus, UserMinus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/features/account/ConfirmDialog";
import {
  useChangeMemberRole,
  useCreateOwnerLink,
  useInvitations,
  useInviteMember,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
} from "@/features/account/hooks";
import { formatDay, isValidEmail } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { ReauthCancelledError } from "@/lib/reauth";

type Action = { kind: "remove" | "transfer"; member: Member };

export function MembersCard({ isOwner }: { isOwner: boolean }) {
  const me = useMe();
  const members = useMembers();
  const invitations = useInvitations(isOwner);
  const invite = useInviteMember();
  const revoke = useRevokeInvitation();
  const remove = useRemoveMember();
  const changeRole = useChangeMemberRole();
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const createLink = useCreateOwnerLink();
  const [link, setLink] = useState<string | null>(null);

  const onError = (e: unknown) => {
    if (!(e instanceof ReauthCancelledError)) toast.error(errorMessage(e));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setEmailError("Bitte gib eine gültige E-Mail-Adresse ein.");
      return;
    }
    setEmailError(null);
    invite.mutate(email.trim(), {
      onSuccess: () => {
        setEmail("");
        toast.success("Einladung verschickt.");
      },
      onError: (err) => setEmailError(errorMessage(err)),
    });
  };

  const confirm = () => {
    if (!action) return;
    const done = () => setAction(null);
    if (action.kind === "remove")
      remove.mutate(action.member.userId, {
        onSuccess: () => {
          done();
          toast.success("Mitglied entfernt.");
        },
        onError: (e) => {
          done();
          onError(e);
        },
      });
    else
      changeRole.mutate(
        { userId: action.member.userId, role: "owner" },
        {
          onSuccess: () => {
            done();
            toast.success("Inhaberschaft übertragen.");
          },
          onError: (e) => {
            done();
            onError(e);
          },
        },
      );
  };

  const open = (invitations.data ?? []).filter((i) => !i.acceptedAt);

  return (
    <Card data-testid="members-card">
      <CardHeader>
        <CardTitle className="text-h2">Mitglieder</CardTitle>
        <CardDescription>
          Alle, die in diesem Konto mitarbeiten. Höchstens vier Personen inklusive dir.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ul className="flex flex-col gap-2" data-testid="member-list">
          {(members.data ?? []).map((m) => (
            <li
              key={m.userId}
              data-testid={`member-${m.userId}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-medium">
                  {m.role === "owner" && (
                    <Crown className="size-4 text-accent" aria-hidden="true" />
                  )}
                  {m.displayName || m.email}
                </p>
                <p className="text-small text-muted">
                  {m.email} · {m.role === "owner" ? "Inhaber" : "Mitglied"}
                </p>
              </div>
              {isOwner && m.userId !== me.data?.userId && (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid={`member-transfer-${m.userId}`}
                    onClick={() => setAction({ kind: "transfer", member: m })}
                  >
                    Zum Inhaber machen
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`${m.displayName || m.email} entfernen`}
                    data-testid={`member-remove-${m.userId}`}
                    onClick={() => setAction({ kind: "remove", member: m })}
                  >
                    <UserMinus className="text-danger" aria-hidden="true" />
                    Entfernen
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>

        {isOwner && (
          <>
            <form
              onSubmit={submit}
              noValidate
              className="flex flex-col gap-2"
              data-testid="invite-form"
            >
              <Label htmlFor="invite-email">Jemanden einladen</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="invite-email"
                  data-testid="invite-email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  placeholder="name@example.org"
                  className="min-w-48 flex-1"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={emailError ? true : undefined}
                  aria-describedby={emailError ? "invite-error" : undefined}
                />
                <Button type="submit" disabled={invite.isPending} data-testid="invite-submit">
                  <MailPlus aria-hidden="true" />
                  Einladung senden
                </Button>
              </div>
              {emailError && (
                <p
                  id="invite-error"
                  role="alert"
                  data-testid="invite-error"
                  className="text-small text-danger"
                >
                  {emailError}
                </p>
              )}
              <p className="text-small text-muted">
                Der Link gilt 7 Tage. Die Person meldet sich damit an und gehört danach zu deinem
                Konto.
              </p>
            </form>

            <div className="flex flex-col gap-2">
              <Button
                variant="outline"
                className="self-start"
                disabled={createLink.isPending}
                data-testid="member-link-create"
                onClick={() =>
                  createLink.mutate(undefined, {
                    onSuccess: (inv) => setLink(inv.link ?? null),
                    onError: (e) => toast.error(errorMessage(e)),
                  })
                }
              >
                <Link2 aria-hidden="true" />
                Einmal-Link erzeugen
              </Button>
              {link && (
                <p
                  data-testid="member-link-value"
                  className="select-all break-all rounded-md bg-surface-2 p-2 text-small"
                >
                  {link}
                </p>
              )}
              <p className="text-small text-muted">
                Ohne E-Mail-Adresse: Der Link gilt 7 Tage, einmal, für die erste Person, die ihn
                benutzt. Er wird nur jetzt angezeigt.
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-body font-medium">Offene Einladungen</h3>
              <ul className="flex flex-col gap-2" data-testid="invitation-list">
                {open.map((i) => (
                  <li
                    key={i.id}
                    data-testid={`invitation-${i.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
                  >
                    <div>
                      <p className="font-medium">{i.email ?? "Link ohne feste Adresse"}</p>
                      <p className="text-small text-muted">Gültig bis {formatDay(i.expiresAt)}</p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={revoke.isPending}
                      aria-label={`Einladung für ${i.email ?? "Link"} widerrufen`}
                      data-testid={`invitation-revoke-${i.id}`}
                      onClick={() =>
                        revoke.mutate(i.id, {
                          onError,
                          onSuccess: () => toast.success("Einladung widerrufen."),
                        })
                      }
                    >
                      <X aria-hidden="true" />
                      Widerrufen
                    </Button>
                  </li>
                ))}
                {open.length === 0 && (
                  <li className="text-small text-muted" data-testid="invitations-empty">
                    Keine offenen Einladungen.
                  </li>
                )}
              </ul>
            </div>
          </>
        )}
      </CardContent>

      <ConfirmDialog
        open={action !== null}
        onOpenChange={(o) => !o && setAction(null)}
        title={action?.kind === "remove" ? "Mitglied entfernen?" : "Inhaberschaft übertragen?"}
        description={
          action?.kind === "remove"
            ? `${action.member.displayName || action.member.email} verliert den Zugriff auf dieses Konto.`
            : `${action?.member.displayName || action?.member.email} wird Inhaber. Du wirst danach normales Mitglied und verlierst die Verwaltungsrechte.`
        }
        confirmLabel={action?.kind === "remove" ? "Entfernen" : "Übertragen"}
        destructive
        busy={remove.isPending || changeRole.isPending}
        testId="member-action-dialog"
        onConfirm={confirm}
      />
    </Card>
  );
}
