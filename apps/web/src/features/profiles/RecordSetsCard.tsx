import type { Coverage } from "@gng/api-contract";
import { Link } from "@tanstack/react-router";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSampleTemplates } from "@/lib/hooks";
import { percent } from "./paper";

/** Anzeigetitel, falls die Vorlagenliste (noch) nicht geladen ist. */
export const SET_TITLES: Record<string, string> = {
  basis: "Basis",
  verbindungen: "Verbindungen",
  saetze: "Kontrollsätze",
  mathe: "Mathe",
  griechisch: "Griechisch & Extra",
};

/**
 * Karte „Proben-Sets“: Jedes Vorlagen-Set der API (Basis, Mathe, Griechisch …) mit Abdeckung und
 * Sprung in den Recorder (`?set=`). Erweitert sich von selbst, wenn die API neue Sets anbietet.
 */
export function RecordSetsCard({
  profileId,
  bySet,
}: {
  profileId: string;
  bySet: Coverage["bySet"];
}) {
  const templates = useSampleTemplates();
  const items = templates.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <Card data-testid="record-sets-card">
      <CardHeader>
        <CardTitle className="text-h2">Proben-Sets</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3">
          {items.map((t) => {
            const c = bySet[t.key];
            const done = c ? percent(c.ratio) : 0;
            return (
              <li
                key={t.key}
                data-testid={`record-set-${t.key}`}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{t.title}</p>
                  <p className="text-small text-muted">{t.description}</p>
                  <div
                    role="progressbar"
                    aria-label={`Abdeckung ${t.title}`}
                    aria-valuenow={done}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"
                  >
                    <div className="h-full bg-accent" style={{ width: `${done}%` }} />
                  </div>
                </div>
                <Button variant="outline" asChild>
                  <Link
                    to="/profiles/$id/record"
                    params={{ id: profileId }}
                    search={{ set: t.key }}
                    data-testid={`record-set-link-${t.key}`}
                  >
                    <PenLine aria-hidden="true" />
                    {done > 0 ? `${t.title} ergänzen` : `${t.title} aufnehmen`}
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
