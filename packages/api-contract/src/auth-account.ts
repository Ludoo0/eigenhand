import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";

export const Role = z.enum(["owner", "member"]);
export type Role = z.infer<typeof Role>;

export const ConsentKind = z.enum(["terms", "privacy", "handwriting_storage", "research_use"]);
export type ConsentKind = z.infer<typeof ConsentKind>;

export const Theme = z.enum(["system", "light", "dark"]);
export type Theme = z.infer<typeof Theme>;

export const MagicLinkBody = z.object({
  email: z.email().max(254),
  /** Zielpfad/-URL nach dem Einlösen (muss zum APP_ORIGIN passen, wird serverseitig geprüft) */
  callbackURL: z.string().max(500).optional(),
});
export type MagicLinkBody = z.infer<typeof MagicLinkBody>;

export const ConsentStatus = z.object({
  kind: ConsentKind,
  version: z.string(),
  granted: z.boolean(),
  profileId: Uuid.nullable(),
  createdAt: IsoDateTime,
});
export type ConsentStatus = z.infer<typeof ConsentStatus>;

export const Me = z.object({
  userId: z.string(),
  email: z.email(),
  displayName: z.string(),
  locale: z.string(),
  theme: Theme,
  accountId: Uuid,
  role: Role,
  consents: z.array(ConsentStatus),
});
export type Me = z.infer<typeof Me>;

export const PatchMeBody = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  locale: z.string().min(2).max(10).optional(),
  theme: Theme.optional(),
});
export type PatchMeBody = z.infer<typeof PatchMeBody>;

export const Member = z.object({
  userId: z.string(),
  email: z.email(),
  displayName: z.string(),
  role: Role,
  createdAt: IsoDateTime,
});
export type Member = z.infer<typeof Member>;

export const Invitation = z.object({
  id: Uuid,
  email: z.email(),
  role: z.literal("member"),
  expiresAt: IsoDateTime,
  acceptedAt: IsoDateTime.nullable(),
});
export type Invitation = z.infer<typeof Invitation>;

export const CreateInvitationBody = z.object({ email: z.email().max(254) });
export type CreateInvitationBody = z.infer<typeof CreateInvitationBody>;

const Usage = z.object({ used: z.number().int().nonnegative(), limit: z.number().int() });

export const Quota = z.object({
  profiles: Usage,
  documents: Usage,
  storageBytes: Usage,
});
export type Quota = z.infer<typeof Quota>;

export const Account = z.object({
  id: Uuid,
  name: z.string(),
  ownerUserId: z.string(),
  locale: z.string(),
  members: z.array(Member),
  invitations: z.array(Invitation),
  quota: Quota,
  deletionRequestedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type Account = z.infer<typeof Account>;

export const Consent = z.object({
  id: Uuid,
  kind: ConsentKind,
  version: z.string(),
  granted: z.boolean(),
  profileId: Uuid.nullable(),
  grantedByUserId: z.string(),
  createdAt: IsoDateTime,
});
export type Consent = z.infer<typeof Consent>;

export const ConsentBody = z.object({
  kind: ConsentKind,
  version: z.string().min(1).max(32),
  granted: z.boolean(),
  profileId: Uuid.optional(),
});
export type ConsentBody = z.infer<typeof ConsentBody>;

export const ConsentList = z.object({ items: z.array(Consent) });
export type ConsentList = z.infer<typeof ConsentList>;

/** Löschantrag mit Bestätigung (Spec 09). */
export const DeletionBody = z.object({ confirmName: z.string().min(1).max(120) });
export type DeletionBody = z.infer<typeof DeletionBody>;

export const Deletion = z.object({
  requestedAt: IsoDateTime,
  /** Ende der Karenzzeit, danach wird hart gelöscht. */
  effectiveAt: IsoDateTime,
});
export type Deletion = z.infer<typeof Deletion>;

export const AcceptInvitationResponse = z.object({ accountId: Uuid });
export type AcceptInvitationResponse = z.infer<typeof AcceptInvitationResponse>;
