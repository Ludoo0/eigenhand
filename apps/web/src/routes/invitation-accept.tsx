import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { KeyRound, MailCheck } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useAcceptInvitation,
  useInvitationEmailCode,
  useInvitationInfo,
  useInvitationRegister,
} from "@/features/account/hooks";
import {
  buildRegisterBody,
  canSendCode,
  canSubmitInvite,
  codeSentForCurrentEmail,
  type InviteFormState,
  normalizeEmail,
  resendSecondsLeft,
} from "@/features/account/invite-form";
import { clearPendingInvite, readPendingInvite } from "@/features/account/logic";
import { errorMessage, isApiError } from "@/lib/api";
import { getAuthClient, passkeySupported } from "@/lib/auth-client";
import { qk, useMe } from "@/lib/hooks";

const SECTION = "mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 p-6";

type Phase = "passkey-step" | "passkey-failed";

/** Legt einen Passkey an; better-auth meldet Fehler als `{ error }` statt zu werfen. */
async function addPasskey(): Promise<void> {
  const r = await getAuthClient().passkey.addPasskey({});
  if (r?.error) throw new Error(r.error.message ?? "Der Passkey konnte nicht angelegt werden.");
}

/**
 * Einladungslink (`/invitations/<token>`, ADR-0024): Formular, das den Zugang direkt anlegt und danach
 * den Passkey-Dialog öffnet. Ohne Passkey-Unterstützung bleibt der Weg über den E-Mail-Link.
 */
export function InvitationAcceptPage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const info = useInvitationInfo(token);
  const me = useMe();
  const [phase, setPhase] = useState<Phase | null>(null);
  const pending = useState(readPendingInvite)[0];

  if (phase === "passkey-step") return <PasskeyStep onFailed={() => setPhase("passkey-failed")} />;
  if (phase === "passkey-failed") return <PasskeyFailed />;
  if (info.isPending || me.isPending)
    return (
      <section data-testid="page-invitation" className={SECTION}>
        <p className="text-muted" role="status">
          Einen Moment …
        </p>
      </section>
    );
  if (info.isError)
    return (
      <Shell>
        <p role="alert" data-testid="invitation-error" className="text-danger">
          {errorMessage(info.error)}
        </p>
      </Shell>
    );
  if (info.data === null)
    return (
      <Shell>
        <h1 className="text-h1">Einladung ungültig</h1>
        <p role="alert" data-testid="invitation-error" className="text-danger">
          Diese Einladung ist ungültig oder abgelaufen. Bitte frage nach einer neuen.
        </p>
        <Button asChild variant="ghost" data-testid="invitation-dismiss">
          <Link to="/" onClick={clearPendingInvite}>
            Zur Startseite
          </Link>
        </Button>
      </Shell>
    );

  if (me.data)
    // Zurück vom E-Mail-Link (Fallback-Weg): Einladung mit der bestehenden Anmeldung annehmen.
    return pending === token ? (
      <AcceptWhenSignedIn token={token} />
    ) : (
      <Shell>
        <h1 className="text-h1" data-testid="invite-signed-in">
          Du bist schon angemeldet
        </h1>
        <p className="text-muted">Mit dieser Einladung musst du nichts mehr tun.</p>
        <Button asChild data-testid="invitation-continue">
          <Link to="/">Zur Startseite</Link>
        </Button>
      </Shell>
    );

  return (
    <InviteForm
      token={token}
      email={info.data.email}
      emailLocked={info.data.emailLocked}
      onRegistered={() => setPhase("passkey-step")}
    />
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section data-testid="page-invitation" className={`${SECTION} text-center`}>
      <MailCheck className="mx-auto size-8 text-accent" aria-hidden="true" />
      {children}
    </section>
  );
}

/** Bisheriger Weg: angemeldet über den E-Mail-Link, Einladung per `POST /invitations/:token/accept`. */
function AcceptWhenSignedIn({ token }: { token: string }) {
  const navigate = useNavigate();
  const accept = useAcceptInvitation();

  useEffect(() => {
    if (!accept.isSuccess) return;
    const t = setTimeout(() => void navigate({ to: "/" }), 2500);
    return () => clearTimeout(t);
  }, [accept.isSuccess, navigate]);

  if (accept.isSuccess)
    return (
      <Shell>
        <h1 className="text-h1" data-testid="invitation-success">
          Dein Zugang ist angelegt
        </h1>
        <p className="text-muted">Du kannst jetzt eigene Profile anlegen und loslegen.</p>
        <Button asChild data-testid="invitation-continue">
          <Link to="/">Weiter</Link>
        </Button>
      </Shell>
    );

  return (
    <Shell>
      <h1 className="text-h1">Du wurdest eingeladen</h1>
      <p className="text-muted" data-testid="invitation-kind">
        Mit der Annahme bekommst du deinen eigenen Zugang.
      </p>
      {accept.isError && (
        <p role="alert" data-testid="invitation-error" className="text-danger">
          {errorMessage(accept.error)}
        </p>
      )}
      <Button
        disabled={accept.isPending || accept.isError}
        data-testid="invitation-accept"
        onClick={() =>
          accept.mutate(token, {
            onSuccess: () => clearPendingInvite(),
            onError: (e) => {
              if (isApiError(e) && e.status === 404) clearPendingInvite();
            },
          })
        }
      >
        {accept.isPending ? "Einen Moment …" : "Einladung annehmen"}
      </Button>
      {accept.isError && (
        <Button
          variant="ghost"
          data-testid="invitation-dismiss"
          onClick={() => {
            clearPendingInvite();
            void navigate({ to: "/" });
          }}
        >
          Zur Startseite
        </Button>
      )}
    </Shell>
  );
}

