import type { ConsentVersion } from "@gng/api-contract";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentConsents, useSetConsent } from "@/features/account/hooks";
import { CONSENT_LABEL, consentGranted } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { useMe, useProfiles } from "@/lib/hooks";

/** Einwilligungen ansehen, erteilen und widerrufen (REQ-ACC-030 ff.). Widerruf verlangt frische Anmeldung. */
export function ConsentsCard({ isOwner = true }: { isOwner?: boolean }) {
  // Rechtstexte bestätigt jede Person selbst; Profil-Einwilligungen verwaltet nur der Inhaber.
  const editable = true;
  const consents = useCurrentConsents();
  const profiles = useProfiles();
  const me = useMe();
  const set = useSetConsent();
  const statuses = me.data?.consents ?? [];

  if (consents.isPending) return <CardSkeletons count={1} />;
  if (consents.isError)
    return <ErrorState error={consents.error} onRetry={() => void consents.refetch()} />;

  const change = (kind: ConsentItem, granted: boolean, profileId?: string) =>
    set.mutate(
      { kind: kind.kind, version: kind.version, granted, ...(profileId ? { profileId } : {}) },
      {
        onSuccess: () =>
          toast.success(granted ? "Einwilligung erteilt." : "Einwilligung widerrufen."),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  return (
    <Card data-testid="consents-card">
      <CardHeader>
        <CardTitle className="text-h2">Einwilligungen</CardTitle>
        <CardDescription>
          Du bestimmst, was mit deinen Daten passiert. Das Widerrufen ist jederzeit möglich und
          verlangt eine kurze Bestätigung.{" "}
          <Link to={"/privacy" as "/"} className="underline underline-offset-2">
            Datenschutzinfo lesen
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3" data-testid="consent-list">
          {consents.data
            .filter((c) => isOwner || !c.perProfile)
            .map((c) => {
              const label = CONSENT_LABEL[c.kind];
              return (
                <li key={c.kind} className="rounded-md border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{label.title}</p>
                      <p className="text-small text-muted">
                        {label.text} · Version {c.version}
                      </p>
                    </div>
                    {!c.perProfile && (
                      <div className="flex items-center gap-3">
                        <span
                          data-testid={`consent-state-${c.kind}`}
                          className={
                            c.granted ? "text-small text-success" : "text-small text-warning"
                          }
                        >
                          {c.granted ? "Erteilt" : "Nicht erteilt"}
                        </span>
                        <ConsentToggle
                          editable={editable}
                          pending={set.isPending}
                          onChange={change}
                          c={c}
                          granted={c.granted}
                          label={label.title}
                        />
                      </div>
                    )}
                  </div>
                  {c.perProfile && (
                    <ul className="mt-2 flex flex-col gap-2">
                      {(profiles.data ?? []).map((p) => {
                        const granted = consentGranted(statuses, c.kind, p.id);
                        return (
                          <li
                            key={p.id}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>{p.displayName}</span>
                            <span className="flex items-center gap-3">
                              <span
                                data-testid={`consent-state-${c.kind}-${p.id}`}
                                className={
                                  granted ? "text-small text-success" : "text-small text-warning"
                                }
                              >
                                {granted ? "Erteilt" : "Nicht erteilt"}
                              </span>
                              <ConsentToggle
                                editable={editable}
                                pending={set.isPending}
                                onChange={change}
                                c={c}
                                granted={granted}
                                profileId={p.id}
                                label={`${label.title} für ${p.displayName}`}
                              />
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
        </ul>
      </CardContent>
    </Card>
  );
}

type ConsentItem = ConsentVersion;

interface ToggleProps {
  c: ConsentItem;
  granted: boolean;
  profileId?: string;
  label: string;
  editable: boolean;
  pending: boolean;
  onChange: (c: ConsentItem, granted: boolean, profileId?: string) => void;
}

function ConsentToggle({ c, granted, profileId, label, editable, pending, onChange }: ToggleProps) {
  if (!editable)
    return <span className="text-small text-muted">Nur das Kontoinhaber-Konto ändert das.</span>;
  if (granted && c.required) return <span className="text-small text-muted">Erforderlich</span>;
  return (
    <Button
      variant={granted ? "outline" : "default"}
      size="sm"
      disabled={pending}
      aria-label={`${label}: ${granted ? "widerrufen" : "erteilen"}`}
      data-testid={`consent-${c.kind}${profileId ? `-${profileId}` : ""}-${granted ? "revoke" : "grant"}`}
      onClick={() => onChange(c, !granted, profileId)}
    >
      {granted ? "Widerrufen" : "Erteilen"}
    </Button>
  );
}
