/** Tipos y constantes puras de webhooks (compartido entre servidor y cliente). */

export const WEBHOOK_KINDS = ["generic", "slack", "discord"] as const;
export type WebhookKind = (typeof WEBHOOK_KINDS)[number];

export const WEBHOOK_EVENTS = ["approval_needed", "task_completed", "task_failed", "budget_alert"] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export function isWebhookKind(v: string): v is WebhookKind {
  return (WEBHOOK_KINDS as readonly string[]).includes(v);
}

export function isWebhookEvent(v: string): v is WebhookEventType {
  return (WEBHOOK_EVENTS as readonly string[]).includes(v);
}

export type NotificationEvent = {
  type: WebhookEventType;
  title: string;
  body: string;
  url?: string;
  taskId?: string;
  teamName?: string;
};

/** Construye el cuerpo JSON en el formato nativo de Slack, Discord o genérico. Función pura. */
export function formatWebhookPayload(kind: WebhookKind, event: NotificationEvent): Record<string, unknown> {
  const linkLine = event.url ? `\n${event.url}` : "";
  const fullText = `${event.title}\n${event.body}${linkLine}`;
  if (kind === "slack") {
    return {
      text: fullText,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*${event.title}*\n${event.body}` } },
        ...(event.url
          ? [{ type: "context", elements: [{ type: "mrkdwn", text: `<${event.url}|Abrir en MyOficina>` }] }]
          : []),
      ],
    };
  }
  if (kind === "discord") {
    const color = event.type === "task_failed" ? 0xdc2626 : event.type === "approval_needed" || event.type === "budget_alert" ? 0xd97706 : 0x16a34a;
    return {
      content: event.title,
      embeds: [
        {
          title: event.title,
          description: event.body,
          ...(event.url ? { url: event.url } : {}),
          color,
        },
      ],
    };
  }
  return {
    source: "myoficina",
    event: event.type,
    title: event.title,
    body: event.body,
    url: event.url ?? null,
    taskId: event.taskId ?? null,
    teamName: event.teamName ?? null,
    sentAt: new Date().toISOString(),
  };
}
