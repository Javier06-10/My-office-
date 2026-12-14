import { describe, expect, it } from "vitest";
import { formatWebhookPayload, signWebhookBody } from "./webhooks";

describe("webhooks", () => {
  const ev = {
    type: "approval_needed" as const,
    title: "Permiso pendiente · Equipo Web",
    body: "Un agente pide permiso para ejecutar github__create_issue.",
    url: "https://myoficina.app/es/office/teams/t1/tasks/k1",
    taskId: "k1",
    teamName: "Web",
  };

  it("formatea payloads nativos para Slack, Discord y genérico", () => {
    const slack = formatWebhookPayload("slack", ev);
    expect(String(slack.text)).toContain("Permiso pendiente");
    expect(Array.isArray(slack.blocks)).toBe(true);

    const discord = formatWebhookPayload("discord", ev);
    expect(discord.content).toBe(ev.title);
    expect((discord.embeds as { url: string; color: number }[])[0]).toMatchObject({ url: ev.url, color: 0xd97706 });

    const generic = formatWebhookPayload("generic", ev);
    expect(generic).toMatchObject({ source: "myoficina", event: "approval_needed", taskId: "k1", teamName: "Web" });
  });

  it("firma HMAC-SHA256 determinista", () => {
    const s1 = signWebhookBody("secreto", '{"a":1}');
    const s2 = signWebhookBody("secreto", '{"a":1}');
    expect(s1).toBe(s2);
    expect(s1.startsWith("sha256=")).toBe(true);
    expect(signWebhookBody("otro", '{"a":1}')).not.toBe(s1);
  });
});
