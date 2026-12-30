import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { FileText, Settings, ShieldCheck, Users, WifiOff } from "lucide-react";
import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { LogoLink } from "@/components/brand/Logo";
import { ErrorState, Skeleton } from "@/components/states";
import { Toaster } from "@/components/ui/sonner";
import { AccountHost } from "@/features/account/AccountHost";
import { afterSignIn, savePendingConnect } from "@/features/account/pending-connect";
import { type Lang, langOf, switchLang, tx } from "@/i18n";
import { useMe } from "@/lib/hooks";
import { LANDING_TITLES, titleForPath, useDocumentTitle } from "@/lib/page-title";
import { usePublicConfig } from "@/lib/public-config";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui";

const NAV_ITEMS = [
  { to: "/", label: tx.common.documents, icon: FileText, testId: "nav-documents" },
  { to: "/profiles", label: tx.common.profiles, icon: Users, testId: "nav-profiles" },
  { to: "/settings", label: tx.common.settings, icon: Settings, testId: "nav-settings" },
] as const;

/** Nur für Instanz-Admins sichtbar; der Server prüft unabhängig (`requireAdmin`). */
const ADMIN_NAV_ITEM = {
  to: "/admin",
  label: tx.common.admin,
  icon: ShieldCheck,
  testId: "nav-admin",
} as const;

/** Öffentliche Pfade, die ohne Anmeldung erreichbar sind. */
const PUBLIC_PATHS = ["/login", "/auth/callback", "/privacy"];
const INVITATION_PATH = /^\/invitations\/[^/]+\/?$/;

/** Einladungsformular (ADR-0024): ohne Anmeldung erreichbar. */
export const isPublicPath = (pathname: string): boolean =>
  PUBLIC_PATHS.includes(pathname) || INVITATION_PATH.test(pathname);

// Landingpage (ADR-0025): nur im Showcase-Modus und erst bei Bedarf laden (Engine steckt im Chunk).
const LandingRoute = lazy(() => import("@/features/landing/LandingRoute"));

/** Sprache der Startseite nach Adresse (ADR-0027): `/` deutsch, `/en` englisch; sonst keine Startseite. */
export const landingLangOf = (pathname: string): Lang | null =>
  pathname === "/" ? "de" : /^\/en\/?$/.test(pathname) ? "en" : null;

/** Fokussierte Vollflächen-Ansichten ohne Rail. */
export function isFocusedPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/auth/callback" ||
    pathname === "/onboarding" ||
    pathname === "/connect" ||
    INVITATION_PATH.test(pathname) ||
    /^\/profiles\/[^/]+\/record\/?$/.test(pathname) ||
    /^\/documents\/[^/]+(\/|$)/.test(pathname)
  );
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

export function Shell(): React.JSX.Element {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const online = useOnline();
  const me = useMe();
  const focused = isFocusedPath(pathname);
  const setTheme = useUiStore((st) => st.setTheme);
  const serverTheme = me.data?.theme;

  // Das serverseitig gespeicherte Theme (Me.theme) in die lokale Einstellung übernehmen.
  useEffect(() => {
    if (serverTheme) setTheme(serverTheme);
  }, [serverTheme, setTheme]);
  // Nach der Anmeldung gilt die Sprache des Kontos (ADR-0027); `switchLang` lädt nur bei Abweichung neu.
  const accountLocale = me.data?.locale;
  useEffect(() => {
    if (accountLocale) switchLang(langOf(accountLocale));
  }, [accountLocale]);
  const signedIn = Boolean(me.data);
  // Showcase: Besucher ohne Anmeldung sehen unter "/" und "/en" die Landingpage statt der Weiterleitung zum Login.
  // Der Modus kommt aus /api/v1/public/config (Rückfall: VITE_DEMO_MODE). Vor der Antwort wird nicht zum Login geleitet.
  const { config, settled: configSettled } = usePublicConfig();
  const landingLang = landingLangOf(pathname);
  const landingPending = landingLang !== null && me.data === null && !configSettled;
  const showLanding = config.demoMode === "showcase" && landingLang !== null && me.data === null;
  const isPublic = isPublicPath(pathname) || showLanding;
  useDocumentTitle(
    showLanding && landingLang ? LANDING_TITLES[landingLang] : titleForPath(pathname),
  );

  // Anmeldung erzwingen bzw. eingeloggte Nutzer von /login wegleiten.
  useEffect(() => {
    if (me.isPending || landingPending) return;
    if (me.data === null && !isPublic) {
      // Zugriffsanfrage eines KI-Assistenten über die Anmeldung hinweg merken (ADR-0026).
      const request = new URLSearchParams(window.location.search).get("request");
      if (pathname === "/connect" && request) savePendingConnect(request);
      void navigate({ to: "/login" });
    }
    if (me.data && pathname === "/login") void navigate(afterSignIn());
  }, [me.isPending, landingPending, me.data, isPublic, pathname, navigate]);

  if (showLanding && landingLang)
    return (
      <Suspense fallback={<div className="min-h-dvh bg-bg" />}>
        <LandingRoute lang={landingLang} />
      </Suspense>
    );

  let content: React.JSX.Element;
  if (isPublic) content = <Outlet />;
  else if (me.isPending)
    content = (
      <div className="p-6" data-testid="loading">
        <Skeleton className="h-10 w-64" />
      </div>
    );
  else if (me.isError)
    content = (
      <div className="p-6">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  else if (!signedIn) content = <div />;
  else content = <Outlet />;

  return (
    <div data-testid="app-shell" className="flex min-h-dvh bg-bg text-text">
      {!focused && signedIn && (
        <nav
          aria-label={tx.common.mainNav}
          className="fixed inset-x-0 bottom-0 z-40 flex h-16 items-center justify-around border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] sm:sticky sm:inset-x-auto sm:top-0 sm:h-dvh sm:w-16 sm:shrink-0 sm:flex-col sm:justify-start sm:gap-2 sm:border-t-0 sm:border-r sm:py-3 sm:pb-0 sm:pl-[env(safe-area-inset-left)]"
        >
          <LogoLink className="hidden size-11 sm:mb-2 sm:flex" />
          {(me.data?.isAdmin ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS).map(
            ({ to, label, icon: Icon, testId }) => (
              <Link
                key={to}
                data-testid={testId}
                // Cast: Shell ist Teil des Router-Typs (zirkuläre Typableitung der Link-Pfade).
                to={to as "/"}
                aria-label={label}
                title={label}
                activeOptions={{ exact: to === "/" }}
                className={cn(
                  "flex size-11 items-center justify-center rounded-md text-muted outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
                  "data-[status=active]:bg-surface-2 data-[status=active]:text-accent",
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
              </Link>
            ),
          )}
        </nav>
      )}
      <main className={cn("flex min-w-0 flex-1 flex-col", !focused && signedIn && "pb-20 sm:pb-0")}>
        <AccountHost />
        {!online && (
          <div
            role="status"
            data-testid="offline-banner"
            className="flex items-center gap-2 bg-warning/15 px-4 py-2 text-small text-text"
          >
            <WifiOff className="size-4 text-warning" aria-hidden="true" />
            {tx.common.offlineBanner}
          </div>
        )}
        {content}
      </main>
      <Toaster />
    </div>
  );
}
