CREATE TABLE "account_keys" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"wrapped_dek" bytea NOT NULL,
	"kek_id" text DEFAULT 'k1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shredded_accounts" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"shredded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "glyph_variants" ALTER COLUMN "strokes" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sample_cells" ALTER COLUMN "strokes" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "glyph_variants" ADD COLUMN "strokes_enc" bytea;--> statement-breakpoint
ALTER TABLE "sample_cells" ADD COLUMN "strokes_enc" bytea;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_active_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "inactivity_notice_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_keys" ADD CONSTRAINT "account_keys_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
UPDATE "user" SET "last_active_at" = COALESCE((SELECT max("session"."created_at") FROM "session" WHERE "session"."user_id" = "user"."id"), "user"."created_at");
