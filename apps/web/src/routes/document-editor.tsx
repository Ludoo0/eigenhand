import { Navigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { ErrorState, Skeleton } from "@/components/states";
import { Editor } from "@/features/editor/Editor";
import { useDocument } from "@/lib/hooks";

export function DocumentEditorPage() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  const q = useDocument(id);
  const [reloadKey, setReloadKey] = useState(0);

  if (q.isPending) {
    return (
      <div data-testid="loading" className="grid gap-4 p-4 md:grid-cols-[2fr_3fr]">
        <Skeleton className="h-96" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (q.isError || !q.data) {
    return (
      <div className="p-6">
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  }
  // Arbeitsblatt-Dokumente öffnen im Arbeitsblatt-Modus
  if (q.data.pages[0]?.background.kind === "worksheet")
    return <Navigate to="/documents/$id/worksheet" params={{ id: q.data.id }} replace />;
  return (
    <Editor
      // Nach „Neu laden“ mit frischen Daten neu aufbauen; bei jedem anderen Speichern bleibt der Zustand.
      key={`${q.data.id}:${reloadKey}`}
      doc={q.data}
      onReload={async () => {
        await q.refetch();
        setReloadKey((k) => k + 1);
      }}
    />
  );
}
