import { describe, expect, it } from "vitest";
import { isValidCron, nextCronRun } from "./cron";

describe("cron UTC", () => {
  it("valida expresiones estándar y rechaza basura", () => {
    expect(isValidCron("0 9 * * 1-5")).toBe(true);
    expect(isValidCron("*/15 * * * *")).toBe(true);
    expect(isValidCron("30 8,18 1,15 * *")).toBe(true);
    expect(isValidCron("0 0 * * 7")).toBe(true); // 7 = domingo
    expect(isValidCron("60 * * * *")).toBe(false);
    expect(isValidCron("* * *")).toBe(false);
    expect(isValidCron("0 25 * * *")).toBe(false);
    expect(isValidCron("*/0 * * * *")).toBe(false);
  });

  it("calcula el siguiente disparo correctamente (minutos, días laborables y salto de mes)", () => {
    // Viernes 2026-12-11 09:00 UTC → siguiente 0 9 * * 1-5 es lunes 2026-12-14 09:00 UTC
    const fri = new Date("2026-12-11T09:00:00Z");
    expect(nextCronRun("0 9 * * 1-5", fri)?.toISOString()).toBe("2026-12-14T09:00:00.000Z");

    // Cada 15 minutos desde 10:07 → 10:15
    expect(nextCronRun("*/15 * * * *", new Date("2026-12-14T10:07:30Z"))?.toISOString()).toBe("2026-12-14T10:15:00.000Z");

    // 31 de febrero no existe → debe saltar al 31 de marzo (si no restringe mes) o devolver null si es "0 0 31 2 *"
    expect(nextCronRun("0 0 31 2 *", new Date("2026-01-01T00:00:00Z"))).toBeNull();
  });
});
