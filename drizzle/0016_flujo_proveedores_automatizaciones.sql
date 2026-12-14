CREATE TABLE "notification_webhook" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"kind" text DEFAULT 'generic' NOT NULL,
	"events" jsonb DEFAULT '["approval_needed","task_completed","task_failed"]'::jsonb NOT NULL,
	"encrypted_secret" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_error" text,
	"last_sent_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task_schedule" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"team_id" text NOT NULL,
	"title" text NOT NULL,
	"brief" text NOT NULL,
	"cron" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp with time zone,
	"next_run_at" timestamp with time zone NOT NULL,
	"last_task_id" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "provider_credential" ADD COLUMN "base_url" text;--> statement-breakpoint
ALTER TABLE "task_step" ADD COLUMN "depends_on" jsonb;--> statement-breakpoint
ALTER TABLE "task_step" ADD COLUMN "review_target" integer;--> statement-breakpoint
ALTER TABLE "task_step" ADD COLUMN "review_rounds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_webhook" ADD CONSTRAINT "notification_webhook_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_webhook" ADD CONSTRAINT "notification_webhook_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_schedule" ADD CONSTRAINT "task_schedule_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_schedule" ADD CONSTRAINT "task_schedule_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_schedule" ADD CONSTRAINT "task_schedule_last_task_id_task_id_fk" FOREIGN KEY ("last_task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_schedule" ADD CONSTRAINT "task_schedule_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_webhook_org_idx" ON "notification_webhook" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "task_schedule_org_idx" ON "task_schedule" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "task_schedule_due_idx" ON "task_schedule" USING btree ("enabled","next_run_at");