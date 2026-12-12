import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { CheckIcon } from '../components/Icons';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

type State = 'verifying' | 'success' | 'error';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { verifyEmail } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [state, setState] = useState<State>(token ? 'verifying' : 'error');
  const [message, setMessage] = useState(token ? '' : 'This verification link is missing its token.');
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;

    let active = true;
    let redirect: number | undefined;

    (async () => {
      try {
        await verifyEmail(token);
        if (!active) return;
        setState('success');
        notify('Email verified. Welcome to CampusNotes.');
        redirect = window.setTimeout(() => navigate('/dashboard', { replace: true }), 1500);
      } catch (err) {
        if (!active) return;
        setState('error');
        setMessage(err instanceof ApiError ? err.message : 'We could not verify this link. Please try again.');
      }
    })();

    return () => {
      active = false;
      if (redirect) window.clearTimeout(redirect);
    };
  }, [token, verifyEmail, navigate, notify]);

  return (
    <section className="container page-section">
      <div className="panel panel--narrow verify-page">
        {state === 'verifying' ? (
          <>
            <span className="spinner" />
            <h1>Verifying your email…</h1>
            <p className="muted">This only takes a moment.</p>
          </>
        ) : null}

        {state === 'success' ? (
          <>
            <span className="verify-page__icon">
              <CheckIcon size={24} />
            </span>
            <h1>Email verified</h1>
            <p className="muted">Your account is active. Taking you to your dashboard…</p>
            <Link to="/dashboard" className="btn btn--primary">
              Go to dashboard
            </Link>
          </>
        ) : null}

        {state === 'error' ? (
          <>
            <h1>We couldn&apos;t verify that link</h1>
            <p className="muted">{message}</p>
            <p className="muted">
              Try logging in — if your account still needs verification, the login page will offer to send a new
              link.
            </p>
            <div className="verify-page__actions">
              <Link to="/login" className="btn btn--primary">
                Go to login
              </Link>
              <Link to="/register" className="btn btn--ghost">
                Create an account
              </Link>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
