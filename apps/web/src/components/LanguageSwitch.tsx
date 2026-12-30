import { useState } from "react";
import { toast } from "sonner";
import { LANGS, type Lang, lang, localeOf, switchLang, tx } from "@/i18n";
import { errorMessage } from "@/lib/api";
import { useMe, usePatchMe } from "@/lib/hooks";
import { cn } from "@/lib/utils";

/** Jede Sprache heißt in beiden Oberflächen gleich, damit man sie immer wiederfindet. */
const NAMES: Record<Lang, string> = { de: "Deutsch", en: "English" };

/**
 * Sprachwahl (REQ-NFR-005). Angemeldet wird die Sprache im Konto gespeichert (gilt dann auch für Mails), ohne
 * Anmeldung nur auf diesem Gerät. Danach lädt die Seite neu, siehe `switchLang`.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const me = useMe();
  const patchMe = usePatchMe();
  const [busy, setBusy] = useState(false);

  const choose = async (next: Lang) => {
    if (next === lang || busy) return;
    setBusy(true);
    try {
      if (me.data) await patchMe.mutateAsync({ locale: localeOf(next) });
      switchLang(next);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={tx.common.language}
      data-testid="language-switch"
      className={cn("flex flex-wrap gap-2", className)}
    >
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          lang={l}
          aria-checked={l === lang}
          disabled={busy}
          data-testid={`language-${l}`}
          onClick={() => void choose(l)}
          className={cn(
            "flex h-11 items-center rounded-md border border-border bg-surface px-4 text-small outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
            l === lang && "border-accent text-accent",
          )}
        >
          {NAMES[l]}
        </button>
      ))}
    </div>
  );
}
