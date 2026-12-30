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
import { tx } from "@/i18n";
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
        <CardTitle className="text-h2">{tx.account.yourData}</CardTitle>
        <CardDescription>{tx.account.yourDataHint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <section aria-labelledby="export-title" className="flex flex-col gap-3">
          <h3 id="export-title" className="text-body font-medium">
            {tx.account.dataExport}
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
                ? tx.account.downloadUntil(formatDateTime(e.downloadExpiresAt))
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
              {busy ? tx.common.running : tx.account.requestExport}
            </Button>
            {e?.status === "ready" && (
              <Button asChild data-testid="export-download">
                <a href={paths.account.dataExportFile} download>
                  <Download aria-hidden="true" />
                  {tx.account.downloadZip}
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
            {tx.account.deleteAccount}
          </h3>
          {d ? (
            <div className="flex flex-col gap-3" data-testid="deletion-pending">
              <p>
                {tx.account.deletionOn} <strong>{formatDay(d.effectiveAt)}</strong>{" "}
                {tx.account.deletionIn} {daysLeft(d.effectiveAt)} {tx.account.deletionDaysLeft}
              </p>
              <div>
                <Button
                  variant="outline"
                  disabled={cancel.isPending}
                  data-testid="deletion-cancel"
                  onClick={() =>
                    cancel.mutate(undefined, {
                      onError,
                      onSuccess: () => toast.success(tx.account.deletionCancelled),
                    })
                  }
                >
                  {tx.account.cancelDeletion}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-small text-muted">{tx.account.deleteHint}</p>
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
                  {tx.account.deleteAccountDots}
                </Button>
              </div>
            </>
          )}
        </section>
      </CardContent>

      <ConfirmDialog
        open={dialog}
        onOpenChange={setDialog}
        title={tx.account.deleteConfirmTitle}
        description={tx.account.deleteConfirmText}
        confirmLabel={tx.account.requestDeletion}
        destructive
        busy={request.isPending || !emailMatches}
        testId="deletion-dialog"
        onConfirm={() =>
          request.mutate(typed.trim(), {
            onError,
            onSuccess: () => {
              setDialog(false);
              toast.success(tx.account.deletionRequested);
            },
          })
        }
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="delete-confirm">
            {tx.account.yourEmail} {email}
          </Label>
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
