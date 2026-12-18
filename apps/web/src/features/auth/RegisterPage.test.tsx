import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { callsTo, mockApi, renderApp } from '../../test/utils';
import { RegisterPage } from './RegisterPage';

const render = (register: { status?: number; body: unknown }) => {
  const fetchFn = mockApi({ 'POST /auth/register': register });
  const login = vi.fn().mockResolvedValue({ id: 1, role: 'patient' });
  renderApp(<RegisterPage />, { route: '/register', auth: { login } });
  return { fetchFn, login };
};

const fillPerson = async () => {
  await userEvent.type(screen.getByLabelText('Full name'), 'Ngozi Owner');
  await userEvent.type(screen.getByLabelText('Email'), 'owner@clinic.test');
  await userEvent.type(screen.getByLabelText('Phone'), '+2348020000001');
  await userEvent.type(screen.getByLabelText('Password'), 'CareBridge!2026');
  await userEvent.click(screen.getByRole('checkbox', { name: /terms of use/i }));
  await userEvent.click(screen.getByRole('checkbox', { name: /privacy notice/i }));
};

const fillKyc = async () => {
  await userEvent.type(screen.getByLabelText('Street address'), '14 Adewale Olateju Street');
  await userEvent.type(screen.getByLabelText('City'), 'Ikeja');
  await userEvent.type(screen.getByLabelText('State'), 'Lagos');
  await userEvent.type(screen.getByLabelText('Postal code'), '100212');
  await userEvent.type(screen.getByLabelText('Date of birth'), '1990-04-02');
  await userEvent.type(screen.getByLabelText(/ID number/), 'NIN-12345678');
  await userEvent.type(screen.getByLabelText('Emergency contact name'), 'Emeka Patient');
  await userEvent.type(screen.getByLabelText(/Emergency contact phone/), '+234 800 000 0099');
};

const fillClinic = async (skip: string[] = []) => {
  const facility = await screen.findByRole('group', { name: 'Your facility' });
  const fill = async (label: string | RegExp, value: string) => {
    if (skip.includes(String(label))) return;
    await userEvent.type(within(facility).getByLabelText(label), value);
  };
  await fill('Clinic name', 'Lekki Smile Clinic');
  await fill('Registered (legal) name', 'Lekki Smile Clinic Ltd');
  await fill(/Registration number/, 'MDCN/R/12345');
  await fill(/CAC number/, 'RC-123456');
  await fill(/Tax ID/, 'TIN-12345678-001');
  await fill('Address', '4 Admiralty Way, Lekki');
  return facility;
};

