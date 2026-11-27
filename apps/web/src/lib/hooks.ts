import {
  type CreateDocumentBody,
  type CreateExportBody,
  type CreateExportResponse,
  type CreateProfileBody,
  Document,
  DocumentSummary,
  Export,
  Job,
  Me,
  type PatchDocumentBody,
  type PatchMeBody,
  type PatchProfileBody,
  Profile,
  ProfileDetail,
  paginated,
  paths,
  SampleTemplateList,
} from "@gng/api-contract";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, isUnauthenticated } from "@/lib/api";

export const qk = {
  me: ["me"] as const,
  profiles: ["profiles"] as const,
  profile: (id: string) => ["profiles", id] as const,
  documents: ["documents"] as const,
  document: (id: string) => ["documents", id] as const,
  templates: ["sample-templates"] as const,
};

/** Aktueller Nutzer. 401 ergibt `data === null` (nicht angemeldet), keinen Fehler. */
export function useMe() {
  return useQuery({
    queryKey: qk.me,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await api(paths.me, { schema: Me });
      } catch (e) {
        if (isUnauthenticated(e)) return null;
        throw e;
      }
    },
  });
}

export function usePatchMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PatchMeBody) => api(paths.me, { method: "PATCH", body, schema: Me }),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useProfiles() {
  return useQuery({
    queryKey: qk.profiles,
    queryFn: async () => {
      const r = await api<{ items: unknown[] }>(paths.profiles.root);
      return r.items.map((p) => Profile.parse(p));
    },
  });
}

export function useProfile(id: string) {
  return useQuery({
    queryKey: qk.profile(id),
    queryFn: () => api(paths.profiles.byId(id), { schema: ProfileDetail }),
  });
}

export function useCreateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<CreateProfileBody> & { displayName: string }) =>
      api(paths.profiles.root, { method: "POST", body, schema: Profile }),
    onSuccess: async (created) => {
      // Veralteten (leeren) Cache sofort ersetzen, sonst leitet die Startseite zurück ins Onboarding.
      qc.setQueryData<Profile[]>(qk.profiles, (old) => [...(old ?? []), created]);
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.profiles }),
        qc.invalidateQueries({ queryKey: qk.me }),
      ]);
    },
  });
}

export function usePatchProfile(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PatchProfileBody) =>
      api(paths.profiles.byId(id), { method: "PATCH", body, schema: Profile }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.profile(id) });
      qc.invalidateQueries({ queryKey: qk.profiles });
    },
  });
}

export function useDeleteProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.profiles.byId(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.profiles }),
  });
}

export function useSampleTemplates() {
  return useQuery({
    queryKey: qk.templates,
    queryFn: () => api(paths.sampleTemplates, { schema: SampleTemplateList }),
  });
}

export function useDocuments(profileId?: string) {
  return useQuery({
    queryKey: [...qk.documents, { profileId: profileId ?? null }],
    queryFn: () => {
      const q = new URLSearchParams({ limit: "50" });
      if (profileId) q.set("profileId", profileId);
      return api(`${paths.documents.root}?${q}`, { schema: paginated(DocumentSummary) });
    },
  });
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: qk.document(id),
    queryFn: () => api(paths.documents.byId(id), { schema: Document }),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useCreateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      body: Pick<CreateDocumentBody, "profileId" | "background"> & Partial<CreateDocumentBody>,
    ) => api(paths.documents.root, { method: "POST", body, schema: Document }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.documents }),
  });
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.documents.byId(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.documents }),
  });
}

/** Direkter Aufruf (kein Hook), für Autosave im Editor. */
export const patchDocument = (id: string, body: PatchDocumentBody) =>
  api(paths.documents.byId(id), { method: "PATCH", body, schema: Document });

export const startExport = (documentId: string, format: CreateExportBody["format"]) =>
  api<CreateExportResponse>(paths.documents.exports(documentId), {
    method: "POST",
    body: { format },
  });

export const fetchExport = (id: string) => api(paths.exports.byId(id), { schema: Export });
export const fetchJob = (id: string) => api(paths.jobs.byId(id), { schema: Job });
