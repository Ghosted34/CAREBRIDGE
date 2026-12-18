import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { api, KYC, makeUser, PASSWORD, resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(() => pool.end());

const reg = (over: Record<string, unknown> = {}) => ({
  full_name: 'Ada Lovelace',
  email: 'Ada@Example.com',
  phone: '+2348012345678',
  password: 'long-enough-pw',
  accept_terms: true,
  accept_privacy: true,
  ...(over.role && over.role !== 'patient' ? {} : { kyc: KYC }),
  ...over,
});

describe('auth', () => {
  it('registers an active patient and logs in with a case-insensitive email', async () => {
    const r = await api.post('/api/v1/auth/register').send(reg());
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ role: 'patient', status: 'active' });
    const login = await api
      .post('/api/v1/auth/login')
      .send({ email: 'ada@example.com', password: 'long-enough-pw' });
    expect(login.status).toBe(200);
    expect(login.body.data.token).toBeTypeOf('string');
    expect(login.body.data.user).not.toHaveProperty('password_hash');
  });

  it('registers provider staff as pending, and pending accounts cannot log in', async () => {
    const r = await api.post('/api/v1/auth/register').send(reg({ role: 'provider_staff' }));
    expect(r.body.data.status).toBe('pending');
    const login = await api
      .post('/api/v1/auth/login')
      .send({ email: 'ada@example.com', password: 'long-enough-pw' });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_NOT_ACTIVE');
  });

  it('requires a patient’s details (address for matching, ID, emergency contact)', async () => {
    const r = await api.post('/api/v1/auth/register').send(reg({ kyc: undefined }));
    expect(r.status).toBe(400);
    expect(r.body.error.details.fieldErrors.kyc).toEqual(['Your details are required']);
    const partial = await api
      .post('/api/v1/auth/register')
      .send(reg({ kyc: { ...KYC, address_city: '' } }));
    expect(partial.body.error.details.fieldErrors['kyc.address_city']).toEqual([
      'This field is required',
    ]);
  });

  it('cannot self-register as admin or operator', async () => {
    const r = await api.post('/api/v1/auth/register').send(reg({ role: 'admin' }));
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    expect(r.body.error.details.fieldErrors.role).toBeDefined();
  });

  it('reports nested clinic errors against the exact field, in plain English', async () => {
    const r = await api.post('/api/v1/auth/register').send(
      reg({
        role: 'provider_staff',
        clinic: {
          display_name: 'Perfect Smile Dental',
          legal_name: '',
          registration_number: 'MDCN/R/1',
          cac_number: 'RC-1',
          tax_id: 'TIN-1',
          address: '35 Freedom way',
          city: 'Lagos',
          specialties: ['dentistry'],
        },
      }),
    );
    expect(r.status).toBe(400);
    const fe = r.body.error.details.fieldErrors;
    expect(fe['clinic.legal_name']).toEqual(['This field is required']);
    expect(fe).not.toHaveProperty('clinic');
    expect(fe).not.toHaveProperty('clinic.display_name');
  });

  it('only takes clinics in the pilot area (Lagos State)', async () => {
    const clinic = {
      display_name: 'Capital Smiles',
      legal_name: 'Capital Smiles Ltd',
      registration_number: 'MDCN/R/2',
      cac_number: 'RC-2',
      tax_id: 'TIN-2',
      address: '1 Wuse Zone 4',
      specialties: ['dentistry'],
    };
    for (const city of ['Abuja', 'Lekki Lagos']) {
      const r = await api
        .post('/api/v1/auth/register')
        .send(reg({ role: 'provider_staff', clinic: { ...clinic, city } }));
      expect(r.status, city).toBe(400);
      expect(r.body.error.details.fieldErrors['clinic.city'], city).toEqual([
        'OnDiGoH is only open to clinics in Lagos State for now',
      ]);
    }
  });

  it('rejects duplicate email/phone with 409', async () => {
    await api.post('/api/v1/auth/register').send(reg());
    const r = await api.post('/api/v1/auth/register').send(reg());
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('ALREADY_REGISTERED');
  });

  it('gives the same 401 for unknown email and wrong password', async () => {
    const u = await makeUser('patient');
    const [row] = (await pool.query('SELECT email FROM users WHERE id = ?', [u.id]))[0] as {
      email: string;
    }[];
    const wrong = await api
      .post('/api/v1/auth/login')
      .send({ email: row!.email, password: 'nope-nope' });
    const unknown = await api
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@test.local', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('GET /me requires a token and returns the profile', async () => {
    expect((await api.get('/api/v1/me')).status).toBe(401);
    const u = await makeUser('patient');
    const me = await api.get('/api/v1/me').set(u.auth);
    expect(me.status).toBe(200);
    expect(me.body.data).toMatchObject({ id: u.id, role: 'patient' });
  });

  it('a suspended user is locked out immediately, even with a valid token', async () => {
    const u = await makeUser('patient');
    await pool.execute(`UPDATE users SET status = 'suspended' WHERE id = ?`, [u.id]);
    const me = await api.get('/api/v1/me').set(u.auth);
    expect(me.status).toBe(403);
  });

  it('returns structured 400 for malformed JSON and 404 for unknown routes', async () => {
    const bad = await api
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_JSON');
    const missing = await api.get('/api/v1/nope');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});

describe('pasted emails', () => {
  it('ignores invisible characters copied from chat apps', async () => {
    await api.post('/api/v1/auth/register').send(reg());
    const r = await api
      .post('/api/v1/auth/login')
      .send({ email: '\u200Bada@example.com\u200B', password: 'long-enough-pw' });
    expect(r.status).toBe(200);
  });
});
