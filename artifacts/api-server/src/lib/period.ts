export interface PeriodRange {
  start: string; // inclusive YYYY-MM-DD
  end: string; // inclusive
  prevStart: string;
  prevEnd: string;
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  const c = new Date(d);
  c.setUTCDate(c.getUTCDate() + days);
  return c;
}

export function getPeriodRange(period: string, now = new Date()): PeriodRange {
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  if (period === "qtd") {
    const q = Math.floor(today.getUTCMonth() / 3);
    const start = new Date(Date.UTC(today.getUTCFullYear(), q * 3, 1));
    const days = Math.max(
      1,
      Math.round((today.getTime() - start.getTime()) / 86400000) + 1,
    );
    return {
      start: fmt(start),
      end: fmt(today),
      prevStart: fmt(addDays(start, -days)),
      prevEnd: fmt(addDays(start, -1)),
    };
  }
  const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
  const start = addDays(today, -(days - 1));
  return {
    start: fmt(start),
    end: fmt(today),
    prevStart: fmt(addDays(start, -days)),
    prevEnd: fmt(addDays(start, -1)),
  };
}
