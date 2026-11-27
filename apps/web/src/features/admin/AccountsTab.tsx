import type { AdminAccount } from "@gng/api-contract";
import { useState } from "react";
import { toast } from "sonner";
import { CardSkeletons, EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/features/account/ConfirmDialog";
import {
  useAdminAccounts,
  useAdminCancelDeletion,
  useAdminRequestDeletion,
  useToggleAccount,
} from "@/features/account/hooks";
import {
  ADMIN_STATUS_LABEL,
  type AdminStatus,
  adminAccountStatus,
  formatBytes,
  formatDay,
  matchesSearch,
} from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { ReauthCancelledError } from "@/lib/reauth";
import { StatusBadge } from "./shared";

type Dialog = { kind: "disable" | "delete"; account: AdminAccount } | null;

export function AccountsTab({ selfAccountIds }: { selfAccountIds: string[] }) {
  const accounts = useAdminAccounts(true);
  const toggle = useToggleAccount();
  const del = useAdminRequestDeletion();
  const cancel = useAdminCancelDeletion();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<AdminStatus | "all">("all");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [confirmName, setConfirmName] = useState("");

  const onError = (e: unknown) => {
    if (!(e instanceof ReauthCancelledError)) toast.error(errorMessage(e));
  };

  if (accounts.isPending) return <CardSkeletons count={1} />;
  if (accounts.isError)
    return <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />;

  const rows = accounts.data.filter(
    (a) =>
      (status === "all" || adminAccountStatus(a) === status) &&
      matchesSearch(q, a.name, a.ownerEmail),
  );

  return (
    <div className="flex flex-col gap-4" data-testid="admin-accounts">
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label="Konten suchen"
          placeholder="Name oder E-Mail suchen"
          data-testid="admin-accounts-search"
          className="min-w-48 flex-1"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          aria-label="Status filtern"
          data-testid="admin-accounts-status"
          className="h-11 rounded-md border border-input bg-surface-2 px-3"
          value={status}
          onChange={(e) => setStatus(e.target.value as AdminStatus | "all")}
        >
          <option value="all">Alle</option>
          {(Object.keys(ADMIN_STATUS_LABEL) as AdminStatus[]).map((s) => (
            <option key={s} value={s}>
              {ADMIN_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="Keine Konten gefunden" testId="admin-accounts-empty" />
      ) : (
        <ul className="flex flex-col gap-2" data-testid="admin-account-list">
          {rows.map((a) => {
            const st = adminAccountStatus(a);
            const own = selfAccountIds.includes(a.id);
            return (
              <li
                key={a.id}
                data-testid={`admin-account-${a.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {a.name}
                    {st !== "active" && <StatusBadge status={st} />}
                  </p>
                  <p className="text-small text-muted">
                    {a.ownerEmail} · {a.memberCount} Mitglied{a.memberCount === 1 ? "" : "er"} ·{" "}
                    {a.profileCount} Profile · {a.documentCount} Dokumente ·{" "}
                    {formatBytes(a.storageBytes)} · seit {formatDay(a.createdAt)}
                  </p>
                </div>
                {own ? (
                  <span className="text-small text-muted">Dein Konto</span>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {a.disabledAt ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={toggle.isPending}
                        data-testid={`admin-enable-${a.id}`}
                        onClick={() =>
                          toggle.mutate({ id: a.id, disable: false }, { onError: onError })
                        }
                      >
                        Entsperren
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        data-testid={`admin-disable-${a.id}`}
                        onClick={() => setDialog({ kind: "disable", account: a })}
                      >
                        Sperren
                      </Button>
                    )}
                    {a.deletionRequestedAt ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={cancel.isPending}
                        data-testid={`admin-cancel-delete-${a.id}`}
                        onClick={() =>
                          cancel.mutate(a.id, {
                            onSuccess: () => toast.success("Löschung abgebrochen."),
                            onError,
                          })
                        }
                      >
                        Löschung abbrechen
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        data-testid={`admin-delete-${a.id}`}
                        onClick={() => {
                          setConfirmName("");
                          setDialog({ kind: "delete", account: a });
                        }}
                      >
                        Löschen
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={dialog?.kind === "disable"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Konto sperren?"
        description={`„${dialog?.account.name}“ wird abgemeldet und kann sich nicht mehr anmelden, bis du es wieder entsperrst. Die Daten bleiben erhalten.`}
        confirmLabel="Sperren"
        destructive
        busy={toggle.isPending}
        testId="admin-disable-dialog"
        onConfirm={() =>
          dialog &&
          toggle.mutate(
            { id: dialog.account.id, disable: true },
            { onSettled: () => setDialog(null), onError },
          )
        }
      />

      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Konto löschen?"
        description={`„${dialog?.account.name}“ wird nach 7 Tagen endgültig gelöscht, mit allen Profilen, Proben und Dokumenten. Bis dahin lässt sich die Löschung abbrechen. Tippe zur Bestätigung den Kontonamen ein.`}
        confirmLabel="Löschung beantragen"
        destructive
        busy={del.isPending}
        testId="admin-delete-dialog"
        onConfirm={() => {
          if (!dialog) return;
          if (confirmName.trim().toLowerCase() !== dialog.account.name.trim().toLowerCase()) {
            toast.error("Der Kontoname stimmt nicht.");
            return;
          }
          del.mutate(
            { id: dialog.account.id, confirmName },
            {
              onSuccess: () => toast.success("Löschung beantragt."),
              onSettled: () => setDialog(null),
              onError,
            },
          );
        }}
      >
        <Input
          aria-label="Kontoname zur Bestätigung"
          data-testid="admin-delete-name"
          autoComplete="off"
          value={confirmName}
          onChange={(e) => setConfirmName(e.target.value)}
        />
      </ConfirmDialog>
    </div>
  );
}
