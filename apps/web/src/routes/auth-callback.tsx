import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { afterSignIn } from "@/features/account/pending-connect";
import { tx } from "@/i18n";
import { qk, useMe } from "@/lib/hooks";

/** Rückkehrroute nach dem Magic Link: Sitzung prüfen, dann zur Startseite (oder zurück zur offenen Freigabe). */
export function AuthCallbackPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const me = useMe();

  // Beim Eintritt den (evtl. gecachten 401) Nutzer neu laden.
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: qk.me });
  }, [qc]);

  useEffect(() => {
    if (me.data) void navigate({ ...afterSignIn(), replace: true });
  }, [me.data, navigate]);

  const failed = !me.isFetching && me.data === null;

  return (
    <section
      data-testid="page-auth-callback"
      className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6 text-center"
    >
      {failed ? (
        <>
          <h1 className="text-h1">{tx.auth.linkExpired}</h1>
          <p className="text-muted">{tx.auth.requestNewLink}</p>
          <Button onClick={() => void navigate({ to: "/login" })} data-testid="callback-retry">
            {tx.auth.toSignIn}
          </Button>
        </>
      ) : (
        <div role="status" className="flex flex-col items-center gap-3">
          <Skeleton className="h-6 w-48" />
          <p className="text-muted">{tx.auth.signingYouIn}</p>
        </div>
      )}
    </section>
  );
}
