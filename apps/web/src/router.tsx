import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Shell } from "@/components/shell/Shell";
import { AdminPage } from "@/routes/admin";
import { AuthCallbackPage } from "@/routes/auth-callback";
import { ConsentPage } from "@/routes/consent";
import { DocumentEditorPage } from "@/routes/document-editor";
import { DocumentWorksheetPage } from "@/routes/document-worksheet";
import { HomePage } from "@/routes/home";
import { InvitationAcceptPage } from "@/routes/invitation-accept";
import { LoginPage } from "@/routes/login";
import { OnboardingPage } from "@/routes/onboarding";
import { PrivacyPage } from "@/routes/privacy";
import { ProfileDetailPage } from "@/routes/profile-detail";
import { ProfileRecordPage } from "@/routes/profile-record";
import { ProfilesPage } from "@/routes/profiles";
import { SettingsPage } from "@/routes/settings";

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
  page("/profiles/$id", ProfileDetailPage),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/profiles/$id/record",
    component: ProfileRecordPage,
    /** chars: Zeichen, die zuerst geschrieben werden sollen (Direktsprung aus dem Editor, REQ-UX-006). set: Vorlagen-Key. */
    validateSearch: (s: Record<string, unknown>): RecordSearch => ({
      ...(typeof s.chars === "string" ? { chars: s.chars } : {}),
      ...(typeof s.set === "string" ? { set: s.set } : {}),
      ...(typeof s.back === "string" ? { back: s.back } : {}),
    }),
  }),
  page("/documents/$id", DocumentEditorPage),
  page("/documents/$id/worksheet", DocumentWorksheetPage),
  page("/settings", SettingsPage),
  page("/admin", AdminPage),
  page("/consent", ConsentPage),
  page("/privacy", PrivacyPage),
  page("/invitations/$token", InvitationAcceptPage),
]);

export const router = createRouter({ routeTree, defaultPreload: "intent" });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
