ALTER TABLE "staff_invitation" ADD COLUMN IF NOT EXISTS "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_invitation" ADD COLUMN IF NOT EXISTS "email_status" text;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN IF NOT EXISTS "logo" "bytea";--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN IF NOT EXISTS "logo_updated_at" timestamp with time zone;