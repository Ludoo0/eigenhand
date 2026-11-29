import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/features/account/ConfirmDialog";
import { formatDateTime } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";
import { getAuthClient, passkeySupported } from "@/lib/auth-client";

interface PasskeyRow {
  id: string;
  name?: string | null;
  createdAt?: string | Date | null;
}

const KEY = ["passkeys"] as const;

/** better-auth meldet Fehler als { error } statt zu werfen. */
function unwrap<T extends { error?: { message?: string; code?: string } | null }>(r: T): T {
  if (r.error?.code === "SESSION_NOT_FRESH")
    throw new Error(
      "Deine Anmeldung ist zu lange her. Bitte melde dich neu an (Link per E-Mail oder Code vom Admin) und füge den Passkey dann innerhalb von 10 Minuten hinzu.",
    );
  if (r.error) throw new Error(r.error.message ?? "Das hat nicht geklappt.");
  return r;
}

function usePasskeys(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    enabled,
    queryFn: async (): Promise<PasskeyRow[]> => {
      const r = unwrap(await getAuthClient().$fetch<PasskeyRow[]>("/passkey/list-user-passkeys"));
      return (r as unknown as { data: PasskeyRow[] | null }).data ?? [];
    },
  });
}

export function PasskeysCard() {
  const supported = passkeySupported();
  const qc = useQueryClient();
  const list = usePasskeys(supported);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<PasskeyRow | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });
  const onError = (e: unknown) => toast.error(errorMessage(e));

  const add = useMutation({
    mutationFn: async () =>
      unwrap(await getAuthClient().passkey.addPasskey({ name: name.trim() || undefined })),
    onSuccess: () => {
      setName("");
      toast.success("Passkey hinzugefügt.");
      return refresh();
    },
    onError,
  });
  const rename = useMutation({
    mutationFn: async (v: { id: string; name: string }) =>
      unwrap(await getAuthClient().$fetch("/passkey/update-passkey", { method: "POST", body: v })),
    onSuccess: () => {
      setRenaming(null);
      return refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: async (id: string) =>
      unwrap(
        await getAuthClient().$fetch("/passkey/delete-passkey", { method: "POST", body: { id } }),
      ),
    onSuccess: () => {
      setRemoving(null);
      return refresh();
    },
    onError,
  });

  return (
    <Card data-testid="passkeys-card">
      <CardHeader>
        <CardTitle className="text-h2">Passkeys</CardTitle>
        <CardDescription>
          Mit einem Passkey meldest du dich per Fingerabdruck, Gesichtserkennung oder Gerätecode an.
          Der Link per E-Mail bleibt als Alternative.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!supported ? (
          <p data-testid="passkeys-unsupported" className="text-small text-muted">
            Passkeys gehen nur über eine sichere Verbindung (HTTPS) in einem unterstützten Browser.
          </p>
        ) : (
          <>
            {list.isError && (
              <p role="alert" className="text-small text-danger">
                {errorMessage(list.error)}
              </p>
            )}
            <ul className="flex flex-col gap-2" data-testid="passkey-list">
              {(list.data ?? []).map((p) => (
                <li
                  key={p.id}
                  data-testid={`passkey-${p.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-medium">
                      <KeyRound className="size-4 text-accent" aria-hidden="true" />
                      {p.name || "Passkey"}
                    </p>
                    {p.createdAt && (
                      <p className="text-small text-muted">
                        Angelegt {formatDateTime(new Date(p.createdAt).toISOString())}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Passkey ${p.name || ""} umbenennen`}
                      data-testid={`passkey-rename-${p.id}`}
                      onClick={() => setRenaming({ id: p.id, name: p.name ?? "" })}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Passkey ${p.name || ""} löschen`}
                      data-testid={`passkey-delete-${p.id}`}
                      onClick={() => setRemoving(p)}
                    >
                      <Trash2 className="text-danger" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
              {list.data?.length === 0 && (
                <li className="text-small text-muted" data-testid="passkeys-empty">
                  Noch kein Passkey eingerichtet.
                </li>
              )}
            </ul>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                add.mutate();
              }}
            >
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                <Label htmlFor="passkey-name">Name für das neue Passkey (optional)</Label>
                <Input
                  id="passkey-name"
                  data-testid="passkey-name"
                  value={name}
                  maxLength={60}
                  placeholder="z. B. iPad"
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={add.isPending} data-testid="passkey-add">
                <KeyRound aria-hidden="true" />
                Passkey hinzufügen
              </Button>
            </form>
          </>
        )}
      </CardContent>

      <ConfirmDialog
        open={renaming !== null}
        onOpenChange={(o) => !o && setRenaming(null)}
        title="Passkey umbenennen"
        description="Ein Name hilft dir, deine Geräte auseinanderzuhalten."
        confirmLabel="Speichern"
        busy={rename.isPending}
        testId="passkey-rename-dialog"
        onConfirm={() => renaming && renaming.name.trim() && rename.mutate(renaming)}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="passkey-rename-input">Name</Label>
          <Input
            id="passkey-rename-input"
            data-testid="passkey-rename-input"
            value={renaming?.name ?? ""}
            maxLength={60}
            onChange={(e) => setRenaming((r) => (r ? { ...r, name: e.target.value } : r))}
          />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Passkey löschen?"
        description="Mit diesem Gerät kannst du dich dann nicht mehr per Passkey anmelden."
        confirmLabel="Löschen"
        destructive
        busy={remove.isPending}
        testId="passkey-delete-dialog"
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </Card>
  );
}
