import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * End-to-end MVP journey against a real API and the dev seed (`npm run seed` in apps/api).
 * Run with the API on :4000: `npm run test:e2e` (Playwright starts the web dev server).
 * Each run books the next free time, so it can be repeated on the same database. Each run signs in or up
 * 7 times; the API allows 20 per 15 minutes per IP, so restart the API after a couple of runs.
 * Check-in and notes need the appointment's day to arrive; the API suite covers those.
 */

const PASSWORD = 'CareBridge!2026';

async function signIn(browser: Browser, email: string, password = PASSWORD): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

test('public pages: home and the verified directory', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /without the runaround/ })).toBeVisible();
  await page.getByRole('link', { name: 'Find providers' }).click();
  await expect(page.getByRole('heading', { name: 'Verified providers' })).toBeVisible();
  await expect(page.getByText('Lekki Smiles Dental')).toBeVisible();
  // Abuja is outside the Lagos pilot.
  await expect(page.getByText('Capital Dental Clinic')).toHaveCount(0);
});

test('patient books, clinic confirms, patient sees it confirmed', async ({ browser }) => {
  const patient = await signIn(browser, 'patient@carebridge.local');
  await patient.goto('/patient/new');
  await patient.getByLabel('Toothache or pain').check();
  await patient.getByRole('button', { name: 'Find clinics' }).click();

  const lekki = patient.getByRole('group', { name: /Free times at Lekki Smiles Dental/ }).first();
  await lekki.getByRole('button').first().click();
  const confirm = patient.getByRole('region', { name: 'Confirm your booking' });
  // "Toothache or pain at Lekki Smiles Dental, Lekki Phase 1 · Fri, 18 Dec, 09:00"
  const summary = await confirm.getByText(/Lekki Smiles Dental, .* · /).innerText();
  const [, centre, when] = /Lekki Smiles Dental, (.*) · (.*)$/.exec(summary)!;
  await confirm.getByLabel('No', { exact: true }).check();
  for (const box of await confirm.getByRole('checkbox').all()) await box.check();
  await confirm.getByRole('button', { name: 'Send booking request' }).click();
  await expect(patient.getByText('Booking request sent.')).toBeVisible();

  const clinic = await signIn(browser, 'owner.lekki@carebridge.local');
  // Rows read "Fri, 18 Dec, 09:00–09:30 … Lekki Phase 1": anchor on the start time (so 09:30 can't
  // match that row) and the centre (the clinic has two, each taking its own bookings).
  const row = clinic
    .getByRole('row')
    .filter({ hasText: `${when}–` })
    .filter({ hasText: centre! });
  await row.getByRole('button', { name: 'Confirm' }).click();
  await clinic.getByRole('button', { name: /^Confirmed \(/ }).click();
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible();
  // Tomorrow's booking: check-in is not offered yet, cancelling is.
  await expect(row.getByRole('button', { name: 'Check in' })).toHaveCount(0);

  await patient.reload();
  await expect(patient.getByText('Confirmed').first()).toBeVisible();
});

test('emergency symptoms stop the booking and point to 112', async ({ browser }) => {
  const patient = await signIn(browser, 'patient@carebridge.local');
  await patient.goto('/patient/new');
  await patient.getByLabel('Broken or chipped tooth').check();
  await patient.getByRole('button', { name: 'Find clinics' }).click();
  await patient
    .getByRole('group', { name: /Free times at/ })
    .first()
    .getByRole('button')
    .first()
    .click();
  const confirm = patient.getByRole('region', { name: 'Confirm your booking' });
  await confirm.getByLabel('Yes', { exact: true }).check();
  await expect(confirm.getByText('This needs emergency care now')).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Send booking request' })).toHaveCount(0);
});

test('clinic signs up (errors on the right fields), admin verifies, owner signs in', async ({
  browser,
  page,
}) => {
  const stamp = Date.now();
  const email = `owner${stamp}@clinic.test`;
  const password = 'PerfectSmile!2026';
  await page.goto('/register');
  await page.getByLabel('Clinic / provider staff').check();
  await page.getByLabel('Full name').fill('Chika Owner');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill(`+234803${String(stamp).slice(-7)}`);
  await page.getByLabel('Password').fill(password);
  const facility = page.getByRole('group', { name: 'Your facility' });
  await facility.getByLabel('Clinic name').fill(`Perfect Smile ${stamp}`);
  await page.getByRole('button', { name: 'Submit for verification' }).click();

  const legal = facility.getByLabel('Registered (legal) name');
  await expect(legal).toBeFocused();
  await expect(legal).toHaveAccessibleDescription('This field is required');
  await expect(facility.getByLabel('Clinic name')).not.toHaveAttribute('aria-invalid', 'true');

  await legal.fill(`Perfect Smile ${stamp} Ltd`);
  await facility.getByLabel(/Registration number/).fill(`MDCN/R/${stamp}`);
  await facility.getByLabel(/CAC number/).fill(`RC-${stamp}`);
  await facility.getByLabel(/Tax ID/).fill(`TIN-${stamp}`);
  await facility.getByLabel('Address').fill('35 Freedom Way, Lekki');
  await page.getByRole('checkbox', { name: /terms of use/ }).check();
  await page.getByRole('checkbox', { name: /privacy notice/ }).check();
  await page.getByRole('button', { name: 'Submit for verification' }).click();
  await expect(page.getByText('awaiting verification')).toBeVisible();

  const admin = await signIn(browser, 'admin@carebridge.local');
  await admin.goto('/ops/providers');
  // Newest first: the clinic that just signed up is the first row.
  const row = admin.getByRole('row').nth(1);
  await expect(row).toContainText(`Perfect Smile ${stamp}`);
  await row.getByRole('button', { name: 'Verify' }).click();
  await expect(admin.getByRole('status')).toContainText(`Perfect Smile ${stamp} verified`);
  await expect(row.getByText('Verified')).toBeVisible();

  const owner = await signIn(browser, email, password);
  await expect(owner.getByText(/Add your first centre/)).toBeVisible();
});
