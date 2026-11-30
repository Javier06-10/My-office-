ALTER TABLE "team" ADD COLUMN "category" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
-- Los equipos que ya existían con espacio de trabajo de código son de programación.
UPDATE "team" SET "category" = 'programming' WHERE "workspace" = true;