/** Zweiter Schritt nach `register`: der Klick ruft `addPasskey` ohne vorherige eigene Awaits auf. */
function PasskeyStep({ onFailed }: { onFailed: () => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const create = () => {
    setBusy(true);
    addPasskey().then(
      () => {
        toast.success("Passkey angelegt");
        void navigate({ to: "/" });
      },
      () => onFailed(),
    );
  };
  return (
    <Shell>
      <h1 className="text-h1">Letzter Schritt: Passkey anlegen</h1>
      <p data-testid="invite-passkey-step">
        Dein Zugang ist angelegt. Mit einem Passkey meldest du dich künftig per Face ID, Touch ID
        oder Gerätecode an.
      </p>
      <Button size="lg" disabled={busy} onClick={create} data-testid="invite-passkey-create">
        <KeyRound aria-hidden="true" />
        {busy ? "Einen Moment …" : "Passkey anlegen"}
      </Button>
      <Button
        size="lg"
        variant="ghost"
        data-testid="invite-passkey-later"
        onClick={() => void navigate({ to: "/" })}
      >
        Später in den Einstellungen
      </Button>
    </Shell>
  );
}

/** Der Zugang existiert und ist angemeldet, aber der Passkey kam nicht zustande. */
function PasskeyFailed() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errRef.current?.focus();
  }, [error]);

  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      await addPasskey();
      toast.success("Passkey angelegt");
      await navigate({ to: "/" });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <h1 className="text-h1">Fast geschafft</h1>
      <p data-testid="invite-passkey-failed">
        Dein Zugang ist angelegt und du bist angemeldet. Der Passkey hat nicht geklappt.
      </p>
      {error && (
        <p
          ref={errRef}
          tabIndex={-1}
          role="alert"
          data-testid="invite-error"
          className="text-danger outline-none"
        >
          {error}
        </p>
      )}
      <Button
        size="lg"
        disabled={busy}
        onClick={() => void retry()}
        data-testid="invite-passkey-retry"
      >
        <KeyRound aria-hidden="true" />
        {busy ? "Einen Moment …" : "Nochmal versuchen"}
      </Button>
      <Button
        size="lg"
        variant="ghost"
        data-testid="invite-passkey-later"
        onClick={() => void navigate({ to: "/" })}
      >
        Später in den Einstellungen
      </Button>
    </Shell>
  );
}

function Check({
  id,
  testId,
  checked,
  onChange,
  children,
}: {
  id: string;
  testId: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-6 shrink-0 accent-[var(--color-accent,currentColor)]"
      />
      {/* block statt flex (shadcn-Label): sonst zerfällt der Satz mit Link in Spalten. */}
      <Label htmlFor={id} className="block min-h-6 text-body font-normal leading-6">
        {children}
      </Label>
    </div>
  );
}

