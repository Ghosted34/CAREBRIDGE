import { z } from 'zod';
import { AppError } from './errors.js';

/**
 * Plain-English messages for the validation errors people actually hit, instead of zod's
 * developer-facing defaults ("Too small: expected string to have >=2 characters").
 * A message written on a schema (`z.string().regex(re, 'Phone must…')`) still wins over these.
 */
z.config({
  customError: (iss) => {
    const empty = iss.input === undefined || iss.input === null || iss.input === '';
    switch (iss.code) {
      case 'invalid_type':
        return empty ? 'This field is required' : undefined;
      case 'too_small':
        if (iss.origin === 'string') {
          return empty ? 'This field is required' : `Must be at least ${iss.minimum} characters`;
        }
        if (iss.origin === 'array') return `Add at least ${iss.minimum}`;
        return `Must be at least ${iss.minimum}`;
      case 'too_big':
        if (iss.origin === 'string') return `Must be at most ${iss.maximum} characters`;
        if (iss.origin === 'array') return `No more than ${iss.maximum} allowed`;
        return `Must be at most ${iss.maximum}`;
      case 'invalid_format':
        if (iss.format === 'email') return 'Enter a valid email address';
        if (iss.format === 'regex') return empty ? 'This field is required' : 'Invalid format';
        return undefined;
      case 'invalid_value':
        return 'Choose one of the listed options';
      default:
        return undefined;
    }
  },
});

/**
 * zod's `flattenError` keys errors by the top-level field only, so every problem inside a nested
 * object (`clinic.legal_name`, `kyc.address_city`) lands under `clinic` / `kyc` and the form can't
 * tell which input it belongs to. Key by the full dotted path instead; top-level keys are unchanged.
 */
export function flattenIssues(error: z.ZodError) {
  const fieldErrors: Record<string, string[]> = {};
  const formErrors: string[] = [];
  for (const issue of error.issues) {
    if (issue.path.length === 0) {
      formErrors.push(issue.message);
      continue;
    }
    const key = issue.path.map(String).join('.');
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { formErrors, fieldErrors };
}

/** Parse untrusted input or throw a 400 AppError with field-level details. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw AppError.badRequest('Please check the highlighted fields', flattenIssues(result.error));
  }
  return result.data;
}

export const IdParam = z.object({ id: z.coerce.number().int().positive() });

export const Pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type Pagination = z.infer<typeof Pagination>;
