ALTER TABLE "agent" ADD COLUMN "category" text;--> statement-breakpoint
-- Los agentes que ya están en equipos toman el área de su equipo (si no es "otra").
UPDATE "agent" SET "category" = t."category"
FROM "team_member" tm
JOIN "team" t ON t."id" = tm."team_id"
WHERE tm."agent_id" = "agent"."id" AND "agent"."category" IS NULL AND t."category" <> 'other';
