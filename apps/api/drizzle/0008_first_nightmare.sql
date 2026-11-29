-- ADR-0022 (ein Nutzer, ein Konto): Mitglieds-Einladungen entfallen ersatzlos.
-- Mehrfach-Mitgliedschaften gibt es in den Daten nicht (vorab bereinigt); sonst würde der Unique-Index unten scheitern.
-- Die Spalten account_members.role und invitations.kind/role/account_id bleiben vorerst bestehen.
DELETE FROM "invitations" WHERE "kind" = 'member';--> statement-breakpoint
DROP INDEX "account_members_user_id_idx";--> statement-breakpoint
ALTER TABLE "invitations" ALTER COLUMN "kind" SET DEFAULT 'account';--> statement-breakpoint
CREATE UNIQUE INDEX "account_members_user_id_uq" ON "account_members" USING btree ("user_id");