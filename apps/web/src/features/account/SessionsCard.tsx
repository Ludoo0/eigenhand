import { Laptop } from "lucide-react";
import { toast } from "sonner";
import { CardSkeletons, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useEndOtherSessions, useEndSession, useSessions } from "@/features/account/hooks";
import { formatDateTime, sessionTitle } from "@/features/account/logic";
import { errorMessage } from "@/lib/api";

export function SessionsCard() {
  const sessions = useSessions();
  const end = useEndSession();
  const endOthers = useEndOtherSessions();
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const others = sessions.data?.filter((s) => !s.current).length ?? 0;

  return (
    <Card data-testid="sessions-card">
      <CardHeader>
        <CardTitle className="text-h2">Angemeldete Geräte</CardTitle>
        <CardDescription>
          Hier siehst du, wo du gerade angemeldet bist. Beende Anmeldungen, die du nicht kennst.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {sessions.isPending ? (
          <CardSkeletons count={1} />
        ) : sessions.isError ? (
          <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
        ) : (
          <>
            <ul className="flex flex-col gap-2" data-testid="session-list">
              {sessions.data.map((s) => (
                <li
                  key={s.id}
                  data-testid={`session-${s.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-medium">
                      <Laptop className="size-4 text-muted" aria-hidden="true" />
                      {sessionTitle(s.device)}
                      {s.current && (
                        <span
                          data-testid="session-current"
                          className="rounded-full bg-accent/15 px-2 text-small text-accent"
                        >
                          Dieses Gerät
                        </span>
                      )}
                    </p>
                    <p className="text-small text-muted">
                      Angemeldet seit {formatDateTime(s.createdAt)}
                      {s.ipHint ? ` · ${s.ipHint}` : ""}
                    </p>
                  </div>
                  {!s.current && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={end.isPending}
                      data-testid={`session-end-${s.id}`}
                      onClick={() => end.mutate(s.id, { onError })}
                    >
                      Beenden
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {others > 0 && (
              <div>
                <Button
                  variant="outline"
                  disabled={endOthers.isPending}
                  data-testid="sessions-end-others"
                  onClick={() =>
                    endOthers.mutate(undefined, {
                      onError,
                      onSuccess: () => toast.success("Alle anderen Anmeldungen wurden beendet."),
                    })
                  }
                >
                  Alle anderen beenden
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
