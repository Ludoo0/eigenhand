import { Link } from "@tanstack/react-router";
import { tx } from "@/i18n";
import { cn } from "@/lib/utils";

const MARK_STROKE =
  "M10 42 C20 42 32 38 40 30 C46 24 43 14 33 14 C22 14 15 24 16 33 C17 43 26 48 36 46 C42 45 46 42 50 39";

/**
 * Das Eigenhand-Zeichen (Heftlinie + „e“-Strich), Quelle: assets/brand/mark.svg.
 * Farben kommen aus den Markentokens (`--brand-ink`, `--brand-line`) und passen sich dem Theme an.
 * Dekorativ (`aria-hidden`); die Beschriftung übernimmt der umgebende Link bzw. Text.
 */
export function BrandMark({
  className,
  withLine = true,
}: {
  className?: string;
  withLine?: boolean;
}): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("size-8 shrink-0", className)}
    >
      {withLine && (
        <path d="M4 49 H60" stroke="var(--brand-line)" strokeWidth="2" strokeLinecap="round" />
      )}
      <path
        d={MARK_STROKE}
        stroke="var(--brand-ink)"
        strokeWidth={withLine ? 5.5 : 7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Wortmarke „eigenhand“ in Manrope 800 (nur hierfür wird die Schrift geladen). */
export function Wordmark({ className }: { className?: string }): React.JSX.Element {
  return (
    <span className={cn("font-brand font-extrabold leading-none tracking-[-0.035em]", className)}>
      eigenhand
    </span>
  );
}

/** Zeichen + Wortmarke, ohne Link (z. B. auf der Anmeldeseite). */
export function Logo({ className }: { className?: string }): React.JSX.Element {
  return (
    <span className={cn("inline-flex items-center gap-[0.18em] text-text", className)}>
      <BrandMark className="size-[1.5em]" />
      <Wordmark className="text-[1em]" />
    </span>
  );
}

/** Logo-Link zur Startseite; im schmalen Rail nur das Zeichen. */
export function LogoLink({
  className,
  showWordmark = false,
}: {
  className?: string;
  showWordmark?: boolean;
}): React.JSX.Element {
  return (
    <Link
      to="/"
      aria-label={tx.common.homeLabel}
      data-testid="brand-home"
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md text-text outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <BrandMark className="size-8" />
      {showWordmark && <Wordmark className="text-lg" />}
    </Link>
  );
}
