ALTER TABLE "invitations" ADD COLUMN "email_code_hash" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "email_code_email" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "email_code_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "email_code_attempts" integer DEFAULT 0 NOT NULL;