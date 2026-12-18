/**
 * Client-side form checks. They mirror the API's zod schemas (`apps/api/src/modules/auth/auth.schema.ts`)
 * and use the same plain-English messages (`apps/api/src/lib/validate.ts`), so people see problems
 * before submitting and the server's answer reads the same when it does catch something.
 * The server stays the source of truth: keep these in step when a schema changes.
 * Error keys are the API's dotted field paths (`clinic.legal_name`), so server errors land on the
 * same inputs.
 */

/** Where clinics can sign up; mirrors SERVICE_AREAS in apps/api/src/types.ts. Pilot: Lagos State. */
export const SERVICE_AREAS = [{ value: 'Lagos', label: 'Lagos State' }] as const;

export type Errors = Record<string, string>;
type Rule = (value: string) => string | undefined;

export const REQUIRED = 'This field is required';
const PHONE_RE = /^\+?[0-9 ]{7,20}$/;
const PHONE_MSG = 'Phone must contain 7–20 digits, optionally starting with +';
// Same shape zod's z.email() accepts for ordinary addresses; the server re-checks.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const text =
  (min: number, max: number): Rule =>
  (v) => {
    const t = v.trim();
    if (!t) return REQUIRED;
    if (t.length < min) return `Must be at least ${min} characters`;
    if (t.length > max) return `Must be at most ${max} characters`;
    return undefined;
  };

export const phone: Rule = (v) => {
  const t = v.trim();
  if (!t) return REQUIRED;
  return PHONE_RE.test(t) ? undefined : PHONE_MSG;
};

export const email: Rule = (v) => {
  const t = v.trim();
  if (!t) return REQUIRED;
  if (t.length > 190) return 'Must be at most 190 characters';
  return EMAIL_RE.test(t) ? undefined : 'Enter a valid email address';
};

export const password: Rule = (v) => {
  if (!v) return REQUIRED;
  if (v.length < 10) return 'Must be at least 10 characters';
  if (v.length > 128) return 'Must be at most 128 characters';
  return undefined;
};

/** A YYYY-MM-DD date that is not in the future (Lagos "today" is close enough for a birth date). */
export const pastDate: Rule = (v) => {
  if (!v) return REQUIRED;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) return 'Enter a valid date';
  return v > new Date().toISOString().slice(0, 10) ? 'Date cannot be in the future' : undefined;
};

/** Comma-separated list: at least one entry, each 2–100 characters. */
export const csvList: Rule = (v) => {
  const items = v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (items.length === 0) return REQUIRED;
  const bad = items.find((x) => x.length < 2 || x.length > 100);
  return bad ? `“${bad}” must be 2–100 characters` : undefined;
};

/** Run `rules` over `values`, prefixing each key (e.g. `clinic.`) to match the API's field paths. */
export function check<T extends Record<string, string>>(
  values: T,
  rules: Partial<Record<keyof T, Rule>>,
  prefix = '',
): Errors {
  const out: Errors = {};
  for (const key of Object.keys(rules) as (keyof T & string)[]) {
    const msg = rules[key]?.(values[key] ?? '');
    if (msg) out[prefix + key] = msg;
  }
  return out;
}

/** First message per field from an API `details.fieldErrors` map. */
export function firstMessages(fieldErrors: Record<string, string[]>): Errors {
  const out: Errors = {};
  for (const [k, v] of Object.entries(fieldErrors)) if (v?.[0]) out[k] = v[0];
  return out;
}
