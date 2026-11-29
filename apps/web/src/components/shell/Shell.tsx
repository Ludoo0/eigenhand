import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { FileText, Settings, ShieldCheck, Users, WifiOff } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { LogoLink } from "@/components/brand/Logo";
import { ErrorState, Skeleton } from "@/components/states";
import { Toaster } from "@/components/ui/sonner";
import { AccountHost } from "@/features/account/AccountHost";
import { useMe } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui";

const NAV_ITEMS = [
  { to: "/", label: "Dokumente", icon: FileText, testId: "nav-documents" },
  { to: "/profiles", label: "Profile", icon: Users, testId: "nav-profiles" },
  { to: "/settings", label: "Einstellungen", icon: Settings, testId: "nav-settings" },
] as const;

/** Nur für Instanz-Admins sichtbar; der Server prüft unabhängig (`requireAdmin`). */
const ADMIN_NAV_ITEM = {
  to: "/admin",
  label: "Verwaltung",
  icon: ShieldCheck,
  testId: "nav-admin",
} as const;

/** Öffentliche Pfade, die ohne Anmeldung erreichbar sind. */
const PUBLIC_PATHS = ["/login", "/auth/callback", "/privacy"];
const INVITATION_PATH = /^\/invitations\/[^/]+\/?$/;

/** Einladungsformular (ADR-0024): ohne Anmeldung erreichbar. */
export const isPublicPath = (pathname: string): boolean =>
  PUBLIC_PATHS.includes(pathname) || INVITATION_PATH.test(pathname);

/** Fokussierte Vollflächen-Ansichten ohne Rail. */
export function isFocusedPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/auth/callback" ||
    pathname === "/onboarding" ||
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
  const isPublic = isPublicPath(pathname);
  const signedIn = Boolean(me.data);

  // Anmeldung erzwingen bzw. eingeloggte Nutzer von /login wegleiten.
  useEffect(() => {
    if (me.isPending) return;
    if (me.data === null && !isPublic) void navigate({ to: "/login" });
    if (me.data && pathname === "/login") void navigate({ to: "/" });
  }, [me.isPending, me.data, isPublic, pathname, navigate]);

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
          aria-label="Hauptnavigation"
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
            Offline – Änderungen werden gespeichert, sobald du wieder online bist.
          </div>
        )}
        {content}
      </main>
      <Toaster />
    </div>
  );
}
