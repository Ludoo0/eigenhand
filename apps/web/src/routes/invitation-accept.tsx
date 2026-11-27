import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAcceptInvitation } from "@/features/account/hooks";
import { clearPendingInvite } from "@/features/account/logic";
import { errorMessage, isApiError } from "@/lib/api";

/** Annahme eines Einladungslinks (`/invitations/<token>`). Ohne Anmeldung leitet die Shell zum Login. */
export function InvitationAcceptPage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const navigate = useNavigate();
  const accept = useAcceptInvitation();

  const submit = () =>
    accept.mutate(token, {
      onSuccess: () => {
        clearPendingInvite();
        void navigate({ to: "/" });
      },
      onError: (e) => {
        // Ungültige oder abgelaufene Links nicht erneut anbieten.
        if (isApiError(e) && e.status === 404) clearPendingInvite();
      },
    });

  return (
    <section
      data-testid="page-invitation"
      className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-5 p-6 text-center"
    >
      <MailCheck className="mx-auto size-8 text-accent" aria-hidden="true" />
      <h1 className="text-h1">Du wurdest eingeladen</h1>
      <p className="text-muted">
        Mit der Annahme gehörst du zu diesem Konto und siehst dessen Profile und Dokumente.
      </p>
      {accept.isError && (
        <p role="alert" data-testid="invitation-error" className="text-danger">
          {errorMessage(accept.error)}
        </p>
      )}
      <Button
        disabled={accept.isPending || accept.isError}
        onClick={submit}
        data-testid="invitation-accept"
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
      <p className="text-small text-muted">
        <Link to={"/privacy" as "/"} className="underline underline-offset-2">
          Datenschutzinfo und Nutzungsregeln
        </Link>
      </p>
    </section>
  );
}
