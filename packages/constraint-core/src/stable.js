export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function numeric(value, field = 'value') {
  if (value === '' || value == null) throw new Error(`${field} is required`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${field} must be numeric`);
  return parsed;
}

export function optionalNumeric(value) {
  if (value === '' || value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function round(value, digits = 6) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Number(parsed.toFixed(digits));
}

// Strict ISO-8601 / RFC 3339 date-time: the zone (Z, or an offset of +-HH:MM or +-HHMM)
// must follow the time directly. Anything else is refused, because Date.parse falls back
// to locale-dependent formats that read the time in the machine's own zone; for example
// `14:00 01-08-2012` ends in `-2012`, which a suffix test would take for an offset.
const ISO_ZONED = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:([Zz])|([+-])(\d{2}):?(\d{2}))$/;

/** UTC milliseconds for a strict ISO-8601 time with a zone; throws on anything else. */
export function zonedIsoMillis(value, field = 'timestamp') {
  const raw = String(value ?? '').trim();
  const match = ISO_ZONED.exec(raw);
  if (!match) {
    throw new Error(`${field} requires Z or an explicit UTC offset (+HH:MM or +HHMM) directly after an ISO-8601 date and time`);
  }
  const [, y, mo, d, h, mi, s = '0', frac = '', z, sign, oh, om] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) {
    throw new Error(`${field} must be a valid timestamp`);
  }
  let offsetMinutes = 0;
  if (!z) {
    if (Number(oh) > 23 || Number(om) > 59) throw new Error(`${field} must be a valid timestamp`);
    offsetMinutes = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om));
  }
  const millis = Number(`${frac}000`.slice(0, 3));
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  utc.setUTCHours(hour, minute, second, millis);
  return utc.getTime() - offsetMinutes * 60_000;
}

export function canonicalTimestamp(value, field = 'timestamp') {
  return new Date(zonedIsoMillis(value, field)).toISOString().replace('.000Z', 'Z');
}

export function unixSeconds(value, field = 'timestamp') {
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) throw new Error(`${field} must be a valid timestamp`);
  return Math.floor(millis / 1000);
}

export async function sha256Hex(value) {
  const text = typeof value === 'string' ? value : stableStringify(value);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto SHA-256 is unavailable in this runtime');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function sum(values) {
  return round(values.reduce((total, value) => total + Number(value || 0), 0));
}
