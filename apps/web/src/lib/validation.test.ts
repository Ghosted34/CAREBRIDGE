import { describe, expect, it } from 'vitest';
import {
  check,
  csvList,
  email,
  firstMessages,
  password,
  pastDate,
  phone,
  text,
} from './validation';

describe('validation rules', () => {
  it('text: required, then min and max length after trimming', () => {
    const r = text(2, 5);
    expect(r('   ')).toBe('This field is required');
    expect(r(' a ')).toBe('Must be at least 2 characters');
    expect(r('abcdef')).toBe('Must be at most 5 characters');
    expect(r(' ab ')).toBeUndefined();
  });

  it('phone, email and password match the API rules', () => {
    expect(phone('+234 801 234 5678')).toBeUndefined();
    expect(phone('0801-234')).toMatch(/7–20 digits/);
    expect(email('a@b.co')).toBeUndefined();
    expect(email('a@b')).toBe('Enter a valid email address');
    expect(password('short')).toBe('Must be at least 10 characters');
    expect(password('long-enough-pw')).toBeUndefined();
  });

  it('pastDate and csvList', () => {
    expect(pastDate('')).toBe('This field is required');
    expect(pastDate('2999-01-01')).toBe('Date cannot be in the future');
    expect(pastDate('1990-04-02')).toBeUndefined();
    expect(csvList(' , ')).toBe('This field is required');
    expect(csvList('dentistry, x')).toMatch(/“x”/);
    expect(csvList('dentistry, endodontics')).toBeUndefined();
  });

  it('check prefixes keys with the API field path; firstMessages takes the first message', () => {
    expect(check({ legal_name: '' }, { legal_name: text(2, 10) }, 'clinic.')).toEqual({
      'clinic.legal_name': 'This field is required',
    });
    expect(firstMessages({ 'kyc.address_city': ['A', 'B'] })).toEqual({ 'kyc.address_city': 'A' });
  });
});
