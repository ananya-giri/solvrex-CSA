import React, { useId, useState } from 'react';
import { LOGO } from './logo.js';
import { api } from './api.js';
import { Field, Banner } from './ui.jsx';

function Card({ title, sub, children }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-left">
          <img className="auth-logo" src={LOGO} alt="CSA logo" />
          <h1>Career Service <span>Administration</span></h1>
          <p className="auth-tag">Your registered e-mail is your key.</p>
        </div>
        <div className="auth-right">
          <div className="auth-head">
            <h2>{title}</h2>
            {sub ? <p className="sub">{sub}</p> : null}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function PasswordField({ label, hint, value, onChange, ...attrs }) {
  const [showing, setShowing] = useState(false);
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pw-wrap">
        <input id={id} type={showing ? 'text' : 'password'} value={value} onChange={onChange} {...attrs} />
        <button
          type="button" className="pw-toggle"
          aria-label={showing ? 'Hide password' : 'Show password'}
          aria-pressed={String(showing)}
          onClick={() => setShowing(!showing)}
        >
          {showing ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

function AuthForm({ submitLabel, onSubmit, children }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(''); setBusy(true);
        try { await onSubmit(); } catch (x) { setErr(x.message); }
        setBusy(false);
      }}
    >
      <p className="form-error auth-error" role="alert" hidden={!err}>{err}</p>
      {children}
      <button className="btn btn-primary auth-submit" type="submit" disabled={busy}>{submitLabel}</button>
    </form>
  );
}

export function LoginView({ onDone }) {
  const [selectedRole, setSelectedRole] = useState('client');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const roles = [
    { id: 'client', label: 'User', hint: 'View-only progress, applications & ATS score.' },
    { id: 'intern', label: 'Associate', hint: 'Manage assigned users & submit applications.' },
    { id: 'teamlead', label: 'Manager', hint: 'Verify work, assign associates & manage accounts.' },
  ];
  const active = roles.find((r) => r.id === selectedRole) || roles[0];
  return (
    <Card title="Welcome back" sub="Accounts are created by your Manager.">
      <div className="auth-role-tabs" role="tablist" aria-label="Select role">
        {roles.map((r) => (
          <button
            key={r.id} type="button" role="tab"
            className={`auth-role-tab${selectedRole === r.id ? ' active' : ''}`}
            aria-selected={String(selectedRole === r.id)}
            onClick={() => setSelectedRole(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>
      <p className="auth-role-hint">{active.hint}</p>
      <AuthForm
        submitLabel={`Sign in as ${active.label} →`}
        onSubmit={async () => {
          await api.post('/api/auth/login', { email, password, role: selectedRole }, { quiet: true });
          await onDone();
        }}
      >
        <Field label="Registered e-mail address">
          <input type="email" autoComplete="username" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <PasswordField label="Password" autoComplete="current-password" placeholder="Enter your password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </AuthForm>
      <div className="auth-footer">
        <p className="auth-links"><a href="#/forgot">Forgot your password?</a></p>
      </div>
    </Card>
  );
}

export function ForgotView() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState('');
  return (
    <Card title="Reset your password" sub="Enter your e-mail and we will send a link that works for 1 hour.">
      <AuthForm
        submitLabel="Send reset link"
        onSubmit={async () => {
          const r = await api.post('/api/auth/forgot-password', { email });
          setDone(r.message);
        }}
      >
        <Field label="Registered e-mail address">
          <input type="email" autoComplete="username" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </AuthForm>
      <div>{done ? <Banner kind="ok">{done}</Banner> : null}</div>
      <div className="auth-footer">
        <p className="auth-links"><a href="#/login">Back to log in</a></p>
      </div>
    </Card>
  );
}

export function ResetView({ token }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  if (!token) {
    return (
      <Card title="Reset link missing">
        <Banner kind="error">This link is incomplete. Request a new reset link.</Banner>
        <div className="auth-footer">
          <p className="auth-links"><a href="#/forgot">Request a new link</a></p>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Choose a new password">
      <AuthForm
        submitLabel="Set new password"
        onSubmit={async () => {
          if (pw !== pw2) throw new Error('The two passwords do not match.');
          await api.post('/api/auth/reset-password', { token, newPassword: pw });
          window.location.hash = '/login';
        }}
      >
        <PasswordField label="New password" autoComplete="new-password" required hint="At least 10 characters, with a letter and a number." value={pw} onChange={(e) => setPw(e.target.value)} />
        <PasswordField label="Repeat new password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </AuthForm>
    </Card>
  );
}

export function ChangePasswordView({ forced, onDone }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  return (
    <div className="card">
      <h2>{forced ? 'Choose your own password to continue' : 'Change password'}</h2>
      {forced ? <Banner kind="info">Your account uses a temporary password. Set a new one before using the dashboard.</Banner> : null}
      <AuthForm
        submitLabel="Change password"
        onSubmit={async () => {
          if (pw !== pw2) throw new Error('The two new passwords do not match.');
          await api.post('/api/auth/change-password', { currentPassword: cur, newPassword: pw });
          await onDone();
        }}
      >
        <PasswordField label="Current password" autoComplete="current-password" required hint={forced ? 'Use the temporary password you were given.' : null} value={cur} onChange={(e) => setCur(e.target.value)} />
        <PasswordField label="New password" autoComplete="new-password" required hint="At least 10 characters, with a letter and a number." value={pw} onChange={(e) => setPw(e.target.value)} />
        <PasswordField label="Repeat new password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </AuthForm>
      {forced ? null : <p className="small-note">Changing your password signs you out of other devices.</p>}
    </div>
  );
}
