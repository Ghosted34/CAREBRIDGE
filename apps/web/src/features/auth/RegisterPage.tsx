import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { useAuth } from '../../auth/authContext';
import { cleanIdentifier } from '../../lib/text';
import {
  check,
  csvList,
  email,
  firstMessages,
  password,
  SERVICE_AREAS,
  pastDate,
  phone,
  text,
  type Errors,
} from '../../lib/validation';
import { Button, Card, ErrorNote, Field, Notice, PasswordField } from '../../components/ui';

type AccountForm = {
  full_name: string;
  email: string;
  phone: string;
  password: string;
  role: 'patient' | 'provider_staff';
  accept_terms: boolean;
  accept_privacy: boolean;
  marketing_opt_in: boolean;
};
type KycForm = {
  address_street: string;
  address_city: string;
  address_state: string;
  address_postal: string;
  date_of_birth: string;
  gender: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  id_number: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
};
type ClinicForm = {
  legal_name: string;
  display_name: string;
  registration_number: string;
  cac_number: string;
  tax_id: string;
  address: string;
  city: string;
  specialties: string;
};

/** Same rules as the API's RegisterBody / PatientKyc / ClinicDetails (see lib/validation.ts). */
function validate(form: AccountForm, kyc: KycForm, clinic: ClinicForm): Errors {
  const { role, ...strings } = form;
  const errors: Errors = check(
    {
      full_name: strings.full_name,
      email: strings.email,
      phone: strings.phone,
      password: strings.password,
    },
    { full_name: text(2, 160), email, phone, password },
  );
  if (!form.accept_terms) errors.accept_terms = 'You must accept the terms of use';
  if (!form.accept_privacy) errors.accept_privacy = 'You must accept the privacy notice';
  if (role === 'patient') {
    Object.assign(
      errors,
      check(
        kyc,
        {
          address_street: text(2, 255),
          address_city: text(2, 100),
          address_state: text(2, 100),
          address_postal: text(2, 20),
          date_of_birth: pastDate,
          id_number: text(2, 50),
          emergency_contact_name: text(2, 160),
          emergency_contact_phone: phone,
        },
        'kyc.',
      ),
    );
  } else {
    Object.assign(
      errors,
      check(
        clinic,
        {
          display_name: text(2, 190),
          legal_name: text(2, 190),
          registration_number: text(2, 100),
          cac_number: text(2, 100),
          tax_id: text(2, 100),
          address: text(5, 255),
          city: text(2, 100),
          specialties: csvList,
        },
        'clinic.',
      ),
    );
  }
  return errors;
}

