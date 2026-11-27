/** Pfadkonstanten für alle Endpunkte (Spec 07 §3). */
export const API_PREFIX = "/api/v1";
export const AUTH_PREFIX = "/api/auth";

const v1 = (p: string): string => `${API_PREFIX}${p}`;

export const paths = {
  auth: {
    magicLink: `${AUTH_PREFIX}/sign-in/magic-link`,
    magicLinkVerify: `${AUTH_PREFIX}/magic-link/verify`,
    passkey: `${AUTH_PREFIX}/passkey`,
    signOut: `${AUTH_PREFIX}/sign-out`,
    loginCodeRedeem: `${AUTH_PREFIX}/login-code/redeem`,
  },
  me: v1("/me"),
  sessions: {
    root: v1("/me/sessions"),
    byId: (id: string) => v1(`/me/sessions/${id}`),
  },
  admin: {
    accounts: v1("/admin/accounts"),
    accountDisable: (id: string) => v1(`/admin/accounts/${id}/disable`),
    accountEnable: (id: string) => v1(`/admin/accounts/${id}/enable`),
    accountDeletion: (id: string) => v1(`/admin/accounts/${id}/deletion`),
    users: v1("/admin/users"),
    userDisable: (id: string) => v1(`/admin/users/${id}/disable`),
    userEnable: (id: string) => v1(`/admin/users/${id}/enable`),
    userSignOut: (id: string) => v1(`/admin/users/${id}/sign-out`),
    userLoginCode: (id: string) => v1(`/admin/users/${id}/login-code`),
    invitations: v1("/admin/invitations"),
    invitationById: (id: string) => v1(`/admin/invitations/${id}`),
  },
  account: {
    root: v1("/account"),
    members: v1("/account/members"),
    invitations: v1("/account/invitations"),
    invitationById: (id: string) => v1(`/account/invitations/${id}`),
    memberById: (userId: string) => v1(`/account/members/${userId}`),
    consents: v1("/account/consents"),
    consentsCurrent: v1("/account/consents/current"),
    dataExport: v1("/account/data-export"),
    dataExportFile: v1("/account/data-export/file"),
    deletion: v1("/account/deletion"),
  },
  invitations: {
    accept: (token: string) => v1(`/invitations/${token}/accept`),
    info: (token: string) => v1(`/invitations/${token}`),
  },
  profiles: {
    root: v1("/profiles"),
    byId: (id: string) => v1(`/profiles/${id}`),
    sampleSessions: (id: string) => v1(`/profiles/${id}/sample-sessions`),
    glyphLibrary: (id: string) => v1(`/profiles/${id}/glyph-library`),
    glyphLibraryVersions: (id: string) => v1(`/profiles/${id}/glyph-library/versions`),
    activateVersion: (id: string, version: number) =>
      v1(`/profiles/${id}/glyph-library/versions/${version}/activate`),
    coverage: (id: string) => v1(`/profiles/${id}/coverage`),
  },
  sampleTemplates: v1("/sample-templates"),
  sampleSessions: {
    byId: (id: string) => v1(`/sample-sessions/${id}`),
    cell: (id: string, cellKey: string) =>
      v1(`/sample-sessions/${id}/cells/${encodeURIComponent(cellKey)}`),
    complete: (id: string) => v1(`/sample-sessions/${id}/complete`),
  },
  glyphVariants: {
    byId: (id: string) => v1(`/glyph-variants/${id}`),
  },
  documents: {
    root: v1("/documents"),
    byId: (id: string) => v1(`/documents/${id}`),
    duplicate: (id: string) => v1(`/documents/${id}/duplicate`),
    pages: (id: string) => v1(`/documents/${id}/pages`),
    pageById: (id: string, pageId: string) => v1(`/documents/${id}/pages/${pageId}`),
    exports: (id: string) => v1(`/documents/${id}/exports`),
  },
  worksheets: {
    root: v1("/worksheets"),
    byId: (id: string) => v1(`/worksheets/${id}`),
    pageImage: (id: string, n: number) => v1(`/worksheets/${id}/pages/${n}/image`),
    rectify: (id: string) => v1(`/worksheets/${id}/rectify`),
    fields: (id: string) => v1(`/worksheets/${id}/fields`),
    fieldById: (id: string, fieldId: string) => v1(`/worksheets/${id}/fields/${fieldId}`),
  },
  exports: {
    byId: (id: string) => v1(`/exports/${id}`),
    file: (id: string) => v1(`/exports/${id}/file`),
  },
  jobs: {
    byId: (id: string) => v1(`/jobs/${id}`),
    events: (id: string) => v1(`/jobs/${id}/events`),
  },
  ops: {
    healthz: "/healthz",
    readyz: "/readyz",
    metrics: "/metrics",
  },
} as const;

/** Router-Muster (Hono-Syntax mit :param), relativ zu API_PREFIX. */
export const routePatterns = {
  invitationById: "/account/invitations/:id",
  memberById: "/account/members/:userId",
  sessionById: "/me/sessions/:id",
  adminAccountDisable: "/admin/accounts/:id/disable",
  adminAccountEnable: "/admin/accounts/:id/enable",
  invitationAccept: "/invitations/:token/accept",
  invitationInfo: "/invitations/:token",
  adminAccountDeletion: "/admin/accounts/:id/deletion",
  adminUserDisable: "/admin/users/:id/disable",
  adminUserEnable: "/admin/users/:id/enable",
  adminUserSignOut: "/admin/users/:id/sign-out",
  adminUserLoginCode: "/admin/users/:id/login-code",
  adminInvitationById: "/admin/invitations/:id",
  profileById: "/profiles/:id",
  profileSampleSessions: "/profiles/:id/sample-sessions",
  profileGlyphLibrary: "/profiles/:id/glyph-library",
  profileGlyphLibraryVersions: "/profiles/:id/glyph-library/versions",
  profileActivateVersion: "/profiles/:id/glyph-library/versions/:v/activate",
  profileCoverage: "/profiles/:id/coverage",
  sampleSessionById: "/sample-sessions/:id",
  sampleSessionCell: "/sample-sessions/:id/cells/:cellKey",
  sampleSessionComplete: "/sample-sessions/:id/complete",
  glyphVariantById: "/glyph-variants/:id",
  documentById: "/documents/:id",
  documentDuplicate: "/documents/:id/duplicate",
  documentPages: "/documents/:id/pages",
  documentPageById: "/documents/:id/pages/:pageId",
  documentExports: "/documents/:id/exports",
  worksheetById: "/worksheets/:id",
  worksheetPageImage: "/worksheets/:id/pages/:n/image",
  worksheetRectify: "/worksheets/:id/rectify",
  worksheetFields: "/worksheets/:id/fields",
  worksheetFieldById: "/worksheets/:id/fields/:fieldId",
  exportById: "/exports/:id",
  exportFile: "/exports/:id/file",
  jobById: "/jobs/:id",
  jobEvents: "/jobs/:id/events",
} as const;
