import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { api, makeRequest, makeUser, resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(() => pool.end());

describe('demo payment simulation', () => {
  it('lets a patient settle only their own payment (regression: any patient could mark any paid)', async () => {
    const payer = await makeUser('patient');
    const other = await makeUser('patient');
    const requestId = await makeRequest(payer);
    const init = await api
      .post(`/api/v1/requests/${requestId}/payments/initialize`)
      .set(payer.auth)
      .send({ amount: 15000 });
    expect(init.status).toBe(201);
    const paymentId = init.body.data.payment_id as number;

    const denied = await api.post(`/api/v1/payments/${paymentId}/simulate-success`).set(other.auth);
    expect(denied.status).toBe(404);
    const own = await api.post(`/api/v1/payments/${paymentId}/simulate-success`).set(payer.auth);
    expect(own.status).toBe(200);
  });
});
