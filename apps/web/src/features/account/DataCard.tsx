import { paths } from "@gng/api-contract";
import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/features/account/ConfirmDialog";
import {
  useCancelDeletion,
  useDataExport,
  useDeletion,
  useRequestDeletion,
  useStartDataExport,
} from "@/features/account/hooks";
import {
  daysLeft,
  deletionEmailMatches,
  EXPORT_STATUS_LABEL,
  exportIsBusy,
  formatDateTime,
  formatDay,
} from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { ReauthCancelledError } from "@/lib/reauth";

const onError = (e: unknown) => {
  if (!(e instanceof ReauthCancelledError)) toast.error(errorMessage(e));
};

/** Datenexport (Art. 15/20) und Kontolöschung mit Karenzzeit; jede Person für sich (ADR-0022). */
export function DataCard() {
  const exp = useDataExport();
  const start = useStartDataExport();
  const deletion = useDeletion(true);
  const me = useMe();
  const request = useRequestDeletion();
  const cancel = useCancelDeletion();
  const [dialog, setDialog] = useState(false);
  const [typed, setTyped] = useState("");

  const e = exp.data;
  const busy = exportIsBusy(e?.status) || start.isPending;
  const email = me.data?.email ?? "";
  const emailMatches = deletionEmailMatches(typed, email);
  const d = deletion.data;

  return (
    <Card data-testid="data-card">
      <CardHeader>
        <CardTitle className="text-h2">Deine Daten</CardTitle>
        <CardDescription>
          Du kannst alles mitnehmen (ZIP mit Proben, Dokumenten und Kontodaten) oder dein Konto
          löschen lassen.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <section aria-labelledby="export-title" className="flex flex-col gap-3">
          <h3 id="export-title" className="text-body font-medium">
            Datenexport
          </h3>
          {e && (
            <p
              role="status"
              data-testid="export-status"
              data-status={e.status}
              className="text-small"
            >
              {EXPORT_STATUS_LABEL[e.status]}
              {e.status === "ready" && e.downloadExpiresAt
                ? ` · Download bis ${formatDateTime(e.downloadExpiresAt)}`
                : ""}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy}
              data-testid="export-start"
              onClick={() => start.mutate(undefined, { onError })}
            >
              {busy ? "Läuft …" : "Datenexport anfordern"}
            </Button>
            {e?.status === "ready" && (
              <Button asChild data-testid="export-download">
                <a href={paths.account.dataExportFile} download>
                  <Download aria-hidden="true" />
                  ZIP herunterladen
                </a>
              </Button>
            )}
          </div>
        </section>

        <section
          aria-labelledby="delete-title"
          className="flex flex-col gap-3 border-t border-border pt-5"
        >
          <h3 id="delete-title" className="text-body font-medium">
            Konto löschen
          </h3>
          {d ? (
            <div className="flex flex-col gap-3" data-testid="deletion-pending">
              <p>
                Dein Konto wird am <strong>{formatDay(d.effectiveAt)}</strong> endgültig gelöscht
                (noch {daysLeft(d.effectiveAt)} Tage). Bis dahin kannst du es zurückholen.
              </p>
              <div>
                <Button
                  variant="outline"
                  disabled={cancel.isPending}
                  data-testid="deletion-cancel"
                  onClick={() =>
                    cancel.mutate(undefined, {
                      onError,
                      onSuccess: () => toast.success("Löschung abgebrochen."),
                    })
                  }
                >
                  Löschung abbrechen
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-small text-muted">
                Alle Profile, Proben und Dokumente werden nach einer Wartezeit von 7 Tagen endgültig
                gelöscht. In dieser Zeit kannst du abbrechen.
              </p>
              <div>
                <Button
                  variant="destructive"
                  data-testid="deletion-start"
                  onClick={() => {
                    setTyped("");
                    setDialog(true);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  Konto löschen …
                </Button>
              </div>
            </>
          )}
        </section>
      </CardContent>

      <ConfirmDialog
        open={dialog}
        onOpenChange={setDialog}
        title="Konto wirklich löschen?"
        description="Nach 7 Tagen sind alle Daten weg. Gib zur Bestätigung deine E-Mail-Adresse ein."
        confirmLabel="Löschung beantragen"
        destructive
        busy={request.isPending || !emailMatches}
        testId="deletion-dialog"
        onConfirm={() =>
          request.mutate(typed.trim(), {
            onError,
            onSuccess: () => {
              setDialog(false);
              toast.success("Löschung beantragt.");
            },
          })
        }
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="delete-confirm">Deine E-Mail-Adresse: {email}</Label>
          <Input
            id="delete-confirm"
            data-testid="deletion-confirm-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={typed}
            onChange={(ev) => setTyped(ev.target.value)}
          />
        </div>
      </ConfirmDialog>
    </Card>
  );
}
