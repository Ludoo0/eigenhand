import { Navigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { ErrorState, Skeleton } from "@/components/states";
import { useWorksheet, useWorksheetFields } from "@/features/worksheet/api";
import { WorksheetEditor } from "@/features/worksheet/WorksheetEditor";
import { useDocument } from "@/lib/hooks";

const Loading = () => (
  <div data-testid="loading" className="grid gap-4 p-4 md:grid-cols-[3fr_1fr]">
    <Skeleton className="h-96" />
    <Skeleton className="h-96" />
  </div>
);

/** Arbeitsblatt-Modus: lädt Dokument, Arbeitsblatt und Felder, dann der Editor. */
export function DocumentWorksheetPage() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  const doc = useDocument(id);
  const [reloadKey, setReloadKey] = useState(0);
  const first = doc.data?.pages.find((p) => p.background.kind === "worksheet");
  const worksheetId = first?.background.kind === "worksheet" ? first.background.worksheetId : "";
  const ws = useWorksheet(worksheetId);
  const fields = useWorksheetFields(worksheetId, worksheetId !== "");

  if (doc.isError)
    return (
      <div className="p-6">
        <ErrorState error={doc.error} onRetry={() => void doc.refetch()} />
      </div>
    );
  if (doc.isPending) return <Loading />;
  // Papier-Dokument: normaler Editor
  if (!worksheetId) return <Navigate to="/documents/$id" params={{ id }} replace />;
  if (ws.isError || fields.isError)
    return (
      <div className="p-6">
        <ErrorState
          error={ws.error ?? fields.error}
          onRetry={() => {
            void ws.refetch();
            void fields.refetch();
          }}
        />
      </div>
    );
  if (!ws.data || !fields.data || !doc.data) return <Loading />;
  return (
    <WorksheetEditor
      key={`${doc.data.id}:${reloadKey}`}
      doc={doc.data}
      worksheet={ws.data}
      initialFields={fields.data}
      onReload={async () => {
        await doc.refetch();
        setReloadKey((k) => k + 1);
      }}
    />
  );
}
