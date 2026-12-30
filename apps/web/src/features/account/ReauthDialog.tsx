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
import { tx } from "@/i18n";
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
      if (r?.error) throw new Error(r.error.message ?? tx.account.confirmFailed);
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
          <DialogTitle>{tx.account.reauthTitle}</DialogTitle>
          <DialogDescription>{tx.account.reauthText}</DialogDescription>
        </DialogHeader>

        {linkSent ? (
          <p role="status" data-testid="reauth-link-sent">
            {tx.account.reauthLinkOnWay} <strong>{me.data?.email}</strong>{" "}
            {tx.account.reauthLinkOpen}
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
                {tx.account.confirmWithPasskey}
              </Button>
            )}
            <Button
              variant={canPasskey ? "outline" : "default"}
              disabled={busy}
              onClick={() => void withMagicLink()}
              data-testid="reauth-magic-link"
            >
              <Mail aria-hidden="true" />
              {tx.account.sendEmailLink}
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
