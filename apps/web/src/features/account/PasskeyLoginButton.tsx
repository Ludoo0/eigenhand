import { useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getAuthClient, passkeySupported } from "@/lib/auth-client";
import { qk } from "@/lib/hooks";

/** „Mit Passkey anmelden“. Wird ohne Secure Context oder WebAuthn nicht angezeigt; Magic Link bleibt Fallback. */
export function PasskeyLoginButton() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!passkeySupported()) return null;

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await getAuthClient().signIn.passkey();
      if (r?.error) throw new Error(r.error.message ?? "Die Anmeldung hat nicht geklappt.");
      // Shell leitet nach erfolgreichem Laden von Me von /login weg.
      await qc.invalidateQueries({ queryKey: qk.me });
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? "Anmeldung mit Passkey nicht möglich. Nutze den Link per E-Mail."
          : "Anmeldung mit Passkey nicht möglich.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => void signIn()}
        data-testid="login-passkey"
      >
        <KeyRound aria-hidden="true" />
        {busy ? "Warte auf Gerät …" : "Mit Passkey anmelden"}
      </Button>
      {error && (
        <p role="alert" data-testid="login-passkey-error" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
