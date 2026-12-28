import { Bot, Copy } from "lucide-react";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useEndMcpConnection, useMcpConnections } from "@/features/account/hooks";
import { formatDateTime, MCP_SCOPE_LABEL } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";

function Snippet({ title, text }: { title: string; text: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Kopiert.");
    } catch {
      toast.error("Kopieren nicht möglich. Markiere den Text von Hand.");
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <p className="text-small text-muted">{title}</p>
      <div className="flex items-center gap-2 rounded-md bg-surface-2 py-1 pr-1 pl-3">
        <code className="min-w-0 flex-1 break-all text-small">{text}</code>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${title} kopieren`}
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

/** KI-Assistenten, die über den MCP-Server verbunden sind (ADR-0026). */
export function McpCard() {
  const connections = useMcpConnections();
  const end = useEndMcpConnection();
  const url = `${window.location.origin}/mcp`;

  return (
    <Card data-testid="mcp-card">
      <CardHeader>
        <CardTitle className="text-h2">KI-Assistenten (MCP)</CardTitle>
        <CardDescription>
          Ein Assistent wie Claude kann deine Dokumente lesen und, wenn du es erlaubst, Texte für
          dich anlegen und ändern. Füge den Server im Assistenten hinzu und melde dich dort an, in
          Claude Code mit /mcp. Löschen und Exportieren bleibt bei dir.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Snippet
          title="Claude Code"
          text={`claude mcp add --transport http --scope user eigenhand ${url}`}
        />
        <Snippet title="Andere Assistenten (Streamable HTTP)" text={url} />
        {connections.isPending ? (
          <CardSkeletons count={1} />
        ) : connections.isError ? (
          <ErrorState error={connections.error} onRetry={() => void connections.refetch()} />
        ) : connections.data.length === 0 ? (
          <p className="text-small text-muted" data-testid="mcp-empty">
            Noch kein Assistent verbunden.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="mcp-list">
            {connections.data.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <Bot className="size-4 text-muted" aria-hidden="true" />
                    <span className="break-all">{c.name}</span>
                    <span className="rounded-full bg-accent/15 px-2 text-small text-accent">
                      {MCP_SCOPE_LABEL[c.scope]}
                    </span>
                  </p>
                  <p className="text-small text-muted">
                    Verbunden seit {formatDateTime(c.createdAt)} ·{" "}
                    {c.lastUsedAt
                      ? `zuletzt benutzt ${formatDateTime(c.lastUsedAt)}`
                      : "nie benutzt"}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={end.isPending}
                  data-testid="mcp-disconnect"
                  onClick={() =>
                    end.mutate(c.id, {
                      onSuccess: () => toast.success("Verbindung getrennt."),
                      onError: (e) => toast.error(errorMessage(e)),
                    })
                  }
                >
                  Trennen
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
