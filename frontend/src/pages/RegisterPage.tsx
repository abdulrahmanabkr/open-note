import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { Taxonomy } from '../api/types';
import { Honeypot } from '../components/Honeypot';
import { CheckIcon, SearchIcon, UploadIcon, UsersIcon } from '../components/Icons';
import { TurnstileField } from '../components/Turnstile';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { trackEvent } from '../lib/analytics';
import { useFormToken } from '../lib/form-guard';
import { levelLabel, safeNextPath } from '../lib/format';

interface FieldErrors {
  [key: string]: string | undefined;
}

export function RegisterPage() {
  const { register, resendVerification, user } = useAuth();
  const { notify } = useToast();
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));

  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    schoolId: '',
    departmentId: '',
    level: '',
    matricNo: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pending, setPending] = useState<{
    email: string;
    sent: boolean;
    devVerifyUrl?: string;
  } | null>(null);
  const [resending, setResending] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const { ensureToken, refresh: refreshFormToken } = useFormToken();

  useEffect(() => {
    api.get<Taxonomy>('/taxonomy').then(setTaxonomy).catch(() => undefined);
  }, []);

  if (user) {
    return <Navigate to={next} replace />;
  }

  const school = taxonomy?.schools.find((item) => String(item.id) === form.schoolId);
  const departments = school?.departments ?? [];

  const set = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: FieldErrors = {};
    if (form.fullName.trim().length < 2) nextErrors.fullName = 'Enter your full name.';
    if (!form.email.includes('@')) nextErrors.email = 'Enter a valid email address.';
    if (form.password.length < 8) nextErrors.password = 'Use at least 8 characters.';
    if (form.password !== form.confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.';
    if (!form.schoolId) nextErrors.schoolId = 'Select your school or faculty.';
    if (!form.departmentId) nextErrors.departmentId = 'Select your department.';
    if (!form.level) nextErrors.level = 'Select your level.';
    if (
      form.schoolId &&
      form.departmentId &&
      !departments.some((department) => String(department.id) === form.departmentId)
    ) {
      nextErrors.departmentId = 'Pick a department in the selected school.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const formToken = await ensureToken();
      const result = await register(
        {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          password: form.password,
          schoolId: Number(form.schoolId),
          departmentId: Number(form.departmentId),
          level: form.level,
          matricNo: form.matricNo.trim() || null,
        },
        {
          turnstileToken: turnstileToken || undefined,
          formToken,
          websiteUrl: honeypotRef.current?.value ?? '',
        },
      );
      trackEvent('sign_up', { method: 'email' });
      setPending({
        email: form.email.trim(),
        sent: result.verificationSent,
        devVerifyUrl: result.devVerifyUrl,
      });
      setResendNote(null);
    } catch (err) {
      refreshFormToken();
      setTurnstileToken('');
      setTurnstileReset((count) => count + 1);
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.details) setErrors(err.details);
      } else {
        setError('Could not create your account. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pending) return;
    setResending(true);
    setResendNote(null);
    try {
      const result = await resendVerification(pending.email);
      setPending((current) =>
        current ? { ...current, sent: result.sent, devVerifyUrl: result.devVerifyUrl ?? current.devVerifyUrl } : current,
      );
      if (result.sent) {
        setResendNote('Verification email sent. Check your inbox and spam folder.');
        notify('Verification email sent.');
      } else {
        setResendNote('We could not send the email right now. Please try again in a minute.');
      }
    } catch (err) {
      setResendNote(err instanceof ApiError ? err.message : 'Could not resend the verification email.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth auth--register">
      <aside className="auth__side">
        <div>
          <Link to="/" className="brand brand--light">
            <span className="brand__mark">
              <svg viewBox="0 0 40 40" width="34" height="34">
                <rect width="40" height="40" rx="11" fill="currentColor" />
                <path d="M12 9h11l6 6v16H12z" fill="#ffffff" />
                <path d="M23 9v7h6" fill="var(--logo-fold, #f59e0b)" />
                <path d="M17 20h7M17 25h7" stroke="#2e1065" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </span>
            <span className="brand__text">
              Campus<span>Notes</span>
            </span>
          </Link>
          <span className="eyebrow eyebrow--light">Join the library</span>
          <h1>Notes are better when they are shared.</h1>
          <p>
            Create a free account to save notes, download pages and publish your own. Every note is signed with your
            name, class and department.
          </p>
          <ul className="auth__list">
            <li>
              <SearchIcon size={18} /> Everything is free to browse
            </li>
            <li>
              <UsersIcon size={18} /> Credit stays with the student who shared it
            </li>
            <li>
              <UploadIcon size={18} /> Post multiple pages at a time
            </li>
          </ul>
        </div>
        <div className="auth__quote-card">
          <span className="eyebrow eyebrow--light">Campus rule</span>
          <p>Only post notes you are comfortable sharing with your whole department. Cite the lecturer or source.</p>
          <span className="auth__quote-badge">
            <CheckIcon size={15} /> Keep it useful, keep it kind
          </span>
        </div>
      </aside>

      <section className="auth__panel">
        <div className="auth__form auth__form--wide">
          {pending ? (
            <div className="verify-card">
              <span className="verify-card__icon">
                <CheckIcon size={22} />
              </span>
              <span className="eyebrow">Almost there</span>
              <h2>Check your email</h2>
              <p className="muted">
                We sent a verification link to <strong>{pending.email}</strong>. Open it to activate your account,
                then log in.
              </p>
              {pending.sent || pending.devVerifyUrl ? null : (
                <div className="notice notice--error" role="alert">
                  The email could not be sent automatically. Use the button below to try again.
                </div>
              )}
              {pending.devVerifyUrl ? (
                <p className="muted">
                  Development only:{' '}
                  <a className="text-link" href={pending.devVerifyUrl}>
                    verify this account now →
                  </a>
                </p>
              ) : null}
              {resendNote ? (
                <p className="muted" role="status">
                  {resendNote}
                </p>
              ) : null}
              <button type="button" className="btn btn--soft btn--block" onClick={handleResend} disabled={resending}>
                {resending ? 'Sending…' : 'Resend verification email'}
              </button>
              <p className="auth__switch">
                Already verified?{' '}
                <Link to={`/login${next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : ''}`}>Log in</Link>
              </p>
            </div>
          ) : (
            <>
          <span className="eyebrow">Create your account</span>
          <h2>Join CampusNotes</h2>
          <p className="muted">Takes less than a minute. Your details appear on notes you publish.</p>

          {error ? (
            <div className="notice notice--error" role="alert">
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="form" noValidate>
            <Honeypot inputRef={honeypotRef} />

            <div className="form-grid">
              <label className={`field ${errors.fullName ? 'field--error' : ''}`}>
                <span className="field__label">Full name</span>
                <input
                  value={form.fullName}
                  onChange={(event) => set('fullName', event.target.value)}
                  placeholder="Zara Ibrahim"
                  autoComplete="name"
                />
                {errors.fullName ? <span className="field__error">{errors.fullName}</span> : null}
              </label>

              <label className={`field ${errors.email ? 'field--error' : ''}`}>
                <span className="field__label">Email address</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(event) => set('email', event.target.value)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                />
                {errors.email ? <span className="field__error">{errors.email}</span> : null}
              </label>

              <label className={`field ${errors.password ? 'field--error' : ''}`}>
                <span className="field__label">Password</span>
                <input
                  type="password"
                  value={form.password}
                  onChange={(event) => set('password', event.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
                {errors.password ? <span className="field__error">{errors.password}</span> : null}
              </label>

              <label className={`field ${errors.confirmPassword ? 'field--error' : ''}`}>
                <span className="field__label">Confirm password</span>
                <input
                  type="password"
                  value={form.confirmPassword}
                  onChange={(event) => set('confirmPassword', event.target.value)}
                  placeholder="Repeat your password"
                  autoComplete="new-password"
                />
                {errors.confirmPassword ? <span className="field__error">{errors.confirmPassword}</span> : null}
              </label>

              <label className={`field ${errors.schoolId ? 'field--error' : ''}`}>
                <span className="field__label">School / faculty</span>
                <select
                  value={form.schoolId}
                  onChange={(event) => {
                    set('schoolId', event.target.value);
                    set('departmentId', '');
                  }}
                >
                  <option value="">Select your school</option>
                  {taxonomy?.schools.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                {errors.schoolId ? <span className="field__error">{errors.schoolId}</span> : null}
              </label>

              <label className={`field ${errors.departmentId ? 'field--error' : ''}`}>
                <span className="field__label">Department</span>
                <select value={form.departmentId} onChange={(event) => set('departmentId', event.target.value)} disabled={!form.schoolId}>
                  <option value="">{form.schoolId ? 'Select your department' : 'Select your school first'}</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
                {errors.departmentId ? <span className="field__error">{errors.departmentId}</span> : null}
              </label>

              <label className={`field ${errors.level ? 'field--error' : ''}`}>
                <span className="field__label">Level</span>
                <select value={form.level} onChange={(event) => set('level', event.target.value)}>
                  <option value="">Select your level</option>
                  {taxonomy?.levels.map((level) => (
                    <option key={level} value={level}>
                      {levelLabel(level)}
                    </option>
                  ))}
                </select>
                {errors.level ? <span className="field__error">{errors.level}</span> : null}
              </label>

              <label className="field">
                <span className="field__label">Matric / student ID (optional)</span>
                <input
                  value={form.matricNo}
                  onChange={(event) => set('matricNo', event.target.value)}
                  placeholder="CSC/22/1043"
                />
                <span className="field__hint">Only visible to you and admins — never shown to other students.</span>
              </label>
            </div>

            <TurnstileField action="register" onToken={setTurnstileToken} resetSignal={turnstileReset} />

            <button type="submit" className="btn btn--primary btn--block" disabled={submitting}>
              {submitting ? 'Creating account…' : 'Create account'}
            </button>
            <p className="form__fineprint">
              By joining you agree to share notes responsibly and to credit the original author or lecturer where
              appropriate.
            </p>
          </form>

          <p className="auth__switch">
            Already have an account? <Link to="/login">Log in</Link>
          </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
