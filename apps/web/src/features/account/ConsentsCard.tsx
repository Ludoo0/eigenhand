import type { ConsentVersion } from "@gng/api-contract";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentConsents, useSetConsent } from "@/features/account/hooks";
import { CONSENT_LABEL, consentGranted } from "@/features/account/logic";
import { tx } from "@/i18n";
import { errorMessage } from "@/lib/api";
import { useMe, useProfiles } from "@/lib/hooks";

/** Einwilligungen ansehen, erteilen und widerrufen (REQ-ACC-030 ff.). Widerruf verlangt frische Anmeldung. */
export function ConsentsCard() {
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
          toast.success(granted ? tx.account.consentGiven : tx.account.consentWithdrawn),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  return (
    <Card data-testid="consents-card">
      <CardHeader>
        <CardTitle className="text-h2">{tx.account.consents}</CardTitle>
        <CardDescription>
          {tx.account.consentsHint}{" "}
          <Link to={"/privacy" as "/"} className="underline underline-offset-2">
            {tx.account.readPrivacy}
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3" data-testid="consent-list">
          {consents.data.map((c) => {
            const label = CONSENT_LABEL[c.kind];
            return (
              <li key={c.kind} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{label.title}</p>
                    <p className="text-small text-muted">
                      {label.text} {tx.account.versionLabel} {c.version}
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
                        {c.granted ? tx.account.given : tx.account.notGiven}
                      </span>
                      <ConsentToggle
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
                              {granted ? tx.account.given : tx.account.notGiven}
                            </span>
                            <ConsentToggle
                              pending={set.isPending}
                              onChange={change}
                              c={c}
                              granted={granted}
                              profileId={p.id}
                              label={tx.account.consentFor(label.title, p.displayName)}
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
  pending: boolean;
  onChange: (c: ConsentItem, granted: boolean, profileId?: string) => void;
}

function ConsentToggle({ c, granted, profileId, label, pending, onChange }: ToggleProps) {
  if (granted && c.required)
    return <span className="text-small text-muted">{tx.account.required}</span>;
  return (
    <Button
      variant={granted ? "outline" : "default"}
      size="sm"
      disabled={pending}
      aria-label={`${label}: ${granted ? "widerrufen" : "erteilen"}`}
      data-testid={`consent-${c.kind}${profileId ? `-${profileId}` : ""}-${granted ? "revoke" : "grant"}`}
      onClick={() => onChange(c, !granted, profileId)}
    >
      {granted ? tx.account.withdraw : tx.account.give}
    </Button>
  );
}