function InviteForm({
  token,
  email: invitedEmail,
  emailLocked,
  onRegistered,
}: {
  token: string;
  email: string | null;
  emailLocked: boolean;
  onRegistered: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const ids = useId();
  const supported = passkeySupported();
  const sendCode = useInvitationEmailCode();
  const register = useInvitationRegister();

  const [email, setEmail] = useState(invitedEmail ?? "");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [adult, setAdult] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alreadyMember, setAlreadyMember] = useState(false);
  const [busy, setBusy] = useState(false);
  const errRef = useRef<HTMLDivElement>(null);

  const state: InviteFormState = {
    emailLocked,
    email,
    codeSentTo,
    code,
    acceptTerms,
    acceptPrivacy,
    adult,
  };
  const codeSent = codeSentForCurrentEmail(state);
  const wait = resendSecondsLeft(sentAt, now);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [wait]);

  useEffect(() => {
    if (error) errRef.current?.focus();
  }, [error]);

  const fail = (e: unknown) => {
    setAlreadyMember(isApiError(e) && e.problem?.code === "invitation.already_member");
    setError(
      isApiError(e) && e.problem?.code === "invitation.already_member"
        ? "Für diese Adresse gibt es schon einen Zugang. Melde dich an."
        : errorMessage(e),
    );
  };

  const onEmailChange = (v: string) => {
    setEmail(v);
    // Andere Adresse: Code-Zustand zurücksetzen.
    if (codeSentTo !== null && codeSentTo !== normalizeEmail(v)) setCode("");
    setError(null);
  };

  const send = async () => {
    setError(null);
    setAlreadyMember(false);
    try {
      await sendCode.mutateAsync({ token, email: email.trim() });
      setCodeSentTo(normalizeEmail(email));
      setCode("");
      const t = Date.now();
      setSentAt(t);
      setNow(t);
    } catch (e) {
      fail(e);
    }
  };

  const submit = async () => {
    if (!canSubmitInvite(state) || busy) return;
    setBusy(true);
    setError(null);
    setAlreadyMember(false);
    try {
      await register.mutateAsync(buildRegisterBody(token, name, state));
    } catch (e) {
      fail(e);
      setBusy(false);
      return;
    }
    // Zugang und Session existieren jetzt; der Token ist verbraucht.
    clearPendingInvite();
    void qc.invalidateQueries({ queryKey: qk.me });
    // Der Passkey-Dialog öffnet erst im nächsten Schritt per eigenem Klick (Safari verlangt eine frische Geste).
    onRegistered();
  };

  const emailId = `${ids}-email`;
  const codeId = `${ids}-code`;
  const nameId = `${ids}-name`;

  return (
    <section data-testid="page-invitation" className={SECTION}>
      <MailCheck className="size-8 text-accent" aria-hidden="true" />
      <h1 className="text-h1">Willkommen bei Eigenhand – lege deinen Zugang an</h1>

      <form
        data-testid="invite-form"
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={emailId}>E-Mail-Adresse</Label>
          <Input
            id={emailId}
            data-testid="invite-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            readOnly={emailLocked}
            disabled={emailLocked || busy}
            onChange={(e) => onEmailChange(e.target.value)}
          />
          {emailLocked ? (
            <p className="text-small text-muted">Die Einladung gilt für diese Adresse.</p>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="lg"
              data-testid="invite-send-code"
              disabled={!canSendCode(state) || sendCode.isPending || busy || (codeSent && wait > 0)}
              onClick={() => void send()}
            >
              {sendCode.isPending
                ? "Sende …"
                : codeSent
                  ? wait > 0
                    ? `Code erneut senden (${wait} s)`
                    : "Code erneut senden"
                  : "Code senden"}
            </Button>
          )}
        </div>

        {!emailLocked && codeSent && (
          <div className="flex flex-col gap-2">
            <p role="status" data-testid="invite-code-sent" className="text-small">
              Wir haben dir einen Code an {codeSentTo} geschickt (10 Minuten gültig). Er kann im
              Spam-Ordner liegen.
            </p>
            <Label htmlFor={codeId}>Code aus der E-Mail</Label>
            <Input
              id={codeId}
              data-testid="invite-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]*"
              value={code}
              disabled={busy}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="tracking-widest"
            />
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor={nameId}>Name (optional)</Label>
          <Input
            id={nameId}
            data-testid="invite-name"
            autoComplete="name"
            maxLength={60}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <fieldset className="flex flex-col gap-3" disabled={busy}>
          <legend className="sr-only">Zustimmungen</legend>
          <Check
            id={`${ids}-terms`}
            testId="invite-accept-terms"
            checked={acceptTerms}
            onChange={setAcceptTerms}
          >
            Ich habe die{" "}
            <Link to={"/privacy" as "/"} target="_blank" className="underline underline-offset-2">
              Nutzungsregeln
            </Link>{" "}
            gelesen und stimme ihnen zu.
          </Check>
          <Check
            id={`${ids}-privacy`}
            testId="invite-accept-privacy"
            checked={acceptPrivacy}
            onChange={setAcceptPrivacy}
          >
            Ich habe die{" "}
            <Link to={"/privacy" as "/"} target="_blank" className="underline underline-offset-2">
              Datenschutzinfo
            </Link>{" "}
            gelesen und bin einverstanden.
          </Check>
          <Check id={`${ids}-adult`} testId="invite-adult" checked={adult} onChange={setAdult}>
            Ich bin mindestens 18 Jahre alt.
          </Check>
        </fieldset>

        {error && (
          <div
            ref={errRef}
            tabIndex={-1}
            role="alert"
            data-testid="invite-error"
            className="text-danger outline-none"
          >
            <p>{error}</p>
            {alreadyMember && (
              <Link to="/login" className="underline underline-offset-2">
                Zur Anmeldung
              </Link>
            )}
          </div>
        )}

        {supported ? (
          <Button
            type="submit"
            size="lg"
            data-testid="invite-submit"
            disabled={!canSubmitInvite(state) || busy}
          >
            <KeyRound aria-hidden="true" />
            {busy ? "Einen Moment …" : "Zugang anlegen"}
          </Button>
        ) : (
          <div className="flex flex-col gap-3" data-testid="invite-unsupported">
            <p className="text-small text-muted">
              Dieses Gerät oder diese Verbindung unterstützt keine Passkeys (sie brauchen HTTPS und
              einen aktuellen Browser). Du kannst stattdessen per E-Mail-Link fortfahren.
            </p>
            <Button asChild size="lg" variant="secondary" data-testid="invite-fallback-email">
              <Link to="/login">Per E-Mail-Link fortfahren</Link>
            </Button>
          </div>
        )}
      </form>
      <p className="text-small text-muted">
        Du bekommst nach dem Anlegen einen Passkey: Anmelden geht dann per Fingerabdruck,
        Gesichtserkennung oder Gerätecode.
      </p>
    </section>
  );
}
