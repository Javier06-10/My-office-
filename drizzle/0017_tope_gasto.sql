CREATE TABLE "organization_budget" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"monthly_limit_micros" bigint,
	"monthly_token_limit" bigint,
	"alert_percent" integer DEFAULT 80 NOT NULL,
	"last_alert" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_webhook" ALTER COLUMN "events" SET DEFAULT '["approval_needed","task_completed","task_failed","budget_alert"]'::jsonb;--> statement-breakpoint
ALTER TABLE "organization_budget" ADD CONSTRAINT "organization_budget_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_budget" ADD CONSTRAINT "organization_budget_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;