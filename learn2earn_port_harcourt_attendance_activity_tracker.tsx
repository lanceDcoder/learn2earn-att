import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CalendarDays,
  Check, CheckCircle2, ChevronDown, CircleHelp, Clock3, Compass, Download, ExternalLink,
  Eye, EyeOff, FileText, Globe2, LayoutDashboard, Laptop2, LockKeyhole, LogOut, MapPin, Menu, MonitorCheck,
  Moon, Plus, Search, Settings2, Shield, ShieldCheck, Smartphone, Sparkles, Sun, Terminal,
  Users, X, XCircle, Zap, UserRound, MailCheck, KeyRound, RefreshCw, BadgeCheck
} from 'lucide-react';

const LEARNING_LINKS = [
  { name: 'Modigo', url: 'https://modigo.online/', detail: 'Interactive skill modules and quizzes', tag: 'Core learning', tone: 'mint', mark: 'M' },
  { name: 'Talent Nation', url: 'https://trials.learn2earn.ng/login', detail: 'Cohort hub, assignments and submissions', tag: 'Cohort portal', tone: 'blue', mark: 'T' },
  { name: 'freeCodeCamp', url: 'https://www.freecodecamp.org/', detail: 'Hands-on coding practice and certifications', tag: 'Practice', tone: 'lilac', mark: 'f' }
];

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${response.status})`);
  }
  if (response.status === 204) return null;
  return response.headers.get('content-type')?.includes('application/json') ? response.json() : response;
}

function localDateLabel(value, options = { weekday: 'short', month: 'short', day: 'numeric' }) {
  if (!value) return 'Not yet';
  return new Intl.DateTimeFormat('en-NG', options).format(new Date(value));
}

function formatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'L2';
}

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><img src="/learn2earn-mark.png" alt="" /></span>;
}

function App() {
  const [account, setAccount] = useState(null);
  const [path, setPath] = useState(window.location.pathname);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState('');
  const [theme, setTheme] = useState(() => {
    try { return window.localStorage.getItem('learn2earn-theme') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem('learn2earn-theme', theme); } catch {}
  }, [theme]);

  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark');

  const navigate = useCallback((nextPath) => {
    window.history.pushState({}, '', nextPath);
    setPath(nextPath);
  }, []);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    api('/api/auth/me').then(({ user }) => setAccount(user)).catch(() => setAccount(null)).finally(() => setChecking(false));
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!account) return;
    const targetPath = account.role === 'admin' ? '/admin' : '/student';
    if (path !== targetPath) {
      window.history.replaceState({}, '', targetPath);
      setPath(targetPath);
    }
  }, [account, path]);

  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAccount(null);
    setNotice('You have been signed out.');
    navigate('/');
  };

  if (checking) return <div className="boot-screen"><BrandMark /><p>Preparing your cohort workspace…</p></div>;
  if (new URLSearchParams(window.location.hash.slice(1)).has('reset')) return <AuthEntryScreen onSignedIn={(user) => { setAccount(user); setNotice(''); }} notice={notice} theme={theme} onToggleTheme={toggleTheme} />;
  if (!account) return <AuthEntryScreen onSignedIn={(user) => { setAccount(user); setNotice(''); }} notice={notice} theme={theme} onToggleTheme={toggleTheme} />;
  if (!account.emailVerified) return <VerifyEmailScreen account={account} onSignOut={signOut} onVerified={setAccount} theme={theme} onToggleTheme={toggleTheme} />;
  if (account.role === 'admin') return <AdminWorkspace account={account} onAccountUpdate={setAccount} onSignOut={signOut} theme={theme} onToggleTheme={toggleTheme} />;
  return <StudentWorkspace account={account} onAccountUpdate={setAccount} onSignOut={signOut} theme={theme} onToggleTheme={toggleTheme} />;
}

function ThemeToggle({ theme, onToggle }) {
  const dark = theme === 'dark';
  return <button type="button" className="theme-toggle" onClick={onToggle} aria-label={`Switch to ${dark ? 'light' : 'dark'} mode`} aria-pressed={dark} title={`Switch to ${dark ? 'light' : 'dark'} mode`}>
    {dark ? <Sun size={16} /> : <Moon size={16} />}<span>{dark ? 'Light mode' : 'Dark mode'}</span>
  </button>;
}

function VerifyEmailScreen({ account, onSignOut, onVerified, theme, onToggleTheme }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [developmentLink, setDevelopmentLink] = useState('');
  const resend = async () => {
    setBusy(true); setError(''); setMessage('');
    try { const result = await api('/api/auth/verification/resend', { method: 'POST' }); setMessage(result.message); setDevelopmentLink(result.developmentLink || ''); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  };
  const refresh = async () => {
    setBusy(true); setError('');
    try { const { user } = await api('/api/auth/me'); if (user.emailVerified) onVerified(user); else setMessage('Your email is not verified yet. Open the link from your email, then check again.'); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  };
  return <main className="verification-shell"><section className="verification-card"><ThemeToggle theme={theme} onToggle={onToggleTheme} /><BrandMark /><span className="section-kicker">ONE QUICK STEP</span><h1>Verify your email.</h1><p>Confirm <strong>{account.email}</strong> before opening your Learn2Earn workspace.</p><div className="verification-actions"><button className="button button-primary" onClick={resend} disabled={busy}><MailCheck size={16} />{busy ? 'Working…' : 'Send verification link'}</button><button className="button button-outline" onClick={refresh} disabled={busy}><RefreshCw size={15} />I’ve verified</button></div>{message && <p className="profile-success">{message}</p>}{error && <p className="form-error">{error}</p>}{developmentLink && <a className="button button-outline verification-dev-link" href={developmentLink} target="_blank" rel="noreferrer">Open local verification link <ArrowUpRight size={15} /></a>}<button className="text-button verification-signout" onClick={onSignOut}><LogOut size={15} />Sign out</button></section></main>;
}

function AuthEntryScreen({ onSignedIn, notice, theme, onToggleTheme }) {
  const [accessType, setAccessType] = useState('student');
  const [mode, setMode] = useState(() => new URLSearchParams(window.location.hash.slice(1)).has('reset') ? 'reset' : 'signin');
  const [resetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reset') || '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [registeredStudentCode, setRegisteredStudentCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [developmentLink, setDevelopmentLink] = useState('');

  const switchMode = (next) => {
    if (mode === 'reset' && next === 'signin') window.history.replaceState({}, '', '/');
    setMode(next);
    setError('');
    setMessage('');
    setDevelopmentLink('');
    setRegisteredStudentCode('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    if (next === 'register') {
      setAccessType('student'); setEmail(''); setPassword(''); setConfirmPassword(''); setName('');
    }
  };

  const chooseAccess = (type) => {
    setAccessType(type);
    setEmail('');
    setPassword('');
    setError(''); setMessage(''); setDevelopmentLink('');
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setMessage(''); setDevelopmentLink('');
    try {
      if (mode === 'register') {
        if (password !== confirmPassword) throw new Error('The passwords do not match.');
        const result = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) });
        setMessage(result.message); setRegisteredStudentCode(result.studentCode || ''); setDevelopmentLink(result.developmentLink || ''); setPassword(''); setConfirmPassword(''); setShowPassword(false); setShowConfirmPassword(false); setMode('signin');
        return;
      }
      if (mode === 'forgot') {
        const result = await api('/api/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }) });
        setMessage(result.message); setDevelopmentLink(result.developmentLink || '');
        return;
      }
      if (mode === 'reset') {
        if (password !== confirmPassword) throw new Error('The passwords do not match.');
        const result = await api('/api/auth/password/reset', { method: 'POST', body: JSON.stringify({ token: resetToken, password }) });
        window.history.replaceState({}, '', '/'); setMode('signin'); setPassword(''); setConfirmPassword(''); setMessage(result.message);
        return;
      }
      const { user } = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (user.role !== accessType) throw new Error(`This account belongs in the ${user.role} workspace. Choose the matching sign-in above.`);
      onSignedIn(user);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  };

  const headings = {
    signin: ['WELCOME BACK', 'Sign in to your workspace.', 'Choose the account type you were given.'],
    register: ['STUDENT ENROLLMENT', 'Create your account.', 'Your cohort account ID will be assigned after registration.'],
    forgot: ['ACCOUNT RECOVERY', 'Reset your password.', 'We will send a secure reset link if the account exists.'],
    reset: ['ACCOUNT RECOVERY', 'Choose a new password.', 'Use at least 12 characters for your new password.']
  }[mode];

  return <main className="login-shell">
    <section className="login-intro"><div className="login-brand"><BrandMark /><div><strong>Learn2Earn</strong><small>Talent Nation · Port Harcourt</small></div></div><div className="intro-copy"><p className="eyebrow"><span className="eyebrow-dot" /> COHORT WORKSPACE</p><h1>Make each<br /><em>learning day</em><br />count.</h1><p className="intro-detail">Your attendance, learning links, and cohort progress in one calm place.</p><div className="intro-foot"><span className="intro-line" />A dedicated workspace for every cohort role</div></div><div className="intro-bottom"><span>LEARN WITH PURPOSE</span><span>01 / 02</span></div></section>
    <section className="login-panel"><div className="login-top"><span className="secure-label"><ShieldCheck size={15} /> Secure cohort access</span><div className="login-top-actions"><ThemeToggle theme={theme} onToggle={onToggleTheme} /><span className="season-label">NOVEMBER 2026</span></div></div><div className="login-card">
      <div className="login-heading"><span className="section-kicker">{headings[0]}</span><h2>{headings[1]}</h2><p>{headings[2]}</p></div>
      {mode === 'signin' && <div className="access-switch" role="tablist" aria-label="Workspace type"><button type="button" className={accessType === 'student' ? 'selected' : ''} onClick={() => chooseAccess('student')}><BookOpen size={16} /> Student</button><button type="button" className={accessType === 'admin' ? 'selected' : ''} onClick={() => chooseAccess('admin')}><Shield size={16} /> Admin</button></div>}
      <form className="login-form" onSubmit={submit}>
        {mode === 'register' && <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required /></label>}
        {mode !== 'reset' && <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></label>}
        {(mode === 'signin' || mode === 'register' || mode === 'reset') && <label>{mode === 'reset' ? 'New password' : 'Password'}<span className="auth-password-wrap"><input type={showPassword ? 'text' : 'password'} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={mode === 'signin' ? undefined : 12} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === 'signin' ? 'Enter your password' : 'At least 12 characters'} required /><button className="auth-password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>}
        {(mode === 'register' || mode === 'reset') && <label>Confirm password<span className="auth-password-wrap"><input type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" minLength="12" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /><button className="auth-password-toggle" type="button" aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((visible) => !visible)}>{showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>}
        {error && <p className="form-error" role="alert">{error}</p>}{(message || (mode === 'signin' && notice)) && !registeredStudentCode && <p className="form-success" role="status">{message || notice}</p>}
        {registeredStudentCode && mode === 'signin' && <div className="registration-id-card" role="status"><span>Your cohort account ID</span><strong>{registeredStudentCode}</strong><small>Save this ID. Check your email and verify your address before signing in.</small></div>}
        <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? `Open ${accessType} workspace` : mode === 'register' ? 'Create student account' : mode === 'forgot' ? 'Send reset link' : 'Save new password'}<ArrowRight size={16} /></button>
      </form>
      {developmentLink && <a className="button button-outline verification-dev-link" href={developmentLink} target="_blank" rel="noreferrer">Open local secure link <ArrowUpRight size={15} /></a>}
      <div className="auth-links">{mode === 'signin' ? <><button type="button" className="text-button" onClick={() => switchMode('forgot')}>Forgot password?</button>{accessType === 'student' && <button type="button" className="text-button" onClick={() => switchMode('register')}>Create student account</button>}</> : <button type="button" className="text-button" onClick={() => switchMode('signin')}><ArrowLeft size={14} /> Back to sign in</button>}</div>
      <p className="login-privacy"><LockKeyhole size={13} /> Your workspace is protected by account access.</p>
    </div><footer className="login-footer"><span>© 2026 Learn2Earn · Port Harcourt cohort</span><button type="button" className="text-button" title="Contact your cohort admin">Need help?</button></footer></section>
  </main>;
}

function AppHeader({ account, role, onSignOut, active, onNavigate, theme, onToggleTheme }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navItems = role === 'admin'
    ? [['overview', 'Dashboard', LayoutDashboard], ['students', 'Students', Users], ['learning', 'Learning', BookOpen], ['settings', 'Settings', Settings2], ['profile', 'My profile', UserRound]]
    : [['overview', 'Dashboard', LayoutDashboard], ['learning', 'Learning', BookOpen], ['profile', 'My profile', UserRound]];
  const navigate = (key) => { onNavigate?.(key); setMobileOpen(false); };
  return (
    <>
      {mobileOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`app-sidebar ${mobileOpen ? 'sidebar-open' : ''}`} aria-label={`${role} workspace navigation`}>
        <a className="sidebar-brand" href={role === 'admin' ? '/admin' : '/student'} onClick={(event) => { event.preventDefault(); navigate('overview'); }}>
        <BrandMark /><span className="brand-name">Learn2Earn<small>PORT HARCOURT COHORT</small></span>
        </a>
        <div className={`sidebar-role ${role === 'admin' ? 'sidebar-role-admin' : ''}`}><span className="sidebar-role-dot" />{role === 'admin' ? 'ADMIN WORKSPACE' : 'STUDENT PORTAL'}</div>
        <span className="sidebar-section-label">WORKSPACE</span>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map(([key, label, Icon]) => <button key={key} className={active === key ? 'sidebar-nav-item active' : 'sidebar-nav-item'} aria-current={active === key ? 'page' : undefined} onClick={() => navigate(key)}><Icon size={17} /><span>{label}</span>{active === key && <i />}</button>)}
        </nav>
        <div className="sidebar-bottom"><div className="sidebar-cohort-card"><span className="sidebar-cohort-icon"><MapPin size={14} /></span><div><strong>Port Harcourt</strong><small>Learn2Earn cohort</small></div><span className="sidebar-online-dot" /></div><div className="sidebar-footer-label"><ShieldCheck size={13} /> Secure cohort access</div></div>
      </aside>
      <header className="workspace-topbar">
        <div className="topbar-left"><button className="mobile-menu-button" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Menu size={19} /></button><div><span className="topbar-kicker">{role === 'admin' ? 'ADMIN WORKSPACE' : 'STUDENT WORKSPACE'}</span><strong>Port Harcourt cohort</strong></div></div>
        <div className="header-right">
        <span className="header-cohort"><span /> Cohort workspace</span>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        <div className="account-menu-wrap">
          <button className="account-trigger" onClick={() => setMenuOpen((value) => !value)} aria-expanded={menuOpen}>
            <span className={`avatar ${role === 'admin' ? 'avatar-admin' : ''}`}>{initials(account.name)}</span>
            <span className="account-name">{account.name}<small>{role === 'admin' ? 'Cohort administrator' : account.studentCode || 'Student account'}</small></span><ChevronDown size={14} />
          </button>
          {menuOpen && <div className="account-popover"><div className="popover-user"><strong>{account.name}</strong><span>{account.email}</span></div><button onClick={onSignOut}><LogOut size={15} /> Sign out</button></div>}
        </div>
        </div>
      </header>
    </>
  );
}

function PageIntro({ eyebrow, title, description, action }) {
  return <div className="page-intro"><div><p className="eyebrow"><span className="eyebrow-dot" />{eyebrow}</p><h1>{title}</h1><p className="page-description">{description}</p></div>{action}</div>;
}

function ProfileSection({ account, onAccountUpdate }) {
  const [name, setName] = useState(account.name);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [verificationLink, setVerificationLink] = useState('');
  const saveName = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { const { user } = await api('/api/profile', { method: 'PATCH', body: JSON.stringify({ name }) }); onAccountUpdate(user); setMessage('Profile details updated.'); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  };
  const updatePassword = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { const result = await api('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }); setCurrentPassword(''); setNewPassword(''); setMessage(result.message); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  };
  const sendVerification = async () => {
    setBusy(true); setError(''); setMessage('');
    try { const result = await api('/api/auth/verification/resend', { method: 'POST' }); setMessage(result.message); setVerificationLink(result.developmentLink || ''); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  };
  return <>
    <PageIntro eyebrow="ACCOUNT SETTINGS" title="Your profile." description="Manage your account details, email verification, and password." />
    <section className="profile-layout">
      <div className="panel profile-identity"><div className={`avatar avatar-large ${account.role === 'admin' ? 'avatar-admin' : ''}`}>{initials(account.name)}</div><div className="profile-person"><span className="section-kicker">{account.role === 'admin' ? 'COHORT ADMINISTRATOR' : 'STUDENT ACCOUNT'}</span><h2>{account.name}</h2><p>{account.email}</p></div><div className="profile-meta"><div><span>Account ID</span><strong>{account.studentCode || `L2E-${String(account.id).padStart(5, '0')}`}</strong></div><div><span>Member since</span><strong>{account.createdAt ? localDateLabel(account.createdAt, { month: 'long', year: 'numeric' }) : 'Learn2Earn cohort'}</strong></div></div><span className={account.emailVerified ? 'profile-status profile-status-verified' : 'profile-status profile-status-pending'}>{account.emailVerified ? <><BadgeCheck size={15} />Email verified</> : 'Email verification needed'}</span></div>
      {(message || error) && <div className={`profile-feedback ${error ? 'profile-error' : 'profile-success'}`} role="status" aria-live="polite">{error || message}</div>}
      <div className="profile-panels">
        <form className="panel profile-card" onSubmit={saveName}><div className="panel-heading"><div><span className="section-kicker">PERSONAL DETAILS</span><h3>Profile information</h3></div><UserRound size={18} className="muted-icon" /></div><p className="profile-description">Keep your name current so your cohort can identify your account.</p><label className="field-label">FULL NAME<input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required /></label><label className="field-label">EMAIL ADDRESS<div className="profile-email-field"><input value={account.email} readOnly /><span className={account.emailVerified ? 'verified-chip' : 'unverified-chip'}>{account.emailVerified ? <><BadgeCheck size={14} />Verified</> : 'Unverified'}</span></div><small>Email addresses are managed by your cohort administrator.</small></label><div className="profile-card-footer"><span>Profile details are visible to you and cohort admins.</span><button className="button button-primary" disabled={busy || name.trim() === account.name}>Save changes</button></div></form>
        <div className="profile-security-stack">
          <section className="panel profile-card"><div className="panel-heading"><div><span className="section-kicker">EMAIL SECURITY</span><h3>Email verification</h3></div><MailCheck size={18} className="muted-icon" /></div><p className="profile-description">{account.emailVerified ? 'Your email is confirmed and can be used for account notices.' : 'Confirm your email address to protect access to your cohort account.'}</p>{!account.emailVerified && <button className="button button-outline" onClick={sendVerification} disabled={busy}><MailCheck size={15} />Send verification link</button>}{verificationLink && <a className="verification-dev-link" href={verificationLink} target="_blank" rel="noreferrer">Open local verification link <ArrowUpRight size={14} /></a>}</section>
          <form className="panel profile-card" onSubmit={updatePassword}><div className="panel-heading"><div><span className="section-kicker">ACCOUNT SECURITY</span><h3>Change password</h3></div><KeyRound size={18} className="muted-icon" /></div><p className="profile-description">Use a strong password that you do not use on other sites.</p><label className="field-label">CURRENT PASSWORD<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label><label className="field-label">NEW PASSWORD<input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={12} maxLength={200} required /><small>Use at least 12 characters.</small></label><div className="profile-card-footer"><span>Passwords are securely hashed.</span><button className="button button-primary" disabled={busy}>Update password</button></div></form>
        </div>
      </div>
    </section>
  </>;
}

function StudentWorkspace({ account, onAccountUpdate, onSignOut, theme, onToggleTheme }) {
  const [view, setView] = useState('overview');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [locationMessage, setLocationMessage] = useState('');
  const [locationBusy, setLocationBusy] = useState(false);
  const [coords, setCoords] = useState(null);
  const [now, setNow] = useState(new Date());

  const refresh = useCallback(async () => {
    try { setData(await api('/api/student/dashboard')); setError(''); }
    catch (issue) { setError(issue.message); }
  }, []);

  useEffect(() => {
    refresh();
    const ping = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        await api('/api/student/ping', { method: 'POST', body: JSON.stringify(coords || {}) });
        await refresh();
      } catch { /* The dashboard error state will show if the API is unavailable. */ }
    };
    ping();
    const timer = setInterval(() => setNow(new Date()), 1000);
    const reloadTimer = setInterval(refresh, 60_000);
    const heartbeatTimer = setInterval(ping, 45_000);
    document.addEventListener('visibilitychange', ping);
    return () => { clearInterval(timer); clearInterval(reloadTimer); clearInterval(heartbeatTimer); document.removeEventListener('visibilitychange', ping); };
  }, [refresh, coords]);

  const requestLocation = () => {
    if (!navigator.geolocation) { setLocationMessage('Location is not available in this browser.'); return; }
    setLocationBusy(true);
    setLocationMessage('Checking your location…');
    navigator.geolocation.getCurrentPosition(async (position) => {
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setCoords(point);
      try {
        const result = await api('/api/student/ping', { method: 'POST', body: JSON.stringify(point) });
        setLocationMessage(result.locationValid ? `Location checked · ${result.distanceMeters} m from cohort HQ` : 'Your location is outside the cohort geofence.');
        await refresh();
      } catch (issue) { setLocationMessage(issue.message); }
      finally { setLocationBusy(false); }
    }, (issue) => {
      setLocationMessage(issue.code === 1 ? 'Location access was not allowed. Enable it to use geofenced attendance.' : 'Could not read your location. Try again near the cohort venue.');
      setLocationBusy(false);
    }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 });
  };

  const openLearningLink = (event, link) => {
    api('/api/student/activity', { method: 'POST', body: JSON.stringify({ url: link.url, title: link.name }) }).catch(() => {});
  };

  const todayRecord = data?.attendance?.find((row) => row.day === data.today);
  const studentSessionActive = data?.connection?.lastSeenAt && Date.now() - Date.parse(data.connection.lastSeenAt) <= 180_000;
  const studentLocationFresh = data?.connection?.lastLocationAt && Date.now() - Date.parse(data.connection.lastLocationAt) <= 180_000;
  const outsideAttendanceArea = Boolean(studentSessionActive && studentLocationFresh && data?.connection?.locationValid === false);
  const currentTime = new Intl.DateTimeFormat('en-NG', { timeZone: data?.timeZone || 'Africa/Lagos', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(now);

  return <div className="app-shell">
    <AppHeader account={account} role="student" onSignOut={onSignOut} active={view} onNavigate={setView} theme={theme} onToggleTheme={onToggleTheme} />
    <main className="main-content student-content">
      {view === 'profile' && <ProfileSection account={account} onAccountUpdate={onAccountUpdate} />}
      {error && <div className="alert-banner"><CircleHelp size={16} />{error}<button onClick={refresh}>Retry</button></div>}
      {view !== 'profile' && <PageIntro eyebrow={view === 'learning' ? 'LEARNING PORTALS · PORT HARCOURT' : 'STUDENT PORTAL · PORT HARCOURT'} title={view === 'learning' ? 'Your learning portals.' : `Good day, ${account.name.split(' ')[0]}.`} description={view === 'learning' ? 'Pick a platform and continue building your skills.' : 'Your learning space is ready. Keep showing up, keep building.'} action={<div className="live-clock"><span className="live-dot" /><div><small>COHORT LOCAL TIME</small><strong>{currentTime}</strong></div></div>} />}
      {view === 'overview' && <section className="student-status-strip">
        <div className="student-identity"><div className="avatar avatar-large">{initials(account.name)}</div><div><span className="section-kicker">YOUR ACCOUNT ID</span><strong>{account.studentCode || `L2E-${String(account.id).padStart(5, '0')}`}</strong><span>{data?.settings?.locationName || 'Port Harcourt cohort'}</span></div></div>
        <div className="status-divider" />
        <div className="status-chip"><span className={`status-icon ${data?.connection?.lastSeenAt && Date.now() - Date.parse(data.connection.lastSeenAt) < 120_000 ? 'good' : ''}`}><Laptop2 size={17} /></span><span><small>LAPTOP SESSION</small><strong>{data?.connection?.lastSeenAt ? 'Connected to portal' : 'Portal open'}</strong></span><i className="tiny-live" /></div>
        <div className="status-chip"><span className={`status-icon ${outsideAttendanceArea ? 'location-alert-icon' : data?.connection?.locationValid ? 'good' : ''}`}><MapPin size={17} /></span><span><small>COHORT LOCATION</small><strong>{outsideAttendanceArea ? 'Outside allowed area' : data?.connection?.distanceMeters != null ? `${data.connection.distanceMeters} m from HQ` : 'Location not checked'}</strong></span></div>
        <div className="status-chip status-attendance"><span className={`status-icon ${todayRecord && todayRecord.status !== 'present' ? 'location-alert-icon' : 'amber'}`}><CheckCircle2 size={17} /></span><span><small>TODAY’S ATTENDANCE</small><strong>{todayRecord ? attendanceLabel(todayRecord.status) : `Auto-mark · ${formatClock(data?.settings?.attendanceTime || '15:00')}`}</strong></span></div>
      </section>}

      {view === 'overview' && outsideAttendanceArea && todayRecord?.status !== 'present' && <div className="attendance-location-alert" role="alert"><MapPin size={18} /><div><strong>You’re online but outside the attendance area.</strong><p>{todayRecord ? 'Today’s attendance is marked absent because your location was outside the cohort boundary.' : `If your location is still outside the cohort boundary at ${formatClock(data?.settings?.attendanceTime || '15:00')}, today’s attendance will be marked absent.`}</p></div></div>}

      {view === 'learning' && <section className="learning-section learning-view">
        <div className="section-heading"><div><p className="eyebrow"><span className="eyebrow-dot" />YOUR LEARNING DAY</p><h2>Pick up where you left off.</h2><p>Open a learning portal and your session activity will be recorded for cohort attendance support.</p></div><button className="button button-outline" onClick={requestLocation} disabled={locationBusy}><MapPin size={15} />{locationBusy ? 'Checking…' : 'Check my location'}</button></div>
        {locationMessage && <p className="inline-feedback"><MapPin size={14} />{locationMessage}</p>}
        <div className="learning-grid">
          {LEARNING_LINKS.map((link, index) => <a key={link.name} href={link.url} target="_blank" rel="noreferrer" onClick={(event) => openLearningLink(event, link)} className={`learning-card learning-${link.tone}`}>
            <div className="learning-topline"><span className="learning-mark">{link.mark}</span><span className="link-tag">{link.tag}</span><ArrowUpRight size={17} className="link-arrow" /></div>
            <div><h3>{link.name}</h3><p>{link.detail}</p></div>
            <div className="learning-card-bottom"><span>{index === 0 ? 'Continue learning' : 'Open portal'}</span><ExternalLink size={14} /></div>
          </a>)}
        </div>
      </section>}

      {view === 'overview' && <section className="student-lower-grid">
        <AttendanceCalendar records={data?.attendance || []} today={data?.today} />
        <div className="attendance-side-column">
          <div className="panel attendance-explainer"><div className="panel-icon"><Clock3 size={18} /></div><div><span className="section-kicker">DAILY CHECK-IN</span><h3>Attendance is checked at {formatClock(data?.settings?.attendanceTime || '15:00')}.</h3><p>Keep the portal open and allow a location check near your cohort venue around the scheduled time.</p></div><div className="checkin-summary"><span><span /> Session ready</span><b>{todayRecord ? attendanceLabel(todayRecord.status) : 'Awaiting daily check'}</b></div></div>
          <div className="privacy-note"><ShieldCheck size={17} /><div><strong>Your activity is handled with care.</strong><p>Students see their attendance calendar. Learning-link activity records are visible to cohort administrators only.</p></div></div>
        </div>
      </section>}
      <footer className="app-footer"><span>Learn2Earn · Port Harcourt cohort</span><span>Need support? Contact your cohort admin.</span></footer>
    </main>
  </div>;
}

function formatClock(value) {
  const [hour, minute] = value.split(':').map(Number);
  const hour12 = hour % 12 || 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function Time12HourInput({ value, onChange }) {
  const [rawHour, rawMinute] = (value || '15:00').split(':').map(Number);
  const hour24 = Number.isFinite(rawHour) ? rawHour : 15;
  const minute = Number.isFinite(rawMinute) ? rawMinute : 0;
  const hour12 = hour24 % 12 || 12;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const updateTime = (hour, minutes, meridiem) => {
    const nextHour = (Number(hour) % 12) + (meridiem === 'PM' ? 12 : 0);
    onChange(`${String(nextHour).padStart(2, '0')}:${String(Number(minutes)).padStart(2, '0')}`);
  };
  return <div className="time12-control" aria-label="Daily check-in time">
    <select aria-label="Hour" value={hour12} onChange={(event) => updateTime(event.target.value, minute, period)}>{Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}</option>)}</select>
    <span aria-hidden="true">:</span>
    <select aria-label="Minute" value={minute} onChange={(event) => updateTime(hour12, event.target.value, period)}>{Array.from({ length: 60 }, (_, index) => index).map((item) => <option key={item} value={item}>{String(item).padStart(2, '0')}</option>)}</select>
    <select aria-label="AM or PM" value={period} onChange={(event) => updateTime(hour12, minute, event.target.value)}><option value="AM">AM</option><option value="PM">PM</option></select>
  </div>;
}

function attendanceLabel(status) {
  if (status === 'present') return 'Present';
  if (status === 'geofence_failed') return 'Absent · outside location';
  if (status === 'absent') return 'Absent';
  return 'Not marked';
}

function AttendanceCalendar({ records = [], today, ownerLabel = 'YOUR RECORD', interactive = false, selectedDay = '', onSelectDay }) {
  const [month, setMonth] = useState(() => today ? new Date(`${today}T12:00:00`) : new Date());
  useEffect(() => { if (interactive && selectedDay) setMonth(new Date(`${selectedDay}T12:00:00`)); }, [interactive, selectedDay]);
  const attendanceByDay = useMemo(() => new Map(records.map((record) => [record.day, record.status])), [records]);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const label = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric' }).format(month);
  const changeMonth = (amount) => setMonth(new Date(year, monthIndex + amount, 1));

  return <div className="panel calendar-panel">
    <div className="panel-heading"><div><span className="section-kicker">{ownerLabel}</span><h3>Attendance calendar</h3></div><div className="calendar-controls"><button aria-label="Previous month" onClick={() => changeMonth(-1)}><ArrowLeft size={15} /></button><strong>{label}</strong><button aria-label="Next month" onClick={() => changeMonth(1)}><ArrowRight size={15} /></button></div></div>
    <div className="calendar-weekdays">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}</div>
    <div className="calendar-grid">{Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} className="calendar-blank" />)}{Array.from({ length: days }, (_, index) => {
      const day = index + 1;
      const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const status = attendanceByDay.get(dateKey);
      const isToday = today === dateKey;
      const isFuture = today && dateKey > today;
      const className = `calendar-day ${status || 'no-record'} ${isToday ? 'is-today' : ''} ${isFuture ? 'is-future' : ''} ${interactive && selectedDay === dateKey ? 'is-selected' : ''}`;
      const contents = <><span>{day}</span>{status === 'present' && <Check size={12} />}{status === 'geofence_failed' && <MapPin size={12} />}{status === 'absent' && <XCircle size={12} />}</>;
      return interactive
        ? <button key={dateKey} type="button" className={className} onClick={() => onSelectDay?.(dateKey)} disabled={isFuture} aria-pressed={selectedDay === dateKey} title={status ? attendanceLabel(status) : isFuture ? 'Upcoming' : 'Select this day'}>{contents}</button>
        : <div key={dateKey} className={className} title={status ? attendanceLabel(status) : isFuture ? 'Upcoming' : 'No record'}>{contents}</div>;
    })}</div>
    <div className="calendar-legend"><span><i className="legend-present" /> Present</span><span><i className="legend-geofence" /> Absent</span><span><i className="legend-empty" /> No record</span></div>
  </div>;
}

function AdminWorkspace({ account, onAccountUpdate, onSignOut, theme, onToggleTheme }) {
  const [view, setView] = useState('overview');
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [exportDay, setExportDay] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [activityData, setActivityData] = useState(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [settings, setSettings] = useState(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [newStudentOpen, setNewStudentOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const result = await api('/api/admin/dashboard');
      setData(result);
      setExportDay((current) => current || result.today);
      setSettings(result.settings);
      setError('');
    } catch (issue) { setError(issue.message); }
  }, []);

  useEffect(() => { refresh(); const timer = setInterval(refresh, 30_000); return () => clearInterval(timer); }, [refresh]);

  const filteredStudents = useMemo(() => (data?.students || []).filter((student) => `${student.name} ${student.studentCode || ''} ${student.email}`.toLowerCase().includes(search.toLowerCase())), [data, search]);

  const openStudent = async (student) => {
    setSelectedStudent(student);
    setActivityData(null);
    setActivityLoading(true);
    try { setActivityData(await api(`/api/admin/students/${student.id}/activity`)); }
    catch (issue) { setError(issue.message); }
    finally { setActivityLoading(false); }
  };

  const refreshStudentAttendance = async (student) => {
    const result = await api(`/api/admin/students/${student.id}/activity`);
    setActivityData(result);
    await refresh();
  };

  const saveSettings = async () => {
    setFeedback('');
    try {
      const result = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settings) });
      setSettings(result.settings);
      setFeedback('Cohort settings saved.');
      refresh();
    } catch (issue) { setFeedback(issue.message); }
  };

  const setCurrentLocation = () => {
    setFeedback('');
    if (!window.isSecureContext) {
      setFeedback('Browser location requires HTTPS, or localhost for local development. Open the app securely and try again.');
      return;
    }
    if (!navigator.geolocation) {
      setFeedback('This browser does not provide location access. Open the app in a browser with location permission enabled.');
      return;
    }
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      const { latitude, longitude, accuracy } = position.coords;
      try {
        const updatedSettings = { ...settings, latitude, longitude, geofenceEnabled: true };
        const result = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(updatedSettings) });
        setSettings(result.settings);
        setFeedback(`Location locked as the cohort center (about ±${Math.round(accuracy)} m accuracy).`);
      } catch (issue) {
        setFeedback(issue.message || 'Location was found but could not be saved. Please try again.');
      } finally { setLocationBusy(false); }
    }, (issue) => {
      const message = issue.code === 1
        ? 'Location permission was denied. Allow location access in your browser settings, then try again.'
        : issue.code === 2
          ? 'Your current location could not be determined. Check device location services and try again.'
          : 'Location request timed out. Try again where your device has a clearer location signal.';
      setFeedback(message);
      setLocationBusy(false);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  };

  const exportCsv = async (day = exportDay || data?.today) => {
    if (!day) return;
    try {
      const response = await api(`/api/admin/export.csv?day=${encodeURIComponent(day)}`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `learn2earn-attendance-${day}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (issue) { setError(issue.message); }
  };

  const exportPreviousDay = () => {
    const baseDay = data?.today || exportDay;
    if (!baseDay) return;
    const previous = new Date(`${baseDay}T00:00:00.000Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    exportCsv(previous.toISOString().slice(0, 10));
  };

  const createStudent = async (body) => {
    const result = await api('/api/admin/students', { method: 'POST', body: JSON.stringify(body) });
    await refresh();
    setNewStudentOpen(false);
    setFeedback(result.verification?.developmentLink ? `Student created. Share the temporary password securely. Local verification link: ${result.verification.developmentLink}` : result.verification?.sent ? 'Student created. A verification email was sent. Share the temporary password securely.' : 'Student created. Share the temporary password securely; email verification can be resent after sign-in.');
  };

  return <div className="app-shell">
    <AppHeader account={account} role="admin" onSignOut={onSignOut} active={view} onNavigate={setView} theme={theme} onToggleTheme={onToggleTheme} />
    <main className="main-content admin-content">
      {view === 'profile' && <ProfileSection account={account} onAccountUpdate={onAccountUpdate} />}
      {error && <div className="alert-banner"><CircleHelp size={16} />{error}<button onClick={refresh}>Retry</button></div>}
      {view === 'overview' && <>
        <PageIntro eyebrow="ADMIN CONSOLE · PORT HARCOURT" title="Cohort at a glance." description="A clear view of attendance, activity, and today’s student sessions." action={<div className="date-stamp"><CalendarDays size={16} />{data ? localDateLabel(`${data.today}T12:00:00`, { weekday: 'long', month: 'long', day: 'numeric' }) : 'Loading today'}</div>} />
        <section className="metric-grid">
          <MetricCard label="REGISTERED STUDENTS" value={data?.summary.totalStudents ?? '—'} sub="Accounts in this cohort" icon={<Users size={18} />} tone="green" />
          <MetricCard label="ACTIVE RIGHT NOW" value={data?.summary.activeStudents ?? '—'} sub="Seen in the last 2 minutes" icon={<MonitorCheck size={18} />} tone="blue" live />
          <MetricCard label="PRESENT TODAY" value={data?.summary.presentToday ?? '—'} sub="Attendance marked in range" icon={<CheckCircle2 size={18} />} tone="mint" />
          <MetricCard label="NEEDS ATTENTION" value={data?.summary.needsAttention ?? '—'} sub="Absent or outside geofence" icon={<Compass size={18} />} tone="amber" />
        </section>
        <section className="admin-overview-grid">
          <div className="panel roster-panel">
            <div className="panel-heading roster-heading"><div><span className="section-kicker">LIVE COHORT</span><h3>Student sessions</h3></div><div className="roster-actions"><div className="search-field"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a student" aria-label="Find a student" /></div><button className="button button-small button-outline" onClick={() => exportCsv(data?.today)}><Download size={14} />Export today</button></div></div>
            <StudentTable students={filteredStudents} onOpen={openStudent} compact />
            <button className="table-link" onClick={() => setView('students')}>View all students <ArrowRight size={14} /></button>
          </div>
          <div className="admin-side-stack">
            <div className="panel cutoff-panel"><div className="cutoff-top"><div className="panel-icon"><Clock3 size={18} /></div><span className="settings-live"><i /> SCHEDULED</span></div><span className="section-kicker">AUTOMATIC ATTENDANCE</span><h3>{settings ? formatClock(settings.attendanceTime) : '3:00 PM'}</h3><p>Students are checked against the cohort location at this time.</p><button className="text-button" onClick={() => setView('settings')}>Manage schedule <ArrowRight size={14} /></button></div>
            <div className="panel recent-panel"><div className="panel-heading"><div><span className="section-kicker">LEARNING PORTALS</span><h3>Latest activity</h3></div><Activity size={17} className="muted-icon" /></div>{(data?.recentActivity || []).length ? <div className="recent-list">{data.recentActivity.slice(0, 5).map((item) => <div className="recent-row" key={item.id}><span className="recent-icon"><Globe2 size={14} /></span><div><strong>{item.name}</strong><small>{item.title} · {formatTime(item.created_at)}</small></div></div>)}</div> : <div className="empty-recent"><Activity size={18} /><span>Portal activity will appear here when students open learning links.</span></div>}</div>
          </div>
        </section>
        <div className="admin-footer-rail"><div><ShieldCheck size={16} /><span>Activity records are visible to authorized cohort admins.</span></div><button className="text-button" onClick={() => setSetupOpen(true)}><Terminal size={14} /> Agent setup guide</button></div>
      </>}
      {view === 'students' && <>
        <PageIntro eyebrow="COHORT ROSTER" title="Your students." description="Review session status, attendance, geofence distance, and learning activity." action={<button className="button button-primary" onClick={() => setNewStudentOpen(true)}><Plus size={16} />Add student</button>} />
        <div className="roster-toolbar panel"><div className="search-field search-wide"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, student ID, or email" /></div><div className="toolbar-right"><span>{filteredStudents.length} student{filteredStudents.length === 1 ? '' : 's'}</span><label className="export-day-field"><span>Attendance date</span><input type="date" value={exportDay} max={data?.today || undefined} onChange={(event) => setExportDay(event.target.value)} /></label><button className="button button-outline" onClick={() => exportCsv()} disabled={!exportDay}><ArrowDownToLine size={15} />Export selected day</button><button className="button button-small button-outline" onClick={exportPreviousDay}><Download size={14} />Export previous day</button></div></div>
        <div className="panel full-roster"><StudentTable students={filteredStudents} onOpen={openStudent} /></div>
        {feedback && <div className="feedback-banner"><CheckCircle2 size={16} />{feedback}</div>}
      </>}
      {view === 'learning' && <>
        <PageIntro eyebrow="LEARNING PORTALS" title="Learning activity." description="Open the cohort learning platforms and review recent student portal activity." />
        <section className="admin-learning-layout">
          <div className="learning-grid admin-learning-grid">{LEARNING_LINKS.map((link) => <a key={link.name} href={link.url} target="_blank" rel="noreferrer" className={`learning-card learning-${link.tone}`}><div className="learning-topline"><span className="learning-mark">{link.mark}</span><span className="link-tag">{link.tag}</span><ArrowUpRight size={17} className="link-arrow" /></div><div><h3>{link.name}</h3><p>{link.detail}</p></div><div className="learning-card-bottom"><span>Open portal</span><ExternalLink size={14} /></div></a>)}</div>
          <div className="panel recent-panel admin-learning-activity"><div className="panel-heading"><div><span className="section-kicker">STUDENT SESSIONS</span><h3>Recent portal activity</h3></div><Activity size={17} className="muted-icon" /></div>{(data?.recentActivity || []).length ? <div className="recent-list">{data.recentActivity.map((item) => <div className="recent-row" key={item.id}><span className="recent-icon"><Globe2 size={14} /></span><div><strong>{item.name}</strong><small>{item.title} · {formatTime(item.created_at)}</small></div></div>)}</div> : <div className="empty-recent"><Activity size={18} /><span>Portal activity will appear here when students open learning links.</span></div>}</div>
        </section>
      </>}
      {view === 'settings' && settings && <>
        <PageIntro eyebrow="COHORT CONTROLS" title="Attendance settings." description="Set the check-in time and lock the cohort boundary to your current location." />
        <div className="settings-layout">
          <section className="panel settings-card"><div className="settings-title"><div className="settings-icon"><Clock3 size={19} /></div><div><span className="section-kicker">AUTOMATIC CHECK-IN</span><h3>Daily attendance time</h3><p>Attendance is marked once per cohort day after this time.</p></div></div><label className="field-label">MARKING TIME <Time12HourInput value={settings.attendanceTime} onChange={(attendanceTime) => setSettings({ ...settings, attendanceTime })} /></label><div className="setting-hint"><CircleHelp size={15} />Students need a recent portal session and location check at the scheduled time.</div></section>
          <section className="panel settings-card"><div className="settings-title settings-location-title"><div className="settings-icon blue-icon"><MapPin size={19} /></div><div><span className="section-kicker">COHORT GEOFENCE</span><h3>Location boundary</h3><p>Use your device’s current position as the center. Students are checked against this saved point.</p></div></div><button className="button button-outline current-location-button" onClick={setCurrentLocation} disabled={locationBusy}><MapPin size={15} />{locationBusy ? 'Finding and saving…' : 'Lock to my current location'}</button><label className="toggle-row"><span><strong>Geofence validation</strong><small>Require a location check inside the boundary</small></span><input type="checkbox" checked={settings.geofenceEnabled} onChange={(event) => setSettings({ ...settings, geofenceEnabled: event.target.checked })} /><i /></label><div className="settings-fields"><label className="field-label">LOCATION NAME<input value={settings.locationName} onChange={(event) => setSettings({ ...settings, locationName: event.target.value })} /></label><div className="coordinate-row"><label className="field-label">LOCKED LATITUDE<input type="number" step="0.000001" value={Number(settings.latitude).toFixed(6)} readOnly /></label><label className="field-label">LOCKED LONGITUDE<input type="number" step="0.000001" value={Number(settings.longitude).toFixed(6)} readOnly /></label></div><label className="field-label">RADIUS · METERS<input type="number" min="25" max="10000" step="25" value={settings.radiusMeters} onChange={(event) => setSettings({ ...settings, radiusMeters: Number(event.target.value) })} /></label></div><div className="setting-hint"><Shield size={15} />{feedback || 'The saved cohort center stays fixed until an admin locks a new position.'} Browser location may be spoofed, so it is not proof of physical presence.</div></section>
          <div className="settings-savebar"><span>{feedback || 'Changes apply to future attendance checks.'}</span><button className="button button-primary" onClick={saveSettings}><Check size={16} />Save settings</button></div>
        </div>
      </>}
      <footer className="app-footer"><span>Learn2Earn · Admin workspace</span><span>Access is limited to cohort administrators.</span></footer>
    </main>
    {selectedStudent && <ActivityModal student={selectedStudent} data={activityData} loading={activityLoading} onAttendanceUpdate={refreshStudentAttendance} onClose={() => setSelectedStudent(null)} />}
    {newStudentOpen && <NewStudentModal onClose={() => setNewStudentOpen(false)} onCreate={createStudent} />}
    {setupOpen && <SetupModal onClose={() => setSetupOpen(false)} />}
  </div>;
}

function MetricCard({ label, value, sub, icon, tone, live }) {
  return <div className="panel metric-card"><div className={`metric-icon metric-${tone}`}>{icon}</div>{live && <span className="metric-live"><i />LIVE</span>}<span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-sub">{sub}</span></div>;
}

function StudentTable({ students, onOpen, compact = false }) {
  if (!students.length) return <div className="empty-table"><Users size={20} /><strong>No students match this search.</strong><span>Try a different name or student ID.</span></div>;
  return <div className="table-scroll"><table className={compact ? 'student-table compact-table' : 'student-table'}><thead><tr><th>STUDENT</th><th>SESSION</th><th>LOCATION</th><th>ATTENDANCE</th><th>PORTAL ACTIVITY</th><th /></tr></thead><tbody>{students.map((student) => {
    const locationIsFresh = student.lastLocationAt && Date.now() - Date.parse(student.lastLocationAt) <= 180_000;
    const outsideNow = Boolean(locationIsFresh && student.locationValid === false && student.isActive);
    const outsideRecorded = Boolean(locationIsFresh && student.locationValid === false && ['absent', 'geofence_failed'].includes(student.attendanceStatus));
    const locationIssue = outsideNow || outsideRecorded;
    return <tr key={student.id} className={locationIssue ? 'location-alert-row' : ''}>
      <td><div className="student-cell"><span className="avatar table-avatar">{initials(student.name)}</span><span><strong>{student.name}</strong><small>{student.studentCode || student.email}</small></span></div></td>
      <td><span className={`session-state ${student.isActive ? 'online' : ''}`}><i />{student.isActive ? 'Active' : 'Offline'}</span><small className="sub-cell">{student.lastSeenAt ? formatTime(student.lastSeenAt) : 'No recent session'}</small></td>
      <td><span className={`location-state ${locationIssue ? 'outside' : ''}`} title={locationIssue ? 'Outside the cohort geofence' : undefined}>{locationIssue ? <><XCircle size={13} /> Outside · {student.distanceMeters ?? '—'} m</> : student.distanceMeters == null ? <><MapPin size={13} /> Not checked</> : <><MapPin size={13} /> {student.distanceMeters} m away</>}</span>{outsideNow && <small className="location-warning-caption">Outside attendance area</small>}</td>
      <td><AttendancePill status={student.attendanceStatus} willBeAbsent={outsideNow && !student.attendanceStatus} outsideLocation={locationIssue} /></td>
      <td><span className="activity-count"><Activity size={13} />{student.activitiesToday} <small>links</small></span></td>
      <td><button className="icon-button view-button" aria-label={`View ${student.name} activity`} onClick={() => onOpen(student)}><Eye size={15} /></button></td>
    </tr>;
  })}</tbody></table></div>;
}

function AttendancePill({ status, willBeAbsent = false, outsideLocation = false }) {
  if (willBeAbsent) return <span className="attendance-pill absent" title="Attendance will be marked absent if the student remains outside at the scheduled check-in"><i />Will be absent</span>;
  if (outsideLocation && ['absent', 'geofence_failed'].includes(status)) return <span className="attendance-pill absent" title="Absent because the recorded location is outside the cohort geofence"><i />Absent · outside</span>;
  const state = status || 'pending';
  const labels = { present: 'Present', geofence_failed: 'Absent · outside', absent: 'Absent', pending: 'Pending' };
  return <span className={`attendance-pill ${state}`}><i />{labels[state]}</span>;
}

function ActivityModal({ student, data, loading, onAttendanceUpdate, onClose }) {
  const [selectedDay, setSelectedDay] = useState('');
  const [status, setStatus] = useState('present');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [correctionMessage, setCorrectionMessage] = useState('');
  const [correctionError, setCorrectionError] = useState('');
  useEffect(() => {
    if (!selectedDay && data?.today) {
      setSelectedDay(data.today);
      const todaysRecord = (data?.attendance || []).find((record) => record.day === data.today);
      setStatus(todaysRecord?.status === 'present' ? 'present' : 'absent');
    }
  }, [data?.today, selectedDay]);
  const selectedRecord = (data?.attendance || []).find((record) => record.day === selectedDay);
  const selectDay = (day) => {
    setSelectedDay(day);
    const existing = (data?.attendance || []).find((record) => record.day === day);
    setStatus(existing?.status === 'present' ? 'present' : 'absent');
    setReason(''); setCorrectionError(''); setCorrectionMessage('');
  };
  const saveAttendance = async () => {
    if (!selectedDay) return;
    setSaving(true); setCorrectionMessage(''); setCorrectionError('');
    try {
      await api('/api/admin/students/' + student.id + '/attendance/' + selectedDay + '/mark', { method: 'POST', body: JSON.stringify({ status, reason }) });
      await onAttendanceUpdate(student);
      setReason('');
      setCorrectionMessage('Attendance for ' + localDateLabel(selectedDay + 'T12:00:00', { month: 'long', day: 'numeric', year: 'numeric' }) + ' saved as ' + status + '. The change is recorded in the audit history.');
    } catch (issue) { setCorrectionError(issue.message); }
    finally { setSaving(false); }
  };
  const corrections = data?.corrections || [];
  const absentDays = (data?.attendance || [])
    .filter((record) => ['absent', 'geofence_failed'].includes(record.status))
    .sort((a, b) => b.day.localeCompare(a.day));
  return <ModalFrame onClose={onClose} label={'Student activity for ' + student.name} className="student-profile-modal">
    <div className="modal-header"><div><span className="section-kicker">STUDENT PROFILE</span><h2>{student.name}</h2><p>{student.studentCode || student.email} · {student.email}</p></div><button className="icon-button" onClick={onClose} aria-label="Close activity details"><X size={18} /></button></div>
    <div className="modal-summary"><div><small>SESSION</small><strong>{student.isActive ? 'Active now' : 'Offline'}</strong></div><div><small>TODAY’S ATTENDANCE</small><strong>{student.attendanceStatus ? attendanceLabel(student.attendanceStatus) : 'Pending'}</strong></div><div><small>LOCATION CHECK</small><strong>{student.distanceMeters == null ? 'Not checked' : student.distanceMeters + ' m from HQ'}</strong></div></div>
    <div className="modal-content-grid"><div className="modal-section"><div className="modal-section-title"><div><span className="section-kicker">RECENT LEARNING LINKS</span><h3>Activity history</h3></div><span className="count-badge">{data?.activity?.length ?? 0}</span></div>{loading ? <div className="modal-loading">Loading student history…</div> : !data?.activity?.length ? <div className="modal-empty"><Activity size={18} /><span>No learning links have been recorded yet.</span></div> : <div className="activity-log-list">{data.activity.map((item, index) => <div className="activity-log-row" key={item.created_at + '-' + index}><span className="log-bullet"><Globe2 size={13} /></span><div className="log-main"><strong>{item.title}</strong><a href={item.url} target="_blank" rel="noreferrer">{item.url}</a></div><time>{formatTime(item.created_at)}</time></div>)}</div>}
        <section className="attendance-review attendance-audit"><div className="attendance-editor-heading"><div><span className="section-kicker">AUDIT HISTORY</span><h3>Attendance changes</h3></div><span className="count-badge">{corrections.length}</span></div>{corrections.length ? <div className="attendance-audit-list">{corrections.map((record) => <article className="attendance-audit-row" key={record.id}><div className="attendance-audit-row-heading"><strong>{localDateLabel(record.day + 'T12:00:00', { month: 'short', day: 'numeric', year: 'numeric' })}</strong><span className={'attendance-audit-status ' + record.new_status}>{attendanceLabel(record.new_status)}</span></div><span className="attendance-audit-meta">{record.previous_status ? 'Changed from ' + attendanceLabel(record.previous_status) : 'Attendance recorded'} · {record.admin_name} · {localDateLabel(record.created_at, { month: 'short', day: 'numeric', year: 'numeric' })} at {formatTime(record.created_at)}</span><p>{record.reason}</p></article>)}</div> : <div className="attendance-audit-empty">Attendance edits will appear here with the date, admin, and reason.</div>}</section>
      </div>
      <div className="modal-section modal-calendar-section"><AttendanceCalendar records={data?.attendance || []} today={data?.today} ownerLabel="STUDENT ATTENDANCE" interactive selectedDay={selectedDay} onSelectDay={selectDay} />
        <section className="attendance-review absence-history" aria-label="All recorded absent days">
          <div className="attendance-editor-heading"><div><span className="section-kicker">ALL RECORDED DATES</span><h3>Absent days</h3></div><span className="count-badge">{loading ? '…' : absentDays.length}</span></div>
          {loading ? <p role="status">Loading absent days…</p> : absentDays.length ? <div className="absence-history-list">{absentDays.map((record) => <button type="button" key={record.day} className="absence-history-row" aria-pressed={selectedDay === record.day} onClick={() => selectDay(record.day)}><time dateTime={record.day}>{localDateLabel(record.day + 'T12:00:00', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</time><AttendancePill status={record.status} /></button>)}</div> : <p>No recorded absences.</p>}
          <p className="attendance-editor-note">All recorded months, newest first. Select a date to review or correct it. Days without an attendance record are not counted.</p>
        </section>
        {correctionMessage && <p className="attendance-correction-feedback" role="status">{correctionMessage}</p>}
        {correctionError && <p className="attendance-correction-feedback attendance-correction-error" role="alert">{correctionError}</p>}
        <section className="attendance-review attendance-editor"><div className="attendance-editor-heading"><div><span className="section-kicker">ADMIN ATTENDANCE</span><h3>Set attendance</h3></div><span className={'attendance-current-state ' + (selectedRecord?.status === 'present' ? 'is-present' : selectedRecord ? 'is-absent' : '')}><i />{selectedRecord ? attendanceLabel(selectedRecord.status) : 'No record yet'}</span></div>
          <label className="attendance-date-field"><span>Choose a date</span><input type="date" value={selectedDay} max={data?.today || undefined} onChange={(event) => event.target.value && selectDay(event.target.value)} /></label>
          <div className="attendance-status-choice" role="group" aria-label="Attendance status"><button type="button" className={status === 'present' ? 'selected present-choice' : ''} onClick={() => setStatus('present')}><Check size={15} /> Present</button><button type="button" className={status === 'absent' ? 'selected absent-choice' : ''} onClick={() => setStatus('absent')}><XCircle size={15} /> Absent</button></div>
          <label className="attendance-reason-field"><span>Reason for this change (optional)</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} placeholder="Add a note if helpful." /></label>
          <button className="button button-primary attendance-save-button" onClick={saveAttendance} disabled={saving || !selectedDay}>{saving ? 'Saving attendance…' : 'Save as ' + status}</button>
          <p className="attendance-editor-note">Choose a day on the calendar or date field. Every manual entry is saved with your name and reason.</p>
        </section>
      </div></div>
    <div className="modal-footer"><span><ShieldCheck size={14} /> Admin-only student record</span><button className="button button-outline" onClick={onClose}>Close profile</button></div>
  </ModalFrame>;
}

function NewStudentModal({ onClose, onCreate }) {
  const [form, setForm] = useState({ name: '', email: '', studentCode: '', temporaryPassword: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await onCreate(form); } catch (issue) { setError(issue.message); } finally { setBusy(false); }
  };
  return <ModalFrame onClose={onClose} label="Create student account"><div className="modal-header"><div><span className="section-kicker">COHORT ACCESS</span><h2>Add a student.</h2><p>Create a student sign-in for the Port Harcourt workspace.</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div><form className="new-student-form" onSubmit={submit}><label>Full name<input autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label><label>Email address<input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></label><label>Account ID<input value={form.studentCode} onChange={(event) => setForm({ ...form, studentCode: event.target.value })} placeholder="L2E-PH-006" required /></label><label>Temporary password<input type="password" minLength="12" value={form.temporaryPassword} onChange={(event) => setForm({ ...form, temporaryPassword: event.target.value })} required /><small>Use at least 12 characters. Share it directly with the student.</small></label>{error && <p className="form-error">{error}</p>}<div className="modal-footer"><span>Student records remain private to admins.</span><button className="button button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}<ArrowRight size={15} /></button></div></form></ModalFrame>;
}

function SetupModal({ onClose }) {
  const [tab, setTab] = useState('tracking');
  return <ModalFrame onClose={onClose} label="Agent setup guide"><div className="modal-header"><div><span className="section-kicker">SETUP GUIDE</span><h2>Connect the cohort workspace.</h2><p>Local app setup and the current browser activity integration.</p></div><button className="icon-button" onClick={onClose} aria-label="Close setup guide"><X size={18} /></button></div><div className="setup-tabs"><button className={tab === 'tracking' ? 'selected' : ''} onClick={() => setTab('tracking')}><Activity size={15} /> Activity capture</button><button className={tab === 'running' ? 'selected' : ''} onClick={() => setTab('running')}><Terminal size={15} /> Run locally</button></div>{tab === 'tracking' ? <div className="setup-body"><div className="setup-callout"><ShieldCheck size={18} /><div><strong>Visible, limited activity capture</strong><p>The student portal records when a student opens Modigo, Talent Nation, or freeCodeCamp through the learning cards. It does not inspect unrelated tabs or browser history.</p></div></div><div className="setup-step"><span>01</span><div><strong>Student signs in</strong><p>The student account starts its own visible session and can request a location check for attendance.</p></div></div><div className="setup-step"><span>02</span><div><strong>Learning links are recorded</strong><p>Each click on a listed learning portal sends its title and URL to the authenticated server session.</p></div></div><div className="setup-step"><span>03</span><div><strong>Admin reviews activity</strong><p>Only the admin API exposes student activity. Students only receive their own attendance calendar.</p></div></div><div className="setup-warning"><CircleHelp size={15} />A web app cannot monitor applications running outside itself. A future desktop agent or browser extension needs separate installation, explicit notice, and security review.</div></div> : <div className="setup-body"><div className="setup-step"><span>01</span><div><strong>Install packages</strong><code>npm install</code></div></div><div className="setup-step"><span>02</span><div><strong>Set local environment</strong><p>Copy <code>.env.example</code> to <code>.env</code> and enter your private configuration values.</p></div></div><div className="setup-step"><span>03</span><div><strong>Start the app</strong><code>npm run dev</code><p>Open <code>http://127.0.0.1:5173</code>. The API uses port 4000 and stores data in Neon PostgreSQL.</p></div></div><div className="setup-warning"><LockKeyhole size={15} />For public registration, deploy the app over HTTPS and configure working email delivery, strong private secrets, database backups, and the separate attendance worker.</div></div>}<div className="modal-footer"><span>Learn2Earn · Port Harcourt cohort</span><button className="button button-outline" onClick={onClose}>Done</button></div></ModalFrame>;
}

function ModalFrame({ children, onClose, label, className = '' }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className={'modal-sheet ' + className} role="dialog" aria-modal="true" aria-label={label}>{children}</section></div>;
}

export default App;
