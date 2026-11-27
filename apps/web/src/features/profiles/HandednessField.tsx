import type { Handedness } from "@gng/api-contract";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { errorMessage } from "@/lib/api";
import { usePatchProfile } from "@/lib/hooks";
import { cn } from "@/lib/utils";

export const HANDEDNESS_OPTIONS: { value: Handedness | null; label: string; key: string }[] = [
  { value: "left", label: "Links", key: "left" },
  { value: "right", label: "Rechts", key: "right" },
  { value: null, label: "Keine Angabe", key: "none" },
];

/** Auswahl links / rechts / keine Angabe (Radiogruppe, Tastatur- und Touch-tauglich). */
export function HandednessField(props: {
  value: Handedness | null;
  onChange: (v: Handedness | null) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Händigkeit"
      data-testid="handedness-field"
      className="flex flex-wrap gap-2"
    >
      {HANDEDNESS_OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          disabled={props.disabled}
          data-testid={`handedness-${o.key}`}
          onClick={() => props.onChange(o.value)}
          className={cn(
            "h-11 rounded-md border border-border bg-surface px-4 outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            props.value === o.value && "border-accent text-accent",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Karte für die Profil-Detailseite: speichert die Händigkeit sofort. */
export function HandednessCard({ id, value }: { id: string; value: Handedness | null }) {
  const patch = usePatchProfile(id);
  return (
    <Card data-testid="handedness-card" className="mt-6">
      <CardHeader>
        <CardTitle className="text-h2">Händigkeit</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <HandednessField
          value={value}
          disabled={patch.isPending}
          onChange={(v) =>
            patch.mutate({ handedness: v }, { onError: (e) => toast.error(errorMessage(e)) })
          }
        />
        <p className="text-small text-muted">
          Damit zeigt der Recorder Hinweise zur Handballen-Ablage passend an.
        </p>
      </CardContent>
    </Card>
  );
}
