const isoFormatterCache = new Map();

function formatter(timeZone) {
  if (!isoFormatterCache.has(timeZone)) {
    isoFormatterCache.set(timeZone, new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }));
  }
  return isoFormatterCache.get(timeZone);
}

export function isoDateInTimeZone(date = new Date(), timeZone) {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function parseIsoDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addYears(value, years) {
  const date = parseIsoDate(value);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
}

export function addDays(value, days) {
  const date = parseIsoDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(start, end) {
  return Math.floor((parseIsoDate(end) - parseIsoDate(start)) / 86_400_000);
}

export function displayDate(iso, timeZone) {
  const date = new Date(`${iso}T12:00:00Z`);
  return {
    // `iso` is already the calendar date in `timeZone`. Format its components
    // in UTC so zones ahead of UTC cannot shift the label into tomorrow.
    weekday: new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "long" }).format(date),
    date: new Intl.DateTimeFormat("en", { timeZone: "UTC", day: "numeric", month: "long" }).format(date)
  };
}

export function formatCalendarDate(iso, locales = navigator.languages) {
  const date = new Date(`${iso}T12:00:00Z`);
  const formatted = new Intl.DateTimeFormat(locales, {
    timeZone: "UTC",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).format(date);
  return formatted.charAt(0).toLocaleUpperCase(locales) + formatted.slice(1);
}

export function millisecondsUntilDateChanges(timeZone) {
  const current = isoDateInTimeZone(new Date(), timeZone);
  let low = Date.now();
  let high = low + 36 * 60 * 60 * 1000;
  while (high - low > 1000) {
    const mid = Math.floor((low + high) / 2);
    if (isoDateInTimeZone(new Date(mid), timeZone) === current) low = mid;
    else high = mid;
  }
  return Math.max(1000, high - Date.now());
}
