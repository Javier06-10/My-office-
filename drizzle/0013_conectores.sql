CREATE TABLE "team_mcp_server" (
	"team_id" text NOT NULL,
	"mcp_server_id" text NOT NULL,
	CONSTRAINT "team_mcp_server_team_id_mcp_server_id_pk" PRIMARY KEY("team_id","mcp_server_id")
);
--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "catalog_id" text;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "auth_type" text DEFAULT 'headers' NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "encrypted_oauth" text;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "status" text DEFAULT 'connected' NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "mcp_server" ADD COLUMN "last_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "team_mcp_server" ADD CONSTRAINT "team_mcp_server_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_mcp_server" ADD CONSTRAINT "team_mcp_server_mcp_server_id_mcp_server_id_fk" FOREIGN KEY ("mcp_server_id") REFERENCES "public"."mcp_server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_mcp_server_mcp_server_id_idx" ON "team_mcp_server" USING btree ("mcp_server_id");