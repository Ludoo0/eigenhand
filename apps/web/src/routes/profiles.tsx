import { Link, useNavigate } from "@tanstack/react-router";
import { UserPlus } from "lucide-react";
import { CardSkeletons, EmptyState, ErrorState, PageHeader } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useProfiles } from "@/lib/hooks";

export function ProfilesPage() {
  const navigate = useNavigate();
  const profiles = useProfiles();
  const addProfile = () => void navigate({ to: "/onboarding" });

  return (
    <section data-testid="page-profiles" className="mx-auto w-full max-w-5xl p-6">
      <PageHeader
        title="Profile"
        actions={
          <Button onClick={addProfile} data-testid="new-profile">
            <UserPlus aria-hidden="true" />
            Neues Profil
          </Button>
        }
      />
      {profiles.isPending ? (
        <CardSkeletons />
      ) : profiles.isError ? (
        <ErrorState error={profiles.error} onRetry={() => void profiles.refetch()} />
      ) : profiles.data.length === 0 ? (
        <EmptyState
          testId="profiles-empty"
          title="Noch kein Profil"
          description="Ein Profil ist eine Handschrift. Lege eines an und schreibe ein paar Proben."
          action={<Button onClick={addProfile}>Profil anlegen</Button>}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="profile-list">
          {profiles.data.map((p) => (
            <li key={p.id}>
              <Card className="relative h-full transition-shadow hover:shadow-md">
                <CardContent className="flex items-center gap-4 pt-6">
                  <span
                    aria-hidden="true"
                    className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-h2 text-accent"
                  >
                    {p.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <Link
                      to="/profiles/$id"
                      params={{ id: p.id }}
                      data-testid={`profile-${p.id}`}
                      className="text-h2 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      {p.displayName}
                    </Link>
                    <p className="text-small text-muted">
                      {p.gradeLevel ? `Klasse ${p.gradeLevel} · ` : ""}
                      {p.activeLibraryId ? "Handschrift bereit" : "Noch keine Proben"}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
