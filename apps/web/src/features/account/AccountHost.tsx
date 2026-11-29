import { ProblemCode } from "@gng/api-contract";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { useCancelDeletion, useDeletion } from "@/features/account/hooks";
import {
  daysLeft,
  formatDay,
  inviteTokenFromPath,
  readPendingInvite,
  savePendingInvite,
} from "@/features/account/logic";
import { ReauthDialog } from "@/features/account/ReauthDialog";
import { errorMessage } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { onApiProblem } from "@/lib/problem-bus";

/**
 * Einmal in der Shell eingebunden: Dialog für frische Authentifizierung, Weiterleitung bei
 * `consent.required`, Einladungslink über die Anmeldung hinweg merken und Banner bei laufender Kontolöschung.
 */
export function AccountHost() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const me = useMe();
  const signedIn = Boolean(me.data);

  useEffect(
    () =>
      onApiProblem((p) => {
        if (p.code === ProblemCode.consentRequired && window.location.pathname !== "/consent")
          void navigate({ to: "/consent" });
        if (p.code === ProblemCode.accountDisabled)
          toast.error("Dieses Konto ist gesperrt. Wende dich an den Betreiber.");
      }),
    [navigate],
  );

  // Einladungslink merken, bevor die Anmeldung ihn verdrängt; danach dorthin zurückführen.
  useEffect(() => {
    const token = inviteTokenFromPath(pathname);
    if (token) {
      // Nicht für Angemeldete (und nicht, solange unklar ist, ob jemand angemeldet ist): sonst führt der
      // gemerkte Token nach dem Anlegen des Zugangs (ADR-0024) wieder auf die Einladungsseite zurück.
      if (!signedIn && !me.isPending) savePendingInvite(token);
      return;
    }
    if (!signedIn) return;
    const pending = readPendingInvite();
    if (pending && (pathname === "/" || pathname === "/onboarding")) {
      void navigate({ to: "/invitations/$token", params: { token: pending } });
    }
  }, [pathname, signedIn, me.isPending, navigate]);

  return (
    <>
      <ReauthDialog />
      {signedIn && <DeletionBanner />}
    </>
  );
}

function DeletionBanner() {
  const deletion = useDeletion(true);
  const cancel = useCancelDeletion();
  const d = deletion.data;
  if (!d) return null;
  const days = daysLeft(d.effectiveAt);
  return (
    <div
      role="status"
      data-testid="deletion-banner"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-danger/15 px-4 py-2 text-small text-text"
    >
      <Trash2 className="size-4 text-danger" aria-hidden="true" />
      <span>
        Dein Konto wird am <strong>{formatDay(d.effectiveAt)}</strong> endgültig gelöscht (noch{" "}
        {days} {days === 1 ? "Tag" : "Tage"}).
      </span>
      <button
        type="button"
        data-testid="deletion-banner-cancel"
        disabled={cancel.isPending}
        onClick={() =>
          cancel.mutate(undefined, {
            onSuccess: () => {
              toast.success("Löschung abgebrochen.");
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
        className="inline-flex min-h-11 items-center underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Abbrechen
      </button>
      <Link
        to="/settings"
        className="inline-flex min-h-11 items-center underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Einstellungen
      </Link>
    </div>
  );
}
