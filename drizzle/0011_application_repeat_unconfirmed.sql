CREATE UNIQUE INDEX IF NOT EXISTS "application_workspace_job_confirmed_email_unique" ON "application" USING btree ("workspace_id","job_id","applicant_email") WHERE "application"."email_confirmed" is distinct from false;--> statement-breakpoint
ALTER TABLE "application" DROP CONSTRAINT IF EXISTS "application_workspace_job_email_unique";
