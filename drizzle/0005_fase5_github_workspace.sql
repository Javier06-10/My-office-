CREATE TABLE "github_installation" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"installation_id" text NOT NULL,
	"account_login" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task_change" (
	"task_id" text NOT NULL,
	"path" text NOT NULL,
	"content" text,
	"base_content" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_change_task_id_path_pk" PRIMARY KEY("task_id","path")
);
--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "base_sha" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "workspace" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "repo_full_name" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "base_branch" text;--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "auto_pr" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "github_installation" ADD CONSTRAINT "github_installation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_installation" ADD CONSTRAINT "github_installation_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_change" ADD CONSTRAINT "task_change_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;