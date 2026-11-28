import { MagicLinkBody, paths } from "@gng/api-contract";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { KeyRound, MailCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useInvitationInfo } from "@/features/account/hooks";
import {
  clearPendingInvite,
  normalizeCodeInput,
  readPendingInvite,
} from "@/features/account/logic";
import { PasskeyLoginButton } from "@/features/account/PasskeyLoginButton";
import { api, errorMessage, isApiError } from "@/lib/api";
import { qk } from "@/lib/hooks";

/** `?code=` aus dem Anmelde-Link (Admin erzeugt Code + Link, z. B. bei verlorenem Gerät). */
const codeFromUrl = (): string => {
  try {
    return new URLSearchParams(window.location.search).get("code") ?? "";
  } catch {
    return "";
  }
};

export function LoginPage() {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [code, setCode] = useState(codeFromUrl);
  const [showCode, setShowCode] = useState(() => codeFromUrl() !== "");
  const [codeError, setCodeError] = useState<string | null>(null);

  // Einladungslink (Token aus /invitations/<token>): Adresse vorgeben, Ungültiges verwerfen.
  const [pending] = useState(readPendingInvite);
  const info = useInvitationInfo(pending);
  const invite = info.data ?? null;
  const inviteGone = pending !== null && info.isSuccess && info.data === null;
  useEffect(() => {
    if (inviteGone) clearPendingInvite();
  }, [inviteGone]);
  useEffect(() => {
    if (invite?.email) setEmail(invite.email);
  }, [invite?.email]);

  const send = useMutation({
    mutationFn: (address: string) =>
      api(paths.auth.magicLink, {
        method: "POST",
        body: {
          email: address,
          callbackURL: `${window.location.origin}/auth/callback`,
          ...(pending && invite ? { metadata: { invite: pending } } : {}),
        },
      }),
    onSuccess: (_d, address) => setSentTo(address),
  });

  const redeem = useMutation({
    mutationFn: (value: string) =>
      api(paths.auth.loginCodeRedeem, { method: "POST", body: { code: value } }),
    // Die Shell leitet nach dem Laden von Me von /login weg.
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.me }),
    onError: (e) =>
      setCodeError(
        isApiError(e) && e.status === 429
          ? errorMessage(e)
          : "Der Code ist ungültig oder abgelaufen.",
      ),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = MagicLinkBody.safeParse({ email: email.trim() });
    if (!parsed.success) {
      setLocalError("Bitte gib eine gültige E-Mail-Adresse ein.");
      return;
    }
    setLocalError(null);
    send.mutate(parsed.data.email);
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    const value = normalizeCodeInput(code);
    if (value.length < 6) {
      setCodeError("Bitte gib den Code vollständig ein.");
      return;
    }
    setCodeError(null);
    redeem.mutate(value);
  };

  const error = localError ?? (send.isError ? errorMessage(send.error) : null);
  const emailLocked = Boolean(invite?.email);

  return (
    <section
      data-testid="page-login"
      className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 p-6"
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <Logo className="mb-2 text-3xl" />
        <h1 className="text-display">Anmelden</h1>
        <p className="text-muted">
          Wir schicken dir einen Link per E-Mail. Ein Passwort brauchst du nicht.
        </p>
      </div>

      {invite && (
        <p
          role="note"
          data-testid="login-invite-hint"
          className="rounded-md bg-accent/10 px-3 py-2 text-small"
        >
          Du wurdest eingeladen
          {invite.kind === "member" && invite.accountName
            ? ` (Konto „${invite.accountName}“)`
            : " (neues eigenes Konto)"}
          . Melde dich an, danach kannst du die Einladung annehmen.
        </p>
      )}
      {inviteGone && (
        <p
          role="note"
          data-testid="login-invite-invalid"
          className="rounded-md bg-warning/15 px-3 py-2 text-small"
        >
          Diese Einladung ist ungültig, abgelaufen oder schon verbraucht.
        </p>
      )}

      {sentTo ? (
        <div
          role="status"
          data-testid="login-sent"
          className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface p-6 text-center shadow-sm"
        >
          <MailCheck className="size-8 text-success" aria-hidden="true" />
          <p>
            Falls für <strong>{sentTo}</strong> ein Konto oder eine Einladung besteht, ist ein Link
            unterwegs. Öffne ihn auf diesem Gerät.
          </p>
          <p className="text-small text-muted">
            Die Anmeldung ist nur mit Einladung möglich. Frage sonst den Betreiber nach einem
            Einladungslink.
          </p>
          <Button variant="ghost" onClick={() => setSentTo(null)} data-testid="login-again">
            Andere Adresse verwenden
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="login-form">
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">E-Mail-Adresse</Label>
            <Input
              id="email"
              data-testid="login-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="du@example.org"
              value={email}
              readOnly={emailLocked}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "login-error" : undefined}
            />
            {error && (
              <p
                id="login-error"
                role="alert"
                data-testid="login-error"
                className="text-small text-danger"
              >
                {error}
              </p>
            )}
          </div>
          <Button type="submit" disabled={send.isPending} data-testid="login-submit">
            {send.isPending ? "Sende …" : "Link senden"}
          </Button>
        </form>
      )}

      {!sentTo && <PasskeyLoginButton />}

      {!sentTo &&
        (showCode ? (
          <form
            onSubmit={submitCode}
            noValidate
            className="flex flex-col gap-2 rounded-lg border border-border p-4"
            data-testid="login-code-form"
          >
            <Label htmlFor="login-code">Einmal-Code</Label>
            <p className="text-small text-muted">
              Den Code bekommst du vom Betreiber, z. B. wenn du dein Gerät verloren hast. Er gilt 15
              Minuten.
            </p>
            <Input
              id="login-code"
              data-testid="login-code-input"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCD-EFGH"
              className="font-mono tracking-widest"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={codeError ? true : undefined}
            />
            {codeError && (
              <p role="alert" data-testid="login-code-error" className="text-small text-danger">
                {codeError}
              </p>
            )}
            <Button type="submit" disabled={redeem.isPending} data-testid="login-code-submit">
              {redeem.isPending ? "Prüfe …" : "Mit Code anmelden"}
            </Button>
          </form>
        ) : (
          <Button variant="ghost" onClick={() => setShowCode(true)} data-testid="login-code-open">
            <KeyRound aria-hidden="true" />
            Code eingeben
          </Button>
        ))}

      <p className="text-center text-small text-muted">
        <Link
          to={"/privacy" as "/"}
          data-testid="login-privacy"
          className="underline underline-offset-2"
        >
          Datenschutzinfo und Nutzungsregeln
        </Link>
      </p>
    </section>
  );
}
