import {
  AcceptInvitationResponse,
  Account,
  AdminAccountList,
  AdminInvitation,
  AdminInvitationList,
  AdminUserList,
  type ConsentBody,
  type CreateAdminInvitationBody,
  CurrentConsents,
  DataExport,
  DataExportAccepted,
  type Deletion,
  DeletionStatus,
  Invitation,
  InvitationInfo,
  InvitationList,
  LoginCodeIssued,
  Member,
  MemberList,
  paths,
  type Role,
  SessionList,
} from "@gng/api-contract";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, isApiError } from "@/lib/api";
import { qk } from "@/lib/hooks";
import { withReauth } from "@/lib/reauth";

export const ak = {
  account: ["account"] as const,
  members: ["account", "members"] as const,
  invitations: ["account", "invitations"] as const,
  sessions: ["sessions"] as const,
  consents: ["consents", "current"] as const,
  dataExport: ["account", "data-export"] as const,
  deletion: ["account", "deletion"] as const,
  adminAccounts: ["admin", "accounts"] as const,
};

export const useAccount = (enabled = true) =>
  useQuery({
    queryKey: ak.account,
    enabled,
    queryFn: () => api(paths.account.root, { schema: Account }),
  });

export const useMembers = () =>
  useQuery({
    queryKey: ak.members,
    queryFn: async () => (await api(paths.account.members, { schema: MemberList })).items,
  });

/** Nur für owner aufrufen (403 für Mitglieder). */
export const useInvitations = (enabled: boolean) =>
  useQuery({
    queryKey: ak.invitations,
    enabled,
    queryFn: async () => (await api(paths.account.invitations, { schema: InvitationList })).items,
  });

export function useInviteMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: string) =>
      api(paths.account.invitations, { method: "POST", body: { email }, schema: Invitation }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.invitations }),
  });
}

export function useRevokeInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.account.invitationById(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.invitations }),
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      withReauth(() => api(paths.account.memberById(userId), { method: "DELETE" })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.account }),
  });
}

export function useChangeMemberRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: string; role: Role }) =>
      withReauth(() =>
        api(paths.account.memberById(v.userId), {
          method: "PATCH",
          body: { role: v.role },
          schema: Member,
        }),
      ),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ak.account }),
        qc.invalidateQueries({ queryKey: qk.me }),
      ]);
    },
  });
}

export function useAcceptInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      api(paths.invitations.accept(token), { method: "POST", schema: AcceptInvitationResponse }),
    onSuccess: async () => {
      qc.removeQueries({ queryKey: ak.account });
      await qc.invalidateQueries({ queryKey: qk.me });
    },
  });
}

export const useSessions = () =>
  useQuery({
    queryKey: ak.sessions,
    queryFn: async () => (await api(paths.sessions.root, { schema: SessionList })).items,
  });

export function useEndSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.sessions.byId(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.sessions }),
  });
}

export function useEndOtherSessions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api(paths.sessions.root, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.sessions }),
  });
}

/** Nur für den Inhaber (403 für Mitglieder): mit `enabled = false` entsteht kein Request. */
export const useCurrentConsents = (enabled = true) =>
  useQuery({
    queryKey: ak.consents,
    enabled,
    queryFn: async () =>
      (await api(paths.account.consentsCurrent, { schema: CurrentConsents })).items,
  });

export function useSetConsent() {
  const qc = useQueryClient();
  return useMutation({
    // Widerruf verlangt frische Authentifizierung (REAUTH_REQUIRED_ENDPOINTS).
    mutationFn: (body: ConsentBody) =>
      withReauth(() => api(paths.account.consents, { method: "POST", body })),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ak.consents }),
        qc.invalidateQueries({ queryKey: qk.me }),
      ]);
    },
  });
}

/** Letzter Datenexport; 404 = noch keiner (data === null). Pollt, solange er läuft. */
export const useDataExport = () =>
  useQuery({
    queryKey: ak.dataExport,
    queryFn: async (): Promise<DataExport | null> => {
      try {
        return await api(paths.account.dataExport, { schema: DataExport });
      } catch (e) {
        if (isApiError(e) && e.status === 404) return null;
        throw e;
      }
    },
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "queued" || s === "running" ? 3000 : false;
    },
  });

