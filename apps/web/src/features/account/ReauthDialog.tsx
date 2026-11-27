import { MagicLinkBody, paths } from "@gng/api-contract";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Mail } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api";
import { getAuthClient, passkeySupported } from "@/lib/auth-client";
import { qk, useMe } from "@/lib/hooks";
import { resolveReauth, useReauthStore } from "@/lib/reauth";

/** Dialog „Bitte bestätige, dass du es bist“ (Passkey oder Magic Link). Wird von `AccountHost` eingebunden. */
export function ReauthDialog() {
  const open = useReauthStore((s) => s.open);
  const me = useMe();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkSent, setLinkSent] = useState(false);
  const canPasskey = passkeySupported();

  const close = (ok: boolean) => {
    setError(null);
    setLinkSent(false);
    setBusy(false);
    resolveReauth(ok);
  };

  const withPasskey = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await getAuthClient().signIn.passkey();
      if (r?.error) throw new Error(r.error.message ?? "Die Bestätigung hat nicht geklappt.");
      await qc.invalidateQueries({ queryKey: qk.me });
      close(true);
    } catch (e) {
      setBusy(false);
      setError(errorMessage(e));
    }
  };

  const withMagicLink = async () => {
    const email = me.data?.email;
    const parsed = MagicLinkBody.safeParse({ email });
    if (!parsed.success) return;
    setBusy(true);
    setError(null);
    try {
      await api(paths.auth.magicLink, {
        method: "POST",
        body: { email: parsed.data.email, callbackURL: `${window.location.origin}/settings` },
      });
      setLinkSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
      <DialogContent data-testid="reauth-dialog">
        <DialogHeader>
          <DialogTitle>Bitte bestätige, dass du es bist</DialogTitle>
          <DialogDescription>
            Für diese Aktion muss deine Anmeldung ganz frisch sein. Das dauert nur einen Moment.
          </DialogDescription>
        </DialogHeader>

        {linkSent ? (
          <p role="status" data-testid="reauth-link-sent">
            Wir haben dir einen Link an <strong>{me.data?.email}</strong> geschickt. Öffne ihn auf
            diesem Gerät und starte die Aktion danach noch einmal.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {canPasskey && (
              <Button
                disabled={busy}
                onClick={() => void withPasskey()}
                data-testid="reauth-passkey"
              >
                <KeyRound aria-hidden="true" />
                Mit Passkey bestätigen
              </Button>
            )}
            <Button
              variant={canPasskey ? "outline" : "default"}
              disabled={busy}
              onClick={() => void withMagicLink()}
              data-testid="reauth-magic-link"
            >
              <Mail aria-hidden="true" />
              Link per E-Mail schicken
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" data-testid="reauth-error" className="text-small text-danger">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
