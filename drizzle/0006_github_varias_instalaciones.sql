-- La PK antigua era solo organization_id (nombre por defecto de Postgres: <tabla>_pkey).
ALTER TABLE "github_installation" DROP CONSTRAINT "github_installation_pkey";--> statement-breakpoint
ALTER TABLE "github_installation" ADD CONSTRAINT "github_installation_organization_id_installation_id_pk" PRIMARY KEY("organization_id","installation_id");--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "github_installation_id" text;
