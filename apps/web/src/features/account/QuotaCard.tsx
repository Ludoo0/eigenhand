import { CardSkeletons, ErrorState } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAccount } from "@/features/account/hooks";
import { quotaRows } from "@/features/account/quota";
import { tx } from "@/i18n";

export function QuotaCard() {
  const account = useAccount();
  return (
    <Card data-testid="quota-card">
      <CardHeader>
        <CardTitle className="text-h2">{tx.account.quotas}</CardTitle>
        <CardDescription>{tx.account.quotasHint}</CardDescription>
      </CardHeader>
      <CardContent>
        {account.isPending ? (
          <CardSkeletons count={1} />
        ) : account.isError ? (
          <ErrorState error={account.error} onRetry={() => void account.refetch()} />
        ) : (
          <ul className="flex flex-col gap-3" data-testid="quota-list">
            {quotaRows(account.data.quota).map((r) => (
              <li key={r.key} data-testid={`quota-${r.key}`}>
                <div className="mb-1 flex justify-between text-small">
                  <span>{r.label}</span>
                  <span className="tabular-nums text-muted">{r.text}</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={r.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={r.percent}
                  className="h-2 overflow-hidden rounded-full bg-surface-2"
                >
                  <div
                    className={r.percent >= 90 ? "h-full bg-warning" : "h-full bg-accent"}
                    style={{ width: `${r.percent}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
