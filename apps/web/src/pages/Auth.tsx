import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BadgeCheck, BatteryCharging, Eye, EyeOff, KeyRound, LoaderCircle, Lock, Mail, MapPin, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { EV_SHOTS, HERO_STATS } from './evShots';

type Mode = 'login' | 'register';
type ResetStep = 'email' | 'code' | 'done';

export function EvSlideShow() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % EV_SHOTS.length), 5000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <>
      {EV_SHOTS.map((shot, i) => (
        <div key={shot.src} className={`auth-slide${i === index ? ' current' : ''}`} style={{ backgroundImage: `url(${shot.src})` }} aria-hidden={i !== index}>
          <p>{shot.caption}</p>
        </div>
      ))}
      <div className="auth-slide-dots">
        {EV_SHOTS.map((shot, i) => (
          <button key={shot.src} className={i === index ? 'active' : ''} onClick={() => setIndex(i)} aria-label={`Photo ${i + 1}`} />
        ))}
      </div>
    </>
  );
}

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth-page">
      <aside className="auth-visual">
        <EvSlideShow />
        <Link className="auth-brand" to="/"><span className="auth-brand-mark"><BatteryCharging size={16} /></span> ChargeShare</Link>
        <div className="auth-visual-copy">
          <h2>Share your charger.<br /><em>Charge anywhere.</em></h2>
          <ul className="auth-stats">
            {HERO_STATS.map((stat) => (
              <li key={stat.label}><strong>{stat.label}</strong><span>{stat.text}</span></li>
            ))}
          </ul>
        </div>
      </aside>
      <section className="auth-form-side">
        <div className="auth-form-panel">{children}</div>
      </section>
    </main>
  );
}

/** Big attractive tabbed Sign in / Create account page. */
export default function AuthPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isLogin = mode === 'login';
  const passwordShort = !isLogin && password.length > 0 && password.length < 8;

  // Already signed in? The account page is home — no second sign-in gate.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    if (token) { localStorage.setItem('charge-share-token', token); navigate('/dashboard', { replace: true }); return; }
    if (params.get('error') === 'google') setError('Google sign-in failed or is not configured.');
    if (localStorage.getItem('charge-share-token')) navigate('/dashboard', { replace: true });
  }, [navigate]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!isLogin && password !== confirm) { setError('Both passwords must match.'); return; }
    setBusy(true);
    try {
      const data = await api<{ token: string }>(`/auth/${mode}`, { method: 'POST', body: JSON.stringify({ email, password }) });
      localStorage.setItem('charge-share-token', data.token);
      navigate('/dashboard');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-tabs" role="tablist">
        <Link to="/login" className={isLogin ? 'active' : ''}>Sign in</Link>
        <Link to="/register" className={!isLogin ? 'active' : ''}>Create account</Link>
      </div>

      <h1>{isLogin ? 'Welcome back' : 'Join ChargeShare'}</h1>
      <p className="auth-sub">{isLogin ? 'Sign in to find chargers, get turn-by-turn directions and manage your sessions.' : 'One account to charge as a driver — or earn as a host.'}</p>

      <form className="auth-form" onSubmit={submit}>
        <label> Email address
          <span className="input-wrap"><Mail size={16} /><input type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} /></span>
        </label>
        <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete={isLogin ? 'current-password' : 'new-password'} />
        {!isLogin && <PasswordInput label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />}
        {!isLogin && passwordShort && <p className="auth-hint">Use at least 8 characters — spaces are fine, samples are not.</p>}

        {error && <p className="error auth-error">{error}</p>}

        <button className="button primary auth-submit" type="submit" disabled={busy}>
          {busy ? <LoaderCircle size={18} className="spin" /> : null}
          {isLogin ? 'Sign in' : 'Create my account'} <ArrowRight size={17} />
        </button>

        <div className="auth-links">
          <Link to="/forgot-password" className="auth-link">Forgot password?</Link>
          <span className="auth-link-note">{isLogin ? 'New here? Create an account →' : 'Already charging with us? Sign in →'}</span>
        </div>
      </form>

      {/* Guest shortcuts — explore the map without an account */}
      <div className="auth-quick">
        <Link className="button secondary" to="/find"><MapPin size={15} /> Browse chargers as guest</Link>
        <Link className="button secondary" to={isLogin ? '/register' : '/list'}>
          <BatteryCharging size={15} /> {isLogin ? 'Create account to list yours' : 'List your charger'}
        </Link>
      </div>

      <div className="auth-perks">
        <span><ShieldCheck size={15} /> Never stored in the frontend — server-side bcrypt + JWT</span>
        <span><BadgeCheck size={15} /> Password reset codes emailed to you</span>
        <span><BatteryCharging size={15} /> Works exactly the same for drivers and hosts</span>
      </div>
    </AuthLayout>
  );
}

