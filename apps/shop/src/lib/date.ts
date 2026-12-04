// The shop operates on Western Indonesian Time regardless of where the server runs.
export const SHOP_TIME_ZONE = 'Asia/Jakarta';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHOP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

interface JakartaParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
}

function jakartaParts(date: Date): JakartaParts {
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid date');
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(date)) parts[part.type] = part.value;
  return {
    year: parts.year ?? '',
    month: parts.month ?? '',
    day: parts.day ?? '',
    hour: parts.hour ?? '',
    minute: parts.minute ?? '',
  };
}

/** "30 Nov 2026, 16:55 WIB" */
export function formatDateTime(date: Date): string {
  const p = jakartaParts(date);
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${p.hour}:${p.minute} WIB`;
}

/** Calendar date in Jakarta as "YYYY-MM-DD". */
export function toJakartaDateKey(date: Date): string {
  const p = jakartaParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** True while `date` falls on or before `lastDay` ("YYYY-MM-DD") on the Jakarta calendar. */
export function isOnOrBeforeJakartaDay(date: Date, lastDay: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastDay)) throw new RangeError(`Invalid day: ${lastDay}`);
  return toJakartaDateKey(date) <= lastDay;
}
