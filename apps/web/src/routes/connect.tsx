import type { McpScope } from "@gng/api-contract";
import { useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { CardSkeletons } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useMcpDecision, useMcpRequest } from "@/features/account/hooks";
import { MCP_SCOPE_LABEL } from "@/features/account/logic";
import { clearPendingConnect, savePendingConnect } from "@/features/account/pending-connect";
import { errorMessage, isApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";

const SCOPES: McpScope[] = ["write", "read"];

/** Freigabeseite: Ein KI-Assistent möchte über MCP auf das Konto zugreifen (ADR-0026). */
export function ConnectPage() {
  const { request = "" } = useSearch({ strict: false }) as { request?: string };
  const me = useMe();
  const info = useMcpRequest(request);
  const decide = useMcpDecision();
  const [choice, setChoice] = useState<McpScope | null>(null);
  const [done, setDone] = useState(false);
  const invalid = request === "" || (isApiError(info.error) && info.error.status === 400);

  // Für den Umweg über die Einwilligungsseite merken; Ungültiges gleich wieder vergessen.
  useEffect(() => {
    if (invalid) clearPendingConnect();
    else savePendingConnect(request);
  }, [invalid, request]);

  const maxScope = info.data?.scope ?? "read";
  const scope = choice ?? maxScope;
  const answer = (allow: boolean) =>
    decide.mutate(
      { request, allow, scope },
      {
        onSuccess: ({ redirectTo }) => {
          clearPendingConnect();
          setDone(true);
          window.location.assign(redirectTo);
        },
      },
    );

  return (
    <section
      data-testid="page-connect"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6"
    >
      <Logo className="self-center text-3xl" />
      {invalid ? (
        <div role="alert" data-testid="connect-invalid" className="flex flex-col gap-2 text-center">
          <h1 className="text-h1">Diese Anfrage gilt nicht mehr</h1>
          <p className="text-muted">Starte die Anmeldung im Assistenten neu.</p>
        </div>
      ) : done ? (
        <p role="status" data-testid="connect-done" className="text-center">
          Fertig. Du kannst dieses Fenster schließen.
        </p>
      ) : info.isError ? (
        <div role="alert" className="flex flex-col items-center gap-3 text-center">
          <p>{errorMessage(info.error)}</p>
          <Button variant="outline" onClick={() => void info.refetch()}>
            Erneut versuchen
          </Button>
        </div>
      ) : !info.data ? (
        <CardSkeletons count={1} />
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <h1 className="text-h1 break-words" data-testid="connect-title">
              „{info.data.clientName}“ möchte auf dein Eigenhand zugreifen
            </h1>
            <p className="text-muted">
              Angemeldet als <strong>{me.data?.email}</strong>. Danach geht es zurück zu{" "}
              <strong className="break-all" data-testid="connect-target">
                {info.data.redirectTarget}
              </strong>
              . Erlaube das nur, wenn du die Anmeldung gerade selbst gestartet hast.
            </p>
            <p className="text-small text-muted">
              Der Assistent erhält Titel und Texte deiner Dokumente und die Namen deiner Profile,
              aber keine Handschriftproben. Für diese Daten gelten die Regeln seines Anbieters.
            </p>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-medium">Rechte</legend>
            {SCOPES.filter((s) => s === "read" || maxScope === "write").map((s) => (
              <label
                key={s}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-4 has-checked:border-accent has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input
                  type="radio"
                  name="scope"
                  className="accent-accent"
                  data-testid={`connect-scope-${s}`}
                  checked={scope === s}
                  onChange={() => setChoice(s)}
                />
                {MCP_SCOPE_LABEL[s]}
              </label>
            ))}
          </fieldset>
          {decide.isError && (
            <p role="alert" data-testid="connect-error" className="text-small text-danger">
              {errorMessage(decide.error)}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Button
              disabled={decide.isPending}
              onClick={() => answer(true)}
              data-testid="connect-allow"
            >
              Erlauben
            </Button>
            <Button
              variant="outline"
              disabled={decide.isPending}
              onClick={() => answer(false)}
              data-testid="connect-deny"
            >
              Ablehnen
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