function PasswordInput({ label, value, onChange, autoComplete }: { label: string; value: string; onChange: (value: string) => void; autoComplete?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label>
      {label}
      <span className="input-wrap">
        <Lock size={16} />
        <input type={show ? 'text' : 'password'} required minLength={8} autoComplete={autoComplete} placeholder="At least 8 characters" value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" className="peek" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
    </label>
  );
}

/** Forgot password: email -> OTP code boxes -> new password. */
export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<ResetStep>('email');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const boxRefs = useRef<(HTMLInputElement | null)[]>([]);

  const code = useMemo(() => digits.join(''), [digits]);
  const ready = code.length === 6 && password.length >= 8 && password === confirm;

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  const requestCode = async () => {
    setError('');
    setBusy(true);
    try {
      const data = await api<{ devOtp?: string }>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setDevOtp(data.devOtp ?? null);
      setStep('code');
      setSecondsLeft(45);
      setInfo(`We emailed a 6-digit code to ${email}. It expires in 10 minutes.`);
      window.setTimeout(() => boxRefs.current[0]?.focus(), 50);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not send the code.');
    } finally {
      setBusy(false);
    }
  };

  const setDigit = (position: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (clean.length > 1) {
      // Paste or multi-char input: distribute across the boxes.
      const next = Array(6).fill('');
      clean.split('').slice(0, 6).forEach((char, index) => { next[index] = char; });
      setDigits(next);
      boxRefs.current[Math.min(clean.length, 5)]?.focus();
      return;
    }
    setDigits((current) => current.map((digit, index) => (index === position ? clean : digit)));
    if (clean && position < 5) boxRefs.current[position + 1]?.focus();
  };

  const onBoxKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, position: number) => {
    if (event.key === 'Backspace' && !digits[position] && position > 0) boxRefs.current[position - 1]?.focus();
    if (event.key === 'ArrowLeft' && position > 0) boxRefs.current[position - 1]?.focus();
    if (event.key === 'ArrowRight' && position < 5) boxRefs.current[position + 1]?.focus();
  };

  const submitReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setError('');
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ email, code, password }) });
      setStep('done');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not reset the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      {step === 'email' && (
        <>
          <h1>Reset your password 🔑</h1>
          <p className="auth-sub">Tell us the email you registered with and we'll send a one-time 6-digit code.</p>
          <form className="auth-form" onSubmit={(event) => { event.preventDefault(); void requestCode(); }}>
            <label>Email address
              <span className="input-wrap"><Mail size={16} /><input type="email" required placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} /></span>
            </label>
            {error && <p className="error auth-error">{error}</p>}
            <button className="button primary auth-submit" type="submit" disabled={busy}>
              {busy ? <LoaderCircle size={18} className="spin" /> : null} Email me the code <ArrowRight size={17} />
            </button>
            <div className="auth-links"><Link className="auth-link" to="/login"><ArrowLeft size={15} /> Back to sign in</Link></div>
          </form>
        </>
      )}

      {step === 'code' && (
        <>
          <h1>Enter your code</h1>
          <p className="auth-sub">{info}</p>
          {devOtp
            ? <p className="auth-devhint">Email delivery isn't live yet (needs a Gmail App Password), so your code is here for this preview: <strong>{devOtp}</strong></p>
            : null}
          <form className="auth-form" onSubmit={submitReset}>
            <label>6-digit code
              <span className="otp-row">
                {digits.map((digit, position) => (
                  <input
                    key={position}
                    ref={(el) => { boxRefs.current[position] = el; }}
                    className="otp-box"
                    inputMode="numeric"
                    maxLength={6}
                    value={digit}
                    onChange={(event) => setDigit(position, event.target.value)}
                    onKeyDown={(event) => onBoxKeyDown(event, position)}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                ))}
              </span>
            </label>
            <PasswordInput label="New password" value={password} onChange={setPassword} autoComplete="new-password" />
            <PasswordInput label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
            {password !== confirm && confirm.length > 0 && <p className="auth-hint">Both passwords must match.</p>}
            {error && <p className="error auth-error">{error}</p>}
            <button className="button primary auth-submit" type="submit" disabled={busy || !ready}>
              {busy ? <LoaderCircle size={18} className="spin" /> : null} Set new password <KeyRound size={17} />
            </button>
            <div className="auth-links">
              <button type="button" className="auth-link as-button" disabled={secondsLeft > 0 || busy} onClick={requestCode}>
                {secondsLeft > 0 ? `Resend code in ${secondsLeft}s` : 'Resend code'}
              </button>
            </div>
          </form>
        </>
      )}

      {step === 'done' && (
        <>
          <h1>All set ✅</h1>
          <p className="auth-sub">Your password is updated. Sign in with the new one and keep charging.</p>
          <button className="button primary auth-submit" onClick={() => navigate('/login')}>
            Sign in <ArrowRight size={17} />
          </button>
          <div className="auth-perks"><span><ShieldCheck size={15} /> All active reset codes for your account were invalidated.</span></div>
        </>
      )}
    </AuthLayout>
  );
}
