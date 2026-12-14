// Motor puro de expresiones cron estándar de 5 campos en UTC: `minuto hora diaMes mes diaSemana`.
// Soporta `*`, `*/n`, `a`, `a-b`, `a-b/n` y listas `a,b,c`. Sin dependencias externas.

export type CronPreset = { id: string; cron: string };

export const CRON_PRESETS: readonly CronPreset[] = [
  { id: "daily_9", cron: "0 9 * * *" },
  { id: "weekdays_9", cron: "0 9 * * 1-5" },
  { id: "monday_8", cron: "0 8 * * 1" },
  { id: "every_6h", cron: "0 */6 * * *" },
];

type FieldRange = { min: number; max: number; normalize?: (v: number) => number };

const FIELDS: readonly FieldRange[] = [
  { min: 0, max: 59 }, // minuto
  { min: 0, max: 23 }, // hora
  { min: 1, max: 31 }, // día del mes
  { min: 1, max: 12 }, // mes
  { min: 0, max: 7, normalize: (v) => (v === 7 ? 0 : v) }, // día de la semana (0 y 7 = domingo)
];

function parseField(raw: string, range: FieldRange): Set<number> | null {
  const out = new Set<number>();
  const parts = raw.split(",");
  if (parts.length === 0) return null;
  for (const part of parts) {
    const [base, stepStr, extra] = part.split("/");
    if (extra !== undefined || !base) return null;
    const step = stepStr !== undefined ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step < 1 || step > range.max - range.min + 1) return null;

    let start: number;
    let end: number;
    if (base === "*") {
      start = range.min;
      end = range.max;
    } else if (base.includes("-")) {
      const [aStr, bStr, more] = base.split("-");
      if (more !== undefined || !aStr || !bStr) return null;
      start = Number(aStr);
      end = Number(bStr);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return null;
    } else {
      start = Number(base);
      if (!Number.isInteger(start)) return null;
      end = stepStr !== undefined ? range.max : start;
    }
    if (start < range.min || end > range.max) return null;
    for (let v = start; v <= end; v += step) {
      out.add(range.normalize ? range.normalize(v) : v);
    }
  }
  return out.size > 0 ? out : null;
}

export type ParsedCron = {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domWild: boolean;
  dowWild: boolean;
};

export function parseCron(expr: string): ParsedCron | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const parsed = parts.map((p, i) => parseField(p, FIELDS[i]));
  if (parsed.some((p) => p === null)) return null;
  const [minutes, hours, daysOfMonth, months, daysOfWeek] = parsed as Set<number>[];
  return {
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    domWild: parts[2] === "*",
    dowWild: parts[4] === "*",
  };
}

export function isValidCron(expr: string): boolean {
  return parseCron(expr) !== null;
}

function matchesDay(c: ParsedCron, dom: number, dow: number): boolean {
  if (c.domWild && c.dowWild) return true;
  if (c.domWild) return c.daysOfWeek.has(dow);
  if (c.dowWild) return c.daysOfMonth.has(dom);
  // Semántica estándar cron: si ambos DOM y DOW están restringidos, basta que coincida uno.
  return c.daysOfMonth.has(dom) || c.daysOfWeek.has(dow);
}

/**
 * Calcula la siguiente fecha UTC estrictamente posterior a `from` que cumple `expr`.
 * Busca hasta 4 años hacia delante (cubre años bisiestos). Devuelve null si la expresión es inválida o imposible.
 */
export function nextCronRun(expr: string, from: Date = new Date()): Date | null {
  const c = parseCron(expr);
  if (!c) return null;

  // Empezamos en el siguiente minuto exacto (segundos y ms a 0).
  const d = new Date(from.getTime());
  d.setUTCSeconds(0, 0);
  d.setUTCMinutes(d.getUTCMinutes() + 1);

  const maxYear = d.getUTCFullYear() + 4;
  while (d.getUTCFullYear() <= maxYear) {
    if (!c.months.has(d.getUTCMonth() + 1)) {
      d.setUTCMonth(d.getUTCMonth() + 1, 1);
      d.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!matchesDay(c, d.getUTCDate(), d.getUTCDay())) {
      d.setUTCDate(d.getUTCDate() + 1);
      d.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!c.hours.has(d.getUTCHours())) {
      d.setUTCHours(d.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!c.minutes.has(d.getUTCMinutes())) {
      d.setUTCMinutes(d.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    return d;
  }
  return null;
}