export function useStartDataExport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      withReauth(() =>
        api(paths.account.dataExport, { method: "POST", body: {}, schema: DataExportAccepted }),
      ),
    onSuccess: (r) => qc.setQueryData(ak.dataExport, r.dataExport),
  });
}

export const useDeletion = (enabled: boolean) =>
  useQuery({
    queryKey: ak.deletion,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Deletion | null> =>
      (await api(paths.account.deletion, { schema: DeletionStatus })).deletion,
  });

export function useRequestDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (confirmName: string) =>
      withReauth(() => api(paths.account.deletion, { method: "POST", body: { confirmName } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.deletion }),
  });
}

export function useCancelDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api(paths.account.deletion, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.deletion }),
  });
}

export const useAdminAccounts = (enabled: boolean) =>
  useQuery({
    queryKey: ak.adminAccounts,
    enabled,
    queryFn: async () => (await api(paths.admin.accounts, { schema: AdminAccountList })).items,
  });

export function useToggleAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; disable: boolean }) =>
      api(v.disable ? paths.admin.accountDisable(v.id) : paths.admin.accountEnable(v.id), {
        method: "POST",
        body: {},
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.adminAccounts }),
  });
}

// ---- Admin-Bereich (/admin)

export const adminKeys = {
  users: ["admin", "users"] as const,
  invitations: ["admin", "invitations"] as const,
};

export const useAdminUsers = (enabled: boolean) =>
  useQuery({
    queryKey: adminKeys.users,
    enabled,
    queryFn: async () => (await api(paths.admin.users, { schema: AdminUserList })).items,
  });

export const useAdminInvitations = (enabled: boolean) =>
  useQuery({
    queryKey: adminKeys.invitations,
    enabled,
    queryFn: async () =>
      (await api(paths.admin.invitations, { schema: AdminInvitationList })).items,
  });

export function useCreateAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAdminInvitationBody) =>
      api(paths.admin.invitations, { method: "POST", body, schema: AdminInvitation }),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.invitations }),
  });
}

export function useRevokeAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.admin.invitationById(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.invitations }),
  });
}

export function useToggleUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; disable: boolean }) =>
      api(v.disable ? paths.admin.userDisable(v.id) : paths.admin.userEnable(v.id), {
        method: "POST",
        body: {},
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.users }),
  });
}

export function useSignOutUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; resetPasskeys: boolean }) =>
      withReauth(() =>
        api(paths.admin.userSignOut(v.id), {
          method: "POST",
          body: { resetPasskeys: v.resetPasskeys },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.users }),
  });
}

export function useIssueLoginCode() {
  return useMutation({
    mutationFn: (userId: string) =>
      withReauth(() =>
        api(paths.admin.userLoginCode(userId), {
          method: "POST",
          body: {},
          schema: LoginCodeIssued,
        }),
      ),
  });
}

export function useAdminRequestDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; confirmName: string }) =>
      withReauth(() =>
        api(paths.admin.accountDeletion(v.id), {
          method: "POST",
          body: { confirmName: v.confirmName },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.adminAccounts }),
  });
}

export function useAdminCancelDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.admin.accountDeletion(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.adminAccounts }),
  });
}

/** Einmal-Link für das eigene Konto (Owner), ohne feste Adresse. */
export function useCreateOwnerLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api(paths.account.invitations, { method: "POST", body: {}, schema: Invitation }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ak.invitations }),
  });
}

/** Öffentliche Kurzinfo zu einem Einladungs-Token (404 = ungültig/abgelaufen/verbraucht → null). */
export const useInvitationInfo = (token: string | null) =>
  useQuery({
    queryKey: ["invitation-info", token],
    enabled: token !== null,
    retry: false,
    queryFn: async (): Promise<InvitationInfo | null> => {
      try {
        return await api(paths.invitations.info(token ?? ""), { schema: InvitationInfo });
      } catch (e) {
        if (isApiError(e) && e.status === 404) return null;
        throw e;
      }
    },
  });
