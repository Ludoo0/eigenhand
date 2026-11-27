import { useParams } from "@tanstack/react-router";
import { PlaceholderPage } from "./placeholder";

export function DocumentWorksheetPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  return (
    <PlaceholderPage name="worksheet" title="Arbeitsblatt">
      <p className="text-muted">Dokument: {id}</p>
    </PlaceholderPage>
  );
}
