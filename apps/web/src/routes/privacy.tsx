import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { ImprintLink } from "@/components/ImprintLink";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { PrivacyContent } from "@/features/privacy/PrivacyContent";
import { homePath, tx } from "@/i18n";

/** Datenschutzinfo und Nutzungsregeln (REQ-RMP-044, ADR-0009). Öffentlich erreichbar; Text in `PrivacyContent`. */
export function PrivacyPage() {
  return (
    <section data-testid="page-privacy" className="mx-auto w-full max-w-2xl p-6">
      <button
        type="button"
        onClick={() => window.history.back()}
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-small underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {tx.common.back}
      </button>
      <LanguageSwitch className="mb-6" />
      <PrivacyContent />
      <p className="mt-8 flex flex-wrap items-center gap-x-5 text-small text-muted">
        <Link to={homePath} className="underline underline-offset-2">
          {tx.common.toHome}
        </Link>
        <ImprintLink testId="privacy-imprint" />
      </p>
    </section>
  );
}