describe('RegisterPage', () => {
  it('creates a patient account without any facility details', async () => {
    const { fetchFn, login } = render({
      status: 201,
      body: { data: { id: 1, role: 'patient', status: 'active' } },
    });
    await fillPerson();
    await fillKyc();
    expect(screen.queryByRole('group', { name: 'Your facility' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await vi.waitFor(() => expect(login).toHaveBeenCalledOnce());
    const body = callsTo(fetchFn, 'POST /auth/register')[0];
    expect(body).toMatchObject({ role: 'patient', email: 'owner@clinic.test' });
    expect(body).not.toHaveProperty('clinic');
  });

  it('submits a clinic for verification and does not sign the owner in', async () => {
    const { fetchFn, login } = render({
      status: 201,
      body: { data: { id: 2, role: 'provider_staff', status: 'pending', provider_id: 7 } },
    });
    await userEvent.click(screen.getByRole('radio', { name: /Clinic \/ provider staff/i }));
    const facility = await screen.findByRole('group', { name: 'Your facility' });
    await fillPerson();
    await userEvent.type(within(facility).getByLabelText('Clinic name'), 'Lekki Smile Clinic');
    await userEvent.type(
      within(facility).getByLabelText('Registered (legal) name'),
      'Lekki Smile Clinic Ltd',
    );
    await userEvent.type(within(facility).getByLabelText(/Registration number/), 'MDCN/R/12345');
    await userEvent.type(within(facility).getByLabelText(/CAC number/), 'RC-123456');
    await userEvent.type(within(facility).getByLabelText(/Tax ID/), 'TIN-12345678-001');
    await userEvent.type(within(facility).getByLabelText('Address'), '4 Admiralty Way, Lekki');
    await userEvent.clear(within(facility).getByLabelText(/Specialties/));
    await userEvent.type(within(facility).getByLabelText(/Specialties/), 'Oral surgery, dentistry');

    expect(screen.getByRole('button', { name: 'Submit for verification' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));

    expect(await screen.findByText(/awaiting verification/)).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
    expect(callsTo(fetchFn, 'POST /auth/register')[0]).toEqual({
      full_name: 'Ngozi Owner',
      email: 'owner@clinic.test',
      phone: '+2348020000001',
      password: 'CareBridge!2026',
      role: 'provider_staff',
      accept_terms: true,
      accept_privacy: true,
      marketing_opt_in: false,
      clinic: {
        legal_name: 'Lekki Smile Clinic Ltd',
        display_name: 'Lekki Smile Clinic',
        provider_type: 'clinic',
        registration_number: 'MDCN/R/12345',
        cac_number: 'RC-123456',
        tax_id: 'TIN-12345678-001',
        city: 'Lagos',
        address: '4 Admiralty Way, Lekki',
        specialties: ['oral_surgery', 'dentistry'],
      },
    });
  });

  it('shows why a clinic registration was refused', async () => {
    const { login } = render({
      status: 409,
      body: {
        error: {
          code: 'ALREADY_REGISTERED',
          message: 'A facility with that registration number already exists',
        },
      },
    });
    await userEvent.click(screen.getByRole('radio', { name: /Clinic \/ provider staff/i }));
    await fillPerson();
    await fillClinic();
    await userEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A facility with that registration number already exists',
    );
    expect(login).not.toHaveBeenCalled();
  });

  it('checks the form before sending and shows each problem under its own field', async () => {
    const { fetchFn } = render({ status: 201, body: { data: { id: 2, status: 'pending' } } });
    await userEvent.click(screen.getByRole('radio', { name: /Clinic \/ provider staff/i }));
    await fillPerson();
    const facility = await fillClinic(['Registered (legal) name']);
    await userEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));

    const legal = within(facility).getByLabelText('Registered (legal) name');
    expect(legal).toHaveAttribute('aria-invalid', 'true');
    expect(legal).toHaveAccessibleDescription('This field is required');
    expect(legal).toHaveFocus();
    // The clinic name was filled in, so it must not carry the legal name's error.
    expect(within(facility).getByLabelText('Clinic name')).not.toHaveAttribute('aria-invalid');
    expect(callsTo(fetchFn, 'POST /auth/register')).toHaveLength(0);

    // Fixing the field clears the error as you type.
    await userEvent.type(legal, 'Lekki Smile Clinic Ltd');
    expect(legal).not.toHaveAttribute('aria-invalid');
  });

  it('shows a field error once the person leaves that field', async () => {
    render({ status: 201, body: { data: { id: 1, status: 'active' } } });
    const phone = screen.getByLabelText('Phone');
    await userEvent.type(phone, '12ab');
    expect(phone).not.toHaveAttribute('aria-invalid');
    await userEvent.tab();
    expect(phone).toHaveAccessibleDescription(/7–20 digits/);
  });

  it('puts a nested server error on the matching input, not the first one in the group', async () => {
    render({
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please check the highlighted fields',
          details: { fieldErrors: { 'clinic.tax_id': ['Already registered to another clinic'] } },
        },
      },
    });
    await userEvent.click(screen.getByRole('radio', { name: /Clinic \/ provider staff/i }));
    await fillPerson();
    const facility = await fillClinic();
    await userEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));

    const tax = within(facility).getByLabelText(/Tax ID/);
    await vi.waitFor(() =>
      expect(tax).toHaveAccessibleDescription('Already registered to another clinic'),
    );
    expect(within(facility).getByLabelText('Clinic name')).not.toHaveAttribute('aria-invalid');
  });

  it('after sign-up, takes a patient back to the clinic they chose to book', async () => {
    mockApi({
      'POST /auth/register': { status: 201, body: { data: { id: 1, status: 'active' } } },
    });
    const login = vi.fn().mockResolvedValue({ id: 1, role: 'patient' });
    renderApp(<RegisterPage />, {
      route: '/register',
      path: '/register',
      auth: { login },
      state: { from: '/patient/new?providerId=7' },
      extraRoutes: { '/patient/new': 'booking page' },
    });
    await fillPerson();
    await fillKyc();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('booking page')).toBeInTheDocument();
  });

  it('keeps the password hidden behind a show/hide toggle', async () => {
    render({ status: 201, body: { data: { id: 1, role: 'patient', status: 'active' } } });
    const password = screen.getByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(password).toHaveAttribute('type', 'text');
  });
});
