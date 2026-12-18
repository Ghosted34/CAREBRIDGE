import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AdminProvider } from '../../api/types';
import { renderApp, staffUser } from '../../test/utils';
import { ProvidersAdminPage } from './ProvidersAdminPage';

const provider = (over: Partial<AdminProvider> = {}): AdminProvider => ({
  id: 5,
  legal_name: 'Perfect Smile Dental Ltd',
  display_name: 'Perfect Smile Dental',
  provider_type: 'clinic',
  registration_number: 'MDCN/R/1',
  cac_number: 'RC-1',
  tax_id: 'TIN-1',
  verification_status: 'pending',
  status: 'active',
  city: 'Lagos',
  address: '35 Freedom Way',
  specialties: ['dentistry'],
  accepting_referrals: true,
  created_at: '2026-12-17T13:00:00Z',
  member_count: 1,
  ...over,
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

/** Fetch mock whose verification POST stays open until `release()` is called. */
function mockHeld(list: AdminProvider[], after: AdminProvider[]) {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let decided = false;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      await held;
      decided = true;
      const to = JSON.parse(String(init.body)).verification_status;
      return json({ data: { id: 5, verification_status: to, activated_owners: [9] } });
    }
    if (url.includes('/admin/providers')) return json({ data: decided ? after : list, meta: {} });
    throw new Error(`Unmocked ${url}`);
  });
  vi.stubGlobal('fetch', fn);
  return { fn, release: () => release() };
}

const admin = { user: { ...staffUser, role: 'admin' as const, memberships: [] } };

describe('Providers (admin)', () => {
  it('shows progress while verifying, then the result, and blocks a second click', async () => {
    const { fn, release } = mockHeld([provider()], [provider({ verification_status: 'verified' })]);
    renderApp(<ProvidersAdminPage />, { auth: admin });
    const row = (await screen.findByText('Perfect Smile Dental')).closest('tr')!;

    await userEvent.click(within(row).getByRole('button', { name: 'Verify' }));
    expect(within(row).getByRole('button', { name: 'Working…' })).toBeDisabled();
    expect(within(row).getByRole('button', { name: 'Reject' })).toBeDisabled();

    release();
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Perfect Smile Dental verified\. Its owner's account is now active/,
    );
    expect(within(row).getByText('Verified')).toBeInTheDocument();
    expect(fn.mock.calls.filter(([, i]) => i?.method === 'POST')).toHaveLength(1);
  });

  it('asks before suspending, and does nothing if the admin keeps it as is', async () => {
    const { fn } = mockHeld([provider({ verification_status: 'verified' })], []);
    renderApp(<ProvidersAdminPage />, { auth: admin });
    const row = (await screen.findByText('Perfect Smile Dental')).closest('tr')!;

    await userEvent.click(within(row).getByRole('button', { name: 'Suspend' }));
    const dialog = screen.getByRole('dialog', { name: 'Suspend Perfect Smile Dental?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep as is' }));
    expect(fn.mock.calls.filter(([, i]) => i?.method === 'POST')).toHaveLength(0);
  });
});
