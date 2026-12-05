import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import schoolLogo from '../assets/school-logo.png';
import './LoginPage.css';
import { SCHOOL, logoSrc } from '../utils/school';

export default function LoginPage() {
  const { login, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError]       = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname || null;

  // A brand-new site has no users yet: the first visitor creates the admin account
  const [setup, setSetup] = useState({ needsAdmin: false, needsKey: false });
  const [name, setName] = useState('');
  const [setupKey, setSetupKey] = useState('');
  useEffect(() => {
    fetch('/api/auth/setup-status').then((r) => r.json()).then((d) => setSetup({ needsAdmin: !!d.needsAdmin, needsKey: !!d.needsKey })).catch(() => {});
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 10) { setError('Choose a password of at least 10 characters.'); return; }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/first-admin', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password, setupKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'Could not create the account.'); setSubmitting(false); return; }
      const result = await login(email.trim(), password);
      setSubmitting(false);
      if (!result.success) { setError(result.error); setSetup({ needsAdmin: false, needsKey: false }); return; }
      navigate('/setup', { replace: true });
    } catch {
      setSubmitting(false);
      setError('Network error. Is the server running?');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const result = await login(email.trim(), password);

    setSubmitting(false);

    if (!result.success) {
      setError(result.error);
      return;
    }

    // If there was a protected URL they were trying to reach, go there.
    // Otherwise follow the role-based redirect from AuthContext.
    navigate(from || result.redirectPath, { replace: true });
  };

  return (
    <div className="login-root">
      {/* Background decorative blobs */}
      <div className="blob blob-1" />
      <div className="blob blob-2" />
      <div className="blob blob-3" />

      <div className="login-card">
        {/* School logo */}
        <div className="login-header">
          {!SCHOOL.unconfigured && (
            <>
              <div className="logo-wrap">
                <img src={logoSrc(schoolLogo)} alt={`${SCHOOL.name} logo`} className="school-logo-img" />
              </div>
              <h1 className="school-name">{SCHOOL.name}</h1>
            </>
          )}
          <p className="school-tagline" style={SCHOOL.unconfigured ? { fontSize: '1.1rem' } : undefined}>Exam Manager Portal</p>
          <div className="gold-divider" />
        </div>

        {/* Login form */}
        <form className="login-form" onSubmit={setup.needsAdmin ? handleCreate : handleSubmit} noValidate>
          <h2 className="form-title">{setup.needsAdmin ? 'Create your admin account' : 'Sign In'}</h2>
          <p className="form-subtitle">{setup.needsAdmin ? 'Welcome! Set up the account you will manage this school with.' : 'Enter your staff credentials to continue'}</p>

          {error && (
            <div className="error-banner" role="alert">
              <span className="error-icon">⚠</span>
              <span>{error}</span>
            </div>
          )}

          {setup.needsAdmin && (
            <div className="field-group">
              <label htmlFor="admin-name" className="field-label">Your name</label>
              <div className="input-wrapper">
                <span className="input-icon">👤</span>
                <input id="admin-name" type="text" className="field-input" placeholder="Principal / Admin name"
                  value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus />
              </div>
            </div>
          )}

          <div className="field-group">
            <label htmlFor="email" className="field-label">Email Address</label>
            <div className="input-wrapper">
              <span className="input-icon">✉</span>
              <input
                id="email"
                type="email"
                className="field-input"
                placeholder="you@yourschool.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                autoFocus={!setup.needsAdmin}
              />
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="password" className="field-label">Password</label>
            <div className="input-wrapper">
              <span className="input-icon">🔒</span>
              <input
                id="password"
                type={showPass ? 'text' : 'password'}
                className="field-input"
                placeholder={setup.needsAdmin ? 'At least 10 characters' : 'Enter your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete={setup.needsAdmin ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                className="toggle-pass"
                onClick={() => setShowPass((p) => !p)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? '🙈' : '👁'}
              </button>
            </div>
          </div>

          {setup.needsAdmin && setup.needsKey && (
            <div className="field-group">
              <label htmlFor="setup-key" className="field-label">Setup key</label>
              <div className="input-wrapper">
                <span className="input-icon">🔑</span>
                <input id="setup-key" type="password" className="field-input" placeholder="The key given to you for this site"
                  value={setupKey} onChange={(e) => setSetupKey(e.target.value)} autoComplete="off" />
              </div>
            </div>
          )}

          <button
            id="login-submit-btn"
            type="submit"
            className="login-btn"
            disabled={submitting || loading || !email || !password || (setup.needsAdmin && !name.trim())}
          >
            {submitting ? (
              <span className="btn-spinner" />
            ) : (
              setup.needsAdmin ? 'Create account & start setup' : 'Sign In'
            )}
          </button>
        </form>

        <p className="login-footer">{!SCHOOL.unconfigured && <>© {new Date().getFullYear()} {SCHOOL.name}</>}</p>
      </div>
    </div>
  );
}
