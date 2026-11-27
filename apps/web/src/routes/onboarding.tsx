import { type ConsentBody, type Handedness, paths } from "@gng/api-contract";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, PenLine, Type } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HandednessField } from "@/features/profiles/HandednessField";
import { defaultPaperForGrade } from "@/features/profiles/paper";
import { api, errorMessage } from "@/lib/api";
import { useCreateProfile } from "@/lib/hooks";
import { cn } from "@/lib/utils";

const CONSENT_VERSION = "1";
const STEPS = 3;

export function OnboardingPage() {
  const navigate = useNavigate();
  const createProfile = useCreateProfile();
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("");
  const [handedness, setHandedness] = useState<Handedness | null>(null);

  const consentMutation = useMutation({
    mutationFn: (body: ConsentBody) => api(paths.account.consents, { method: "POST", body }),
  });

  const finish = async () => {
    try {
      const gradeLevel = grade ? Number(grade) : null;
      const profile = await createProfile.mutateAsync({
        displayName: name.trim(),
        gradeLevel,
        handedness,
        defaultPaper: defaultPaperForGrade(gradeLevel),
      });
      await consentMutation.mutateAsync({
        kind: "handwriting_storage",
        version: CONSENT_VERSION,
        granted: true,
        profileId: profile.id,
      });
      await navigate({ to: "/profiles/$id/record", params: { id: profile.id }, search: {} });
    } catch (e) {
      toast.error(errorMessage(e), {
        action: { label: "Erneut versuchen", onClick: () => void finish() },
      });
    }
  };

  const busy = createProfile.isPending || consentMutation.isPending;
  const nameOk = name.trim().length > 0;

  return (
    <section
      data-testid="page-onboarding"
      className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-8 p-6"
    >
      <ol
        aria-label="Fortschritt"
        className="flex justify-center gap-2"
        data-testid="onboarding-dots"
      >
        {Array.from({ length: STEPS }, (_, i) => (
          <li
            key={`dot-${i.toString()}`}
            aria-current={i === step ? "step" : undefined}
            className={cn("h-2 w-8 rounded-full bg-surface-2", i <= step && "bg-accent")}
          />
        ))}
      </ol>

      {step === 0 && (
        <div className="flex flex-col gap-4" data-testid="onboarding-step-1">
          <h1 className="text-display">Aus Tippen wird Handschrift</h1>
          <p className="flex items-center gap-3 text-muted">
            <Type className="size-6 shrink-0" aria-hidden="true" />
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            <PenLine className="size-6 shrink-0 text-accent" aria-hidden="true" />
          </p>
          <p>
            Du schreibst ein paar Proben mit dem Apple Pencil. Danach setzt die App jeden Text in
            deiner eigenen Handschrift – als Datei, die du in GoodNotes weiter bearbeiten kannst.
          </p>
          <Button onClick={() => setStep(1)} data-testid="onboarding-next">
            Los geht’s
          </Button>
        </div>
      )}

      {step === 1 && (
        <form
          className="flex flex-col gap-4"
          data-testid="onboarding-step-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (nameOk) setStep(2);
          }}
        >
          <h1 className="text-h1">Wessen Handschrift ist das?</h1>
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              data-testid="onboarding-profile-name"
              value={name}
              maxLength={60}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-grade">Klassenstufe (optional)</Label>
            <Input
              id="profile-grade"
              data-testid="onboarding-grade"
              type="number"
              min={1}
              max={13}
              inputMode="numeric"
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
            />
            <p className="text-small text-muted">Daraus wählen wir die passende Lineatur.</p>
          </div>
          <div className="flex flex-col gap-2">
            <span id="profile-handedness-label" className="text-small font-medium">
              Händigkeit (optional)
            </span>
            <HandednessField value={handedness} onChange={setHandedness} />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setStep(0)}>
              Worum geht’s?
            </Button>
            <Button type="submit" disabled={!nameOk} data-testid="onboarding-continue">
              Weiter
            </Button>
          </div>
        </form>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-4" data-testid="onboarding-step-3">
          <h1 className="text-h1">Deine Handschrift speichern</h1>
          <p>
            Damit die App für dich schreiben kann, speichern wir deine Proben (die Striche) auf dem
            Server dieses Kreises. Du kannst sie jederzeit löschen. Sie werden nur für deine
            Dokumente verwendet.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setStep(1)}>
              Zurück
            </Button>
            <Button disabled={busy} onClick={() => void finish()} data-testid="consent-accept">
              <Check aria-hidden="true" />
              {busy ? "Einen Moment …" : "Einverstanden – weiter zu den Proben"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
