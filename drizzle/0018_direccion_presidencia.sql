CREATE TABLE "task_skill" (
	"task_id" text NOT NULL,
	"skill_id" text NOT NULL,
	CONSTRAINT "task_skill_task_id_skill_id_pk" PRIMARY KEY("task_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "team_skill" (
	"team_id" text NOT NULL,
	"skill_id" text NOT NULL,
	CONSTRAINT "team_skill_team_id_skill_id_pk" PRIMARY KEY("team_id","skill_id")
);
--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "priority" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "priority" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "parent_task_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "depends_on_task_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "budget_micros" integer;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "interventions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "acceptance" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "pause_reason" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "president_managed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "max_active_tasks" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "task_budget_micros" integer DEFAULT 2000000;--> statement-breakpoint
ALTER TABLE "task_skill" ADD CONSTRAINT "task_skill_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_skill" ADD CONSTRAINT "task_skill_skill_id_skill_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skill"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_skill" ADD CONSTRAINT "team_skill_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_skill" ADD CONSTRAINT "team_skill_skill_id_skill_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skill"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_skill_skill_id_idx" ON "task_skill" USING btree ("skill_id");--> statement-breakpoint
CREATE INDEX "team_skill_skill_id_idx" ON "team_skill" USING btree ("skill_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_parent_task_id_task_id_fk" FOREIGN KEY ("parent_task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_parent_task_id_idx" ON "task" USING btree ("parent_task_id");--> statement-breakpoint
CREATE INDEX "task_team_status_idx" ON "task" USING btree ("team_id","status");