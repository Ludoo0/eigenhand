import { MagicLinkBody, paths } from "@gng/api-contract";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { KeyRound, MailCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { ImprintLink } from "@/components/ImprintLink";
import { LanguageSwitch } from "@/components/LanguageSwitch";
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
import { tx } from "@/i18n";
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
      setCodeError(isApiError(e) && e.status === 429 ? errorMessage(e) : tx.auth.codeInvalid),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = MagicLinkBody.safeParse({ email: email.trim() });
    if (!parsed.success) {
      setLocalError(tx.common.emailInvalid);
      return;
    }
    setLocalError(null);
    send.mutate(parsed.data.email);
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    const value = normalizeCodeInput(code);
    if (value.length < 6) {
      setCodeError(tx.auth.codeIncomplete);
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
        <h1 className="text-display">{tx.common.signIn}</h1>
        <p className="text-muted">{tx.auth.signInHint}</p>
      </div>

      {invite && (
        <p
          role="note"
          data-testid="login-invite-hint"
          className="rounded-md bg-accent/10 px-3 py-2 text-small"
        >
          {tx.auth.invitedSignIn}
        </p>
      )}
      {inviteGone && (
        <p
          role="note"
          data-testid="login-invite-invalid"
          className="rounded-md bg-warning/15 px-3 py-2 text-small"
        >
          {tx.auth.invitationGone}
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
            {tx.auth.ifFor} <strong>{sentTo}</strong> {tx.auth.linkOnWay}
          </p>
          <p className="text-small text-muted">{tx.auth.inviteOnly}</p>
          <Button variant="ghost" onClick={() => setSentTo(null)} data-testid="login-again">
            {tx.auth.useOtherAddress}
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="login-form">
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">{tx.common.email}</Label>
            <Input
              id="email"
              data-testid="login-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={tx.auth.emailPlaceholder}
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
            {send.isPending ? tx.common.sending : tx.auth.sendLink}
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
            <Label htmlFor="login-code">{tx.auth.oneTimeCode}</Label>
            <p className="text-small text-muted">{tx.auth.oneTimeCodeHint}</p>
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
              {redeem.isPending ? tx.auth.checking : tx.auth.signInWithCode}
            </Button>
          </form>
        ) : (
          <Button variant="ghost" onClick={() => setShowCode(true)} data-testid="login-code-open">
            <KeyRound aria-hidden="true" />
            {tx.auth.enterCode}
          </Button>
        ))}

      <p className="flex flex-wrap items-center justify-center gap-x-5 text-center text-small text-muted">
        <Link
          to={"/privacy" as "/"}
          data-testid="login-privacy"
          className="underline underline-offset-2"
        >
          {tx.common.privacyAndTerms}
        </Link>
        <ImprintLink testId="login-imprint" />
      </p>
      <LanguageSwitch className="justify-center" />
    </section>
  );
}
