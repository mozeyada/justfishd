// Display-only formatting. Money stays integer AUD cents end to end
// (AGENTS.md rule 5); this formats cents without floating point.
export function formatAudCents(cents: number): string {
  const dollars = Math.trunc(cents / 100);
  const remainder = Math.abs(cents % 100);
  return `${dollars < 0 ? '-' : ''}$${Math.abs(dollars)}.${String(remainder).padStart(2, '0')}`;
}

// Mirrors domain itemTotalCents (round half up, integer math only). The
// price-per-kg bound keeps the product well inside the safe integer range.
export function itemTotalCentsOf(pricePerKgCents: number, grams: number): number {
  return Math.round((pricePerKgCents * grams) / 1000);
}

export function formatPerKg(centsPerKg: number): string {
  return `${formatAudCents(centsPerKg)}/kg`;
}

export function formatGrams(grams: number): string {
  return `${grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`}`;
}

const BRISBANE_TIME_ZONE = 'Australia/Brisbane';

const brisbaneDateTime = new Intl.DateTimeFormat('en-AU', {
  timeZone: BRISBANE_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatBrisbaneDateTime(iso: string): string {
  return brisbaneDateTime.format(new Date(iso));
}

export function formatPickupWindow(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const time = new Intl.DateTimeFormat('en-AU', {
    timeZone: BRISBANE_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  });
  const day = new Intl.DateTimeFormat('en-AU', {
    timeZone: BRISBANE_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  // L5 windows may cross Brisbane midnight; name the end date only when it
  // differs from the start date so "10:00 pm–12:00 am" stays unambiguous.
  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: BRISBANE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const sameDay = dateKey.format(start) === dateKey.format(end);
  return sameDay
    ? `${day.format(start)} ${time.format(start)}–${time.format(end)}`
    : `${day.format(start)} ${time.format(start)}–${day.format(end)} ${time.format(end)}`;
}
