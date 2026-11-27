import { Link, useNavigate } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useCurrentConsents, useSetConsent } from "@/features/account/hooks";
import { CONSENT_LABEL, missingRequiredConsents } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { useMe } from "@/lib/hooks";

/** Ziel bei `consent.required`: erforderliche Einwilligungen (Nutzungsregeln, Datenschutz) erteilen. */
export function ConsentPage() {
  const me = useMe();
  const consents = useCurrentConsents();
  const set = useSetConsent();
  const navigate = useNavigate();
  const isOwner = me.data?.role === "owner";
  const missing = missingRequiredConsents(consents.data ?? []);

  const accept = async () => {
    try {
      for (const c of missing)
        await set.mutateAsync({ kind: c.kind, version: c.version, granted: true });
      toast.success("Danke!");
      await navigate({ to: "/" });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <section data-testid="page-consent" className="mx-auto flex w-full max-w-lg flex-col gap-5 p-6">
      <h1 className="flex items-center gap-2 text-h1">
        <ShieldCheck className="size-6 text-accent" aria-hidden="true" />
        Bevor es weitergeht
      </h1>
      {consents.isPending ? (
        <CardSkeletons count={1} />
      ) : consents.isError ? (
        <ErrorState error={consents.error} onRetry={() => void consents.refetch()} />
      ) : missing.length === 0 ? (
        <div className="flex flex-col gap-3" data-testid="consent-done">
          <p>Alles erledigt. Du kannst die App benutzen.</p>
          <Button asChild className="self-start">
            <Link to="/">Weiter</Link>
          </Button>
        </div>
      ) : (
        <>
          <p>Bitte bestätige die folgenden Punkte, damit du die App nutzen kannst.</p>
          <ul className="flex flex-col gap-2" data-testid="consent-missing">
            {missing.map((c) => (
              <li key={c.kind} className="rounded-md border border-border p-3">
                <p className="font-medium">{CONSENT_LABEL[c.kind].title}</p>
                <p className="text-small text-muted">{CONSENT_LABEL[c.kind].text}</p>
              </li>
            ))}
          </ul>
          <p className="text-small">
            <Link to={"/privacy" as "/"} className="underline underline-offset-2">
              Datenschutzinfo und Nutzungsregeln lesen
            </Link>
          </p>
          {isOwner ? (
            <Button
              disabled={set.isPending}
              onClick={() => void accept()}
              data-testid="consent-accept-all"
            >
              Gelesen und einverstanden
            </Button>
          ) : (
            <p role="status" data-testid="consent-owner-only" className="text-muted">
              Das bestätigt die Person, der das Konto gehört. Bitte sie, die App einmal zu öffnen.
            </p>
          )}
        </>
      )}
    </section>
  );
}
