import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Navigate,
  redirect,
} from "@tanstack/react-router";
import { Shell } from "@/components/shell/Shell";
import { AuthCallbackPage } from "@/routes/auth-callback";
import { ConsentPage } from "@/routes/consent";
import { HomePage } from "@/routes/home";
import { InvitationAcceptPage } from "@/routes/invitation-accept";
import { LoginPage } from "@/routes/login";
import { OnboardingPage } from "@/routes/onboarding";
import { PrivacyPage } from "@/routes/privacy";
import { ProfilesPage } from "@/routes/profiles";

export interface RecordSearch {
  chars?: string;
  set?: string;
  /** Rückkehrpfad, z. B. /documents/<id> */
  back?: string;
}

const rootRoute = createRootRoute({ component: Shell });

const page = (path: string, component: () => React.JSX.Element) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const routeTree = rootRoute.addChildren([
  page("/login", LoginPage),
  page("/auth/callback", AuthCallbackPage),
  page("/onboarding", OnboardingPage),
  page("/", HomePage),
  page("/profiles", ProfilesPage),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/profiles/$id",
    component: lazyRouteComponent(() => import("@/routes/profile-detail"), "ProfileDetailPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/profiles/$id/record",
    component: lazyRouteComponent(() => import("@/routes/profile-record"), "ProfileRecordPage"),
    /** chars: Zeichen, die zuerst geschrieben werden sollen (Direktsprung aus dem Editor, REQ-UX-006). set: Vorlagen-Key. */
    validateSearch: (s: Record<string, unknown>): RecordSearch => ({
      ...(typeof s.chars === "string" ? { chars: s.chars } : {}),
      ...(typeof s.set === "string" ? { set: s.set } : {}),
      ...(typeof s.back === "string" ? { back: s.back } : {}),
    }),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/documents/$id",
    component: lazyRouteComponent(() => import("@/routes/document-editor"), "DocumentEditorPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/documents/$id/worksheet",
    // Arbeitsblatt-Modus lazy: hält den Haupt-Chunk klein
    component: lazyRouteComponent(
      () => import("@/routes/document-worksheet"),
      "DocumentWorksheetPage",
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: lazyRouteComponent(() => import("@/routes/settings"), "SettingsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/admin",
    component: lazyRouteComponent(() => import("@/routes/admin"), "AdminPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/connect",
    component: lazyRouteComponent(() => import("@/routes/connect"), "ConnectPage"),
    /** request: signierte Zugriffsanfrage eines KI-Assistenten (ADR-0026) */
    validateSearch: (s: Record<string, unknown>): { request?: string } =>
      typeof s.request === "string" ? { request: s.request } : {},
  }),
  page("/consent", ConsentPage),
  page("/privacy", PrivacyPage),
  page("/invitations/$token", InvitationAcceptPage),
  // Englische Startseite (ADR-0027): Besucher bedient der Shell bzw. das Gateway; Angemeldete landen in der App.
  page("/en", () => <Navigate to="/" replace />),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/en/privacy",
    beforeLoad: () => {
      throw redirect({ to: "/privacy" });
    },
  }),
]);

export const router = createRouter({ routeTree, defaultPreload: "intent" });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
