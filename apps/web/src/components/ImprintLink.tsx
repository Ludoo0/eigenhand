import { tx } from "@/i18n";
import { usePublicConfig } from "@/lib/public-config";

/** Link „Impressum“ (ADR-0025): nur wenn die öffentliche Konfiguration (bzw. der `VITE_`-Rückfall) eine URL liefert. */
export function ImprintLink({ testId }: { testId: string }): React.JSX.Element | null {
  const url = usePublicConfig().config.imprintUrl;
  if (!url) return null;
  return (
    <a
      href={url}
      data-testid={testId}
      rel="noopener"
      className="inline-flex min-h-11 items-center underline underline-offset-2"
    >
      {tx.common.imprint}
    </a>
  );
}
