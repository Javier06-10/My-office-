CREATE TABLE "board_meeting" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"title" text NOT NULL,
	"brief" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"president_agent_id" text,
	"created_by" text,
	"recommendation" text,
	"proposals" jsonb,
	"decision" text,
	"created_tasks" jsonb,
	"error" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_meeting_message" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"meeting_id" text NOT NULL,
	"role" text NOT NULL,
	"agent_id" text,
	"team_id" text,
	"phase" text NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'done' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_meeting_team" (
	"meeting_id" text NOT NULL,
	"team_id" text NOT NULL,
	CONSTRAINT "board_meeting_team_meeting_id_team_id_pk" PRIMARY KEY("meeting_id","team_id")
);
--> statement-breakpoint
ALTER TABLE "office" ADD COLUMN "president_agent_id" text;--> statement-breakpoint
ALTER TABLE "board_meeting" ADD CONSTRAINT "board_meeting_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting" ADD CONSTRAINT "board_meeting_president_agent_id_agent_id_fk" FOREIGN KEY ("president_agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting" ADD CONSTRAINT "board_meeting_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting_message" ADD CONSTRAINT "board_meeting_message_meeting_id_board_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."board_meeting"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting_message" ADD CONSTRAINT "board_meeting_message_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting_message" ADD CONSTRAINT "board_meeting_message_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting_team" ADD CONSTRAINT "board_meeting_team_meeting_id_board_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."board_meeting"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_meeting_team" ADD CONSTRAINT "board_meeting_team_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_meeting_organization_id_idx" ON "board_meeting" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "board_meeting_president_agent_id_idx" ON "board_meeting" USING btree ("president_agent_id");--> statement-breakpoint
CREATE INDEX "board_meeting_message_meeting_id_idx" ON "board_meeting_message" USING btree ("meeting_id","id");--> statement-breakpoint
CREATE INDEX "board_meeting_message_agent_id_idx" ON "board_meeting_message" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "board_meeting_team_team_id_idx" ON "board_meeting_team" USING btree ("team_id");--> statement-breakpoint
ALTER TABLE "office" ADD CONSTRAINT "office_president_agent_id_agent_id_fk" FOREIGN KEY ("president_agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE no action;