export function RegisterPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  // Where a patient was heading before signing up (e.g. "Book here" on a clinic), if anywhere.
  const from = (useLocation().state as { from?: string } | null)?.from;
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<AccountForm>({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    role: 'patient',
    accept_terms: false,
    accept_privacy: false,
    marketing_opt_in: false,
  });
  // Patient KYC: structured address (single changeable address used for provider matching),
  // DOB, gender, ID number, emergency contact.
  const [kyc, setKyc] = useState<KycForm>({
    address_street: '',
    address_city: '',
    address_state: '',
    address_postal: '',
    date_of_birth: '',
    gender: 'male',
    id_number: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
  });
  // Filled in only by clinic / provider staff: the facility is created `pending` and this person
  // becomes its owner, so they can manage their own team once OnDiGoH verifies it.
  const [clinic, setClinic] = useState<ClinicForm>({
    legal_name: '',
    display_name: '',
    registration_number: '',
    cac_number: '',
    tax_id: '',
    address: '',
    city: SERVICE_AREAS[0].value,
    specialties: 'dentistry',
  });
  // Errors show for a field once it has been left (blur) or after a submit attempt, then update
  // live as the person types. Server errors show until that field is edited.
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitCount, setSubmitCount] = useState(0);
  const [serverErrors, setServerErrors] = useState<Errors>({});

  const isClinic = form.role === 'provider_staff';
  const isPatient = form.role === 'patient';
  const clientErrors = validate(form, kyc, clinic);
  const err = (key: string): string | undefined =>
    (submitCount > 0 || touched[key] ? clientErrors[key] : undefined) ?? serverErrors[key];
  const blur = (key: string) => () => setTouched((t) => (t[key] ? t : { ...t, [key]: true }));
  const edited = (key: string) =>
    setServerErrors((s) => {
      if (!(key in s)) return s;
      const next = { ...s };
      delete next[key];
      return next;
    });

  const check_ =
    (k: 'accept_terms' | 'accept_privacy' | 'marketing_opt_in') =>
    (e: { target: { checked: boolean } }) => {
      edited(k);
      setForm((f) => ({ ...f, [k]: e.target.checked }));
    };
  const set =
    (k: 'full_name' | 'email' | 'phone' | 'password') => (e: { target: { value: string } }) => {
      edited(k);
      setForm((f) => ({
        ...f,
        [k]: k === 'email' || k === 'phone' ? cleanIdentifier(e.target.value) : e.target.value,
      }));
    };
  const setKycField = (k: keyof KycForm) => (e: { target: { value: string } }) => {
    edited(`kyc.${k}`);
    setKyc((f) => ({ ...f, [k]: e.target.value }));
  };
  const setClinicField = (k: keyof ClinicForm) => (e: { target: { value: string } }) => {
    edited(`clinic.${k}`);
    setClinic((c) => ({ ...c, [k]: e.target.value }));
  };
  /** Props for an input bound to a KYC / clinic field: value, change, blur. */
  const kycInput = (k: Exclude<keyof KycForm, 'gender'>) => ({
    value: kyc[k],
    onChange: setKycField(k),
    onBlur: blur(`kyc.${k}`),
  });
  const clinicInput = (k: keyof ClinicForm) => ({
    value: clinic[k],
    onChange: setClinicField(k),
    onBlur: blur(`clinic.${k}`),
  });

  const register = useMutation({
    mutationFn: async () => {
      const r = await api.register({
        ...form,
        kyc: isPatient
          ? {
              address_street: kyc.address_street,
              address_city: kyc.address_city,
              address_state: kyc.address_state,
              address_postal: kyc.address_postal,
              date_of_birth: kyc.date_of_birth,
              gender: kyc.gender,
              id_number: kyc.id_number,
              emergency_contact_name: kyc.emergency_contact_name,
              emergency_contact_phone: kyc.emergency_contact_phone,
            }
          : undefined,
        clinic: isClinic
          ? {
              legal_name: clinic.legal_name,
              display_name: clinic.display_name,
              provider_type: 'clinic',
              registration_number: clinic.registration_number,
              cac_number: clinic.cac_number,
              tax_id: clinic.tax_id,
              city: clinic.city.trim(),
              address: clinic.address,
              // Comma separated in the field, snake_case array for the API (e.g. "Oral surgery").
              specialties: clinic.specialties
                .split(',')
                .map((x) => x.trim().toLowerCase().replace(/\s+/g, '_'))
                .filter(Boolean),
            }
          : undefined,
      });
      if (r.data.status === 'active') {
        await login(form.email, form.password);
        navigate(from?.startsWith('/patient/') ? from : '/patient/new', { replace: true });
      }
      return r.data;
    },
    onError: (e) => {
      setServerErrors(e instanceof ApiError ? firstMessages(e.fieldErrors()) : {});
      setSubmitCount((n) => n + 1); // re-run the focus effect onto the server-flagged field
    },
  });

  // After a submit attempt, move focus to the first field with a problem so it is seen (and
  // announced), wherever it is on this long form.
  useEffect(() => {
    if (submitCount === 0) return;
    const bad = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    bad?.focus();
  }, [submitCount]);

  if (register.data?.status === 'pending') {
    return (
      <div className="auth-wrap">
        <Card>
          <h1>Thanks — we’ll be in touch</h1>
          <Notice tone="success">
            Your account and facility details have been submitted and are{' '}
            <strong>awaiting verification</strong>. OnDiGoH checks your registration, then you can
            sign in and manage your clinic team yourself.
          </Notice>
          <p style={{ marginTop: 14 }}>
            <Link to="/">Back to home</Link>
          </p>
        </Card>
      </div>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitCount((n) => n + 1);
    if (Object.keys(clientErrors).length > 0) return;
    setServerErrors({});
    register.mutate();
  };

  // Server field errors that have no input on screen (unexpected keys) still need to be seen.
  const shownKeys = new Set([
    'full_name',
    'email',
    'phone',
    'password',
    'accept_terms',
    'accept_privacy',
    ...Object.keys(kyc).map((k) => `kyc.${k}`),
    ...Object.keys(clinic).map((k) => `clinic.${k}`),
  ]);
  const orphanServerError = Object.entries(serverErrors).find(([k]) => !shownKeys.has(k));
  const hasFieldErrors =
    Object.keys(serverErrors).length > 0 ||
    (submitCount > 0 && Object.keys(clientErrors).length > 0);

  return (
    <div className="auth-wrap">
      <Card>
        <h1>Create your account</h1>
        <form className="form" onSubmit={submit} noValidate ref={formRef}>
          <fieldset>
            <legend className="legend">I am</legend>
            <div className="choice-row">
              <label className="choice">
                <input
                  type="radio"
                  name="role"
                  checked={form.role === 'patient'}
                  onChange={() => setForm((f) => ({ ...f, role: 'patient' }))}
                />
                Looking for care
              </label>
              <label className="choice">
                <input
                  type="radio"
                  name="role"
                  checked={form.role === 'provider_staff'}
                  onChange={() => setForm((f) => ({ ...f, role: 'provider_staff' }))}
                />
                Clinic / provider staff
              </label>
            </div>
          </fieldset>
          <Field label="Full name" error={err('full_name')}>
            <input
              autoComplete="name"
              required
              value={form.full_name}
              onChange={set('full_name')}
              onBlur={blur('full_name')}
            />
          </Field>
          <Field label="Email" error={err('email')}>
            <input
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={set('email')}
              onBlur={blur('email')}
            />
          </Field>
          <Field label="Phone" hint="e.g. +234 801 234 5678" error={err('phone')}>
            <input
              type="tel"
              autoComplete="tel"
              required
              value={form.phone}
              onChange={set('phone')}
              onBlur={blur('phone')}
            />
          </Field>
          <Field label="Password" hint="At least 10 characters" error={err('password')}>
            <PasswordField
              autoComplete="new-password"
              required
              minLength={10}
              value={form.password}
              onValueChange={(password) => {
                edited('password');
                setForm((f) => ({ ...f, password }));
              }}
              onBlur={blur('password')}
            />
          </Field>

          {isPatient && (
            <fieldset className="consent-box">
              <legend className="legend">Your details</legend>
              <p className="small muted">
                Your home address is used to show the clinics nearest to you first. When booking you
                can also search near somewhere else, such as your office.
              </p>
              <div className="form-grid">
                <Field label="Street address" error={err('kyc.address_street')} className="span-2">
                  <input
                    required
                    autoComplete="address-line1"
                    placeholder="e.g. 14 Adewale Olateju Street"
                    {...kycInput('address_street')}
                  />
                </Field>
                <Field label="City" error={err('kyc.address_city')}>
                  <input
                    required
                    autoComplete="address-level2"
                    placeholder="e.g. Ikeja"
                    {...kycInput('address_city')}
                  />
                </Field>
                <Field label="State" error={err('kyc.address_state')}>
                  <input
                    required
                    autoComplete="address-level1"
                    placeholder="e.g. Lagos"
                    {...kycInput('address_state')}
                  />
                </Field>
                <Field label="Postal code" error={err('kyc.address_postal')}>
                  <input
                    required
                    autoComplete="postal-code"
                    placeholder="e.g. 100212"
                    {...kycInput('address_postal')}
                  />
                </Field>
                <Field label="Date of birth" error={err('kyc.date_of_birth')}>
                  <input
                    required
                    type="date"
                    max={new Date().toISOString().slice(0, 10)}
                    {...kycInput('date_of_birth')}
                  />
                </Field>
                <Field label="Gender" error={err('kyc.gender')}>
                  <select required value={kyc.gender} onChange={setKycField('gender')}>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                  </select>
                </Field>
                <Field
                  label="ID number"
                  error={err('kyc.id_number')}
                  hint="NIN, voter's card or driver's licence"
                >
                  <input
                    required
                    autoComplete="off"
                    placeholder="e.g. Lagos-12345678"
                    {...kycInput('id_number')}
                  />
                </Field>
                <Field
                  label="Emergency contact name"
                  error={err('kyc.emergency_contact_name')}
                  className="span-2"
                >
                  <input
                    required
                    autoComplete="off"
                    placeholder="e.g. Emeka Patient"
                    {...kycInput('emergency_contact_name')}
                  />
                </Field>
                <Field
                  label="Emergency contact phone"
                  error={err('kyc.emergency_contact_phone')}
                  hint="e.g. +234 800 000 0099"
                  className="span-2"
                >
                  <input
                    required
                    type="tel"
                    autoComplete="off"
                    placeholder="+234 800 000 0099"
                    {...kycInput('emergency_contact_phone')}
                  />
                </Field>
              </div>
            </fieldset>
          )}

          {isClinic && (
            <fieldset className="consent-box">
              <legend className="legend">Your facility</legend>
              <p className="small muted">
                Submitted for verification. Nothing is published and no patient can reach you until
                OnDiGoH approves it.
              </p>
              <div className="form-grid">
                <Field label="Clinic name" error={err('clinic.display_name')}>
                  <input
                    required
                    autoComplete="organization"
                    placeholder="e.g. Lekki Smile Clinic"
                    {...clinicInput('display_name')}
                  />
                </Field>
                <Field label="Registered (legal) name" error={err('clinic.legal_name')}>
                  <input
                    required
                    autoComplete="organization"
                    placeholder="e.g. Lekki Smile Clinic Ltd"
                    {...clinicInput('legal_name')}
                  />
                </Field>
                <Field
                  label="Registration number"
                  hint="MDCN or state facility registration"
                  error={err('clinic.registration_number')}
                  className="span-2"
                >
                  <input
                    required
                    placeholder="e.g. MDCN/R/12345"
                    {...clinicInput('registration_number')}
                  />
                </Field>
                <Field
                  label="CAC number"
                  hint="Corporate Affairs Commission registration"
                  error={err('clinic.cac_number')}
                  className="span-2"
                >
                  <input required placeholder="e.g. RC-123456" {...clinicInput('cac_number')} />
                </Field>
                <Field
                  label="Tax ID"
                  hint="Taxpayer Identification Number"
                  error={err('clinic.tax_id')}
                  className="span-2"
                >
                  <input required placeholder="e.g. TIN-12345678-001" {...clinicInput('tax_id')} />
                </Field>
                <Field label="Address" error={err('clinic.address')}>
                  <input
                    required
                    placeholder="Street and area, e.g. 35 Freedom Way, Lekki"
                    {...clinicInput('address')}
                  />
                </Field>
                <Field
                  label="Location"
                  hint="OnDiGoH is open to clinics in Lagos State during the pilot"
                  error={err('clinic.city')}
                >
                  <select value={clinic.city} onChange={setClinicField('city')}>
                    {SERVICE_AREAS.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Specialties"
                  hint="Comma separated, e.g. dentistry, endodontics"
                  error={err('clinic.specialties')}
                  className="span-2"
                >
                  <input required {...clinicInput('specialties')} />
                </Field>
              </div>
            </fieldset>
          )}

          <fieldset className="consents">
            <legend className="legend">Agreements</legend>
            <label className="check">
              <input
                type="checkbox"
                required
                checked={form.accept_terms}
                onChange={check_('accept_terms')}
                aria-invalid={!!err('accept_terms') || undefined}
                aria-describedby={err('accept_terms') ? 'accept-terms-error' : undefined}
              />
              <span>
                I accept the{' '}
                <Link to="/policies#terms" target="_blank">
                  terms of use
                </Link>
                . I understand OnDiGoH is not an emergency service.
              </span>
            </label>
            {err('accept_terms') && (
              <span id="accept-terms-error" className="field-error">
                {err('accept_terms')}
              </span>
            )}
            <label className="check">
              <input
                type="checkbox"
                required
                checked={form.accept_privacy}
                onChange={check_('accept_privacy')}
                aria-invalid={!!err('accept_privacy') || undefined}
                aria-describedby={err('accept_privacy') ? 'accept-privacy-error' : undefined}
              />
              <span>
                I have read the{' '}
                <Link to="/policies#privacy" target="_blank">
                  privacy notice
                </Link>
                .
              </span>
            </label>
            {err('accept_privacy') && (
              <span id="accept-privacy-error" className="field-error">
                {err('accept_privacy')}
              </span>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={form.marketing_opt_in}
                onChange={check_('marketing_opt_in')}
              />
              <span>Send me occasional updates about OnDiGoH (optional).</span>
            </label>
          </fieldset>
          {orphanServerError ? (
            <div className="notice notice-error" role="alert">
              {orphanServerError[1]}
            </div>
          ) : hasFieldErrors ? (
            <div className="notice notice-error" role="alert">
              Please fix the highlighted fields.
            </div>
          ) : (
            <ErrorNote error={register.error} />
          )}
          <Button type="submit" busy={register.isPending}>
            {isClinic ? 'Submit for verification' : 'Create account'}
          </Button>
        </form>
        <p className="muted small" style={{ marginTop: 14 }}>
          Already registered? <Link to="/login">Sign in</Link>
        </p>
      </Card>
    </div>
  );
}
