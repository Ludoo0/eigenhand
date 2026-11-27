import { MagicLinkBody, paths } from "@gng/api-contract";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { MailCheck, PenLine } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readPendingInvite } from "@/features/account/logic";
import { PasskeyLoginButton } from "@/features/account/PasskeyLoginButton";
import { api, errorMessage } from "@/lib/api";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: (address: string) =>
      api(paths.auth.magicLink, {
        method: "POST",
        body: { email: address, callbackURL: `${window.location.origin}/auth/callback` },
      }),
    onSuccess: (_d, address) => setSentTo(address),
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

  const error = localError ?? (send.isError ? errorMessage(send.error) : null);

  return (
    <section
      data-testid="page-login"
      className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 p-6"
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <PenLine className="size-8 text-accent" aria-hidden="true" />
        <h1 className="text-display">Anmelden</h1>
        <p className="text-muted">
          Wir schicken dir einen Link per E-Mail. Ein Passwort brauchst du nicht.
        </p>
      </div>

      {readPendingInvite() && (
        <p
          role="note"
          data-testid="login-invite-hint"
          className="rounded-md bg-accent/10 px-3 py-2 text-small"
        >
          Du wurdest eingeladen. Melde dich an, danach kannst du die Einladung annehmen.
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
            Wir haben dir einen Link an <strong>{sentTo}</strong> geschickt. Öffne ihn auf diesem
            Gerät.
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
