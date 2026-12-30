import { useParams, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { ErrorState, Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { setText } from "@/features/profiles/paper";
import { RecorderScreen } from "@/features/recorder/recorder-screen";
import { useRecorderSession } from "@/features/recorder/use-recorder-session";
import { tx } from "@/i18n";
import { useProfile, useSampleTemplates } from "@/lib/hooks";
import type { RecordSearch } from "@/router";

/** Nur interne Pfade zulassen (kein Open Redirect). */
const safeBack = (back: string | undefined, fallback: string): string =>
  back?.startsWith("/") && !back.startsWith("//") ? back : fallback;

export function ProfileRecordPage() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  const search = useSearch({ strict: false }) as RecordSearch;
  const setKey = search.set ?? "basis";
  // validateSearch der Route kennt `demo` nicht, daher direkt aus der URL lesen.
  const urlDemo = new URLSearchParams(window.location.search).get("demo") === "1";
  const [offline, setOffline] = useState(false);
  const demo = urlDemo || offline;

  const profile = useProfile(id);
  const templates = useSampleTemplates();
  const { state, retry } = useRecorderSession(id, setKey, demo);

  if (state.phase === "loading") {
    return (
      <div className="flex h-dvh flex-col gap-4 bg-bg p-6" data-testid="loading">
        <Skeleton className="h-12" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (state.phase === "error") {
    return (
      <div className="mx-auto flex h-dvh max-w-xl flex-col justify-center gap-4 p-6">
        <ErrorState error={state.error} onRetry={retry} />
        <Button variant="outline" onClick={() => setOffline(true)}>
          {tx.recorder.practiceOffline}
        </Button>
      </div>
    );
  }

  const template = templates.data?.items.find((t) => t.key === setKey);
  return (
    <RecorderScreen
      profileId={id}
      profileName={profile.data?.displayName ?? tx.common.profile}
      setKey={setKey}
      setTitle={setText(setKey, template).title}
      sessionId={state.sessionId}
      demo={state.demo}
      cells={state.cells}
      chars={search.chars}
      back={safeBack(search.back, `/profiles/${id}`)}
    />
  );
}
