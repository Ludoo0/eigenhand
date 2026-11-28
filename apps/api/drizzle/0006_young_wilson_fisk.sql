ALTER TABLE "documents" ADD COLUMN "field_options" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "exports" ADD COLUMN "field_overflows" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "worksheets" ADD COLUMN "analysis_error" text;--> statement-breakpoint
CREATE INDEX "pages_worksheet_idx" ON "pages" USING btree (("background"->>'worksheetId'));