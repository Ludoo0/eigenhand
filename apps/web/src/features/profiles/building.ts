import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchJob } from "@/lib/hooks";

const KEY = (profileId: string) => `gng:library-building:${profileId}`;
/** Spätestens nach 10 Minuten gilt der Merker als veraltet. */
const MAX_AGE_MS = 10 * 60_000;

interface BuildMarker {
  jobId: string;
  ts: number;
}

/** Merkt sich den glyphs.build-Job nach „Sitzung abschließen“. */
export function markLibraryBuilding(profileId: string, jobId: string, now = Date.now()): void {
  try {
    localStorage.setItem(KEY(profileId), JSON.stringify({ jobId, ts: now } satisfies BuildMarker));
  } catch {
    // ohne Speicher gibt es nur keine Anzeige
  }
}

export function readBuildMarker(
  profileId: string,
  storage: Pick<Storage, "getItem" | "removeItem"> = localStorage,
  now = Date.now(),
): BuildMarker | null {
  try {
    const raw = storage.getItem(KEY(profileId));
    if (!raw) return null;
    const m = JSON.parse(raw) as Partial<BuildMarker>;
    if (typeof m.jobId !== "string" || typeof m.ts !== "number" || now - m.ts > MAX_AGE_MS) {
      storage.removeItem(KEY(profileId));
      return null;
    }
    return { jobId: m.jobId, ts: m.ts };
  } catch {
    return null;
  }
}

function clearMarker(profileId: string): void {
  try {
    localStorage.removeItem(KEY(profileId));
  } catch {
    // ignorieren
  }
}

/**
 * `true`, solange der Job `glyphs.build` des Profils läuft („Handschrift wird aufbereitet …“).
 * Pollt den Job; danach werden Profil und Glyphenbibliothek neu geladen.
 */
export function useLibraryBuilding(profileId: string): boolean {
  const qc = useQueryClient();
  const [marker, setMarker] = useState(() => readBuildMarker(profileId));
  const job = useQuery({
    queryKey: ["jobs", marker?.jobId],
    enabled: marker !== null,
    refetchInterval: 1500,
    retry: false,
    queryFn: () => fetchJob(marker?.jobId as string),
  });

  const status = job.data?.status;
  useEffect(() => {
    if (!marker) return;
    if (status === "succeeded" || status === "failed" || job.isError) {
      clearMarker(profileId);
      setMarker(null);
      void qc.invalidateQueries({ queryKey: ["profiles"] });
      void qc.invalidateQueries({ queryKey: ["glyph-library", profileId] });
      if (status === "failed")
        toast.error(
          "Die Handschrift konnte nicht aufbereitet werden. Schreibe die Proben ggf. neu.",
        );
    }
  }, [status, job.isError, marker, profileId, qc]);

  return marker !== null;
}
