import { AlertTriangle, Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { tx } from "@/i18n";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("animate-pulse rounded-lg bg-surface-2", className)} />
  );
}

/** Karten-Skeletons statt Vollbild-Spinner (Spec 01 §6). */
export function CardSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div data-testid="loading" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={`sk-${i.toString()}`} className="h-28" />
      ))}
    </div>
  );
}

export function EmptyState(props: {
  title: string;
  description?: string;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      data-testid={props.testId ?? "empty-state"}
      className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-16 text-center"
    >
      <Inbox className="size-8 text-muted" aria-hidden="true" />
      <h2 className="text-h2">{props.title}</h2>
      {props.description && <p className="max-w-md text-muted">{props.description}</p>}
      {props.action}
    </div>
  );
}

export function ErrorState(props: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      data-testid="error-state"
      className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface px-6 py-12 text-center"
    >
      <AlertTriangle className="size-8 text-danger" aria-hidden="true" />
      <p className="max-w-md">{errorMessage(props.error)}</p>
      {props.onRetry && (
        <Button variant="outline" onClick={props.onRetry}>
          {tx.common.retry}
        </Button>
      )}
    </div>
  );
}

export function PageHeader(props: { title: string; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 pb-6">
      <div className="flex items-center gap-2">
        {props.back}
        <h1 className="text-h1">{props.title}</h1>
      </div>
      <div className="flex items-center gap-2">{props.actions}</div>
    </header>
  );
}
