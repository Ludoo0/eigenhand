import { Link, useNavigate } from "@tanstack/react-router";
import { FilePlus2, FileText, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, EmptyState, ErrorState, PageHeader } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { WorksheetList } from "@/features/worksheet/WorksheetList";
import { errorMessage } from "@/lib/api";
import { useCreateDocument, useDeleteDocument, useDocuments, useProfiles } from "@/lib/hooks";

// Import-Ablauf (Entzerr-Editor, HEIC) erst bei Bedarf laden
const NewWorksheetFlow = lazy(() =>
  import("@/features/worksheet/NewWorksheetFlow").then((m) => ({ default: m.NewWorksheetFlow })),
);

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function HomePage() {
  const navigate = useNavigate();
  const profiles = useProfiles();
  const documents = useDocuments();
  const create = useCreateDocument();
  const remove = useDeleteDocument();
  const [flowOpen, setFlowOpen] = useState(false);

  // Erster Start: ohne Profil führt der Weg ins Onboarding.
  useEffect(() => {
    if (profiles.data && profiles.data.length === 0 && !profiles.isFetching)
      void navigate({ to: "/onboarding" });
  }, [profiles.data, profiles.isFetching, navigate]);

  const firstProfile = profiles.data?.[0];

  const newDocument = async () => {
    if (!firstProfile) return;
    try {
      const doc = await create.mutateAsync({
        profileId: firstProfile.id,
        background: { kind: "paper", paper: firstProfile.defaultPaper },
      });
      await navigate({ to: "/documents/$id", params: { id: doc.id } });
    } catch (e) {
      toast.error(errorMessage(e), {
        action: { label: "Erneut versuchen", onClick: () => void newDocument() },
      });
    }
  };

  const items = documents.data?.items ?? [];

  return (
    <section data-testid="page-home" className="mx-auto w-full max-w-5xl p-6">
      <PageHeader
        title="Dokumente"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => setFlowOpen(true)}
              disabled={!firstProfile}
              data-testid="new-worksheet"
            >
              <FileText aria-hidden="true" />
              Neues Arbeitsblatt
            </Button>
            <Button
              onClick={() => void newDocument()}
              disabled={!firstProfile || create.isPending}
              data-testid="new-document"
            >
              <FilePlus2 aria-hidden="true" />
              Neues Dokument
            </Button>
          </div>
        }
      />

      {documents.isPending || profiles.isPending ? (
        <CardSkeletons />
      ) : documents.isError ? (
        <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          testId="documents-empty"
          title="Noch keine Dokumente"
          description="Lege ein Dokument an, tippe einen Text und lass ihn in deiner Handschrift erscheinen."
          action={
            <Button onClick={() => void newDocument()} disabled={!firstProfile}>
              Erstes Dokument anlegen
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="document-list">
          {items.map((d) => (
            <li key={d.id}>
              <Card className="relative h-full transition-shadow hover:shadow-md">
                <CardContent className="flex h-full flex-col gap-1 pt-6">
                  <Link
                    to="/documents/$id"
                    params={{ id: d.id }}
                    data-testid={`document-${d.id}`}
                    className="text-h2 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {d.title || "Ohne Titel"}
                  </Link>
                  <p className="text-small text-muted">
                    {d.worksheetId && (
                      <span
                        data-testid={`document-worksheet-badge-${d.id}`}
                        className="mr-1 rounded bg-accent/15 px-1.5 py-0.5 text-accent"
                      >
                        Arbeitsblatt
                      </span>
                    )}
                    {d.pageCount} {d.pageCount === 1 ? "Seite" : "Seiten"} ·{" "}
                    {dateFmt.format(new Date(d.updatedAt))}
                  </p>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="relative z-10 mt-auto self-end"
                    aria-label={`„${d.title || "Ohne Titel"}“ löschen`}
                    data-testid={`document-delete-${d.id}`}
                    onClick={() => {
                      if (window.confirm("Dokument wirklich löschen?"))
                        remove.mutate(d.id, { onError: (e) => toast.error(errorMessage(e)) });
                    }}
                  >
                    <Trash2 className="text-danger" aria-hidden="true" />
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <WorksheetList />
      {flowOpen && firstProfile && (
        <Suspense fallback={null}>
          <NewWorksheetFlow profileId={firstProfile.id} onClose={() => setFlowOpen(false)} />
        </Suspense>
      )}
    </section>
  );
}
