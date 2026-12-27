import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, setHandlers } from './api.js';
import { Btn, toast } from './ui.jsx';
import { LoginView, ForgotView, ResetView, ChangePasswordView } from './auth.jsx';
import { ClientDashboard } from './client.jsx';
import { InternDashboard } from './intern.jsx';
import { LeadDashboard } from './lead.jsx';

const route = () => {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path, params: new URLSearchParams(query) };
};
const go = (path) => { window.location.hash = path; };

export default function App() {
  const [me, setMe] = useState(null); // { user, mustChangePassword }
  const [meLoaded, setMeLoaded] = useState(false);
  const [hash, setHash] = useState(window.location.hash);
  const meRef = useRef(null);
  meRef.current = me;

  const loadMe = useCallback(async () => {
    let m = null;
    try { m = await api.get('/api/auth/me', { quiet: true }); } catch { m = null; }
    setMe(m);
    setMeLoaded(true);
    return m;
  }, []);

  useEffect(() => {
    setHandlers(
      () => {
        setMe(null);
        setMeLoaded(true);
        if (!['/login', '/forgot', '/reset'].includes(route().path)) go('/login');
      },
      () => { if (meRef.current) setMe({ ...meRef.current, mustChangePassword: true }); },
    );
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    loadMe();
    return () => window.removeEventListener('hashchange', onHash);
  }, [loadMe]);

  const logout = useCallback(async () => {
    try { await api.post('/api/auth/logout', {}, { quiet: true }); } catch { /* already out */ }
    setMe(null);
    go('/login');
    toast('You have been logged out.');
  }, []);

  const { path, params } = route();
  void hash; // re-render on hashchange

  const shell = (content) => (
    <div>
      <header className="topbar">
        <div className="topbar-in">
          <div className="brand">CSA <span>Dashboard</span></div>
          <div className="who">
            {me.user.name}
            <span className="role-tag">{{ client: 'User', intern: 'Associate', teamlead: 'Manager' }[me.user.role] || me.user.role}</span>
          </div>
          <Btn small onClick={() => go('/change-password')}>Change password</Btn>
          <Btn small onClick={logout}>Log out</Btn>
        </div>
      </header>
      <main id="main" tabIndex="-1">{content}</main>
    </div>
  );

  const open = ['/forgot', '/reset', '/login'];
  if (open.includes(path)) {
    if (path === '/login') {
      return (
        <LoginView
          onDone={async () => {
            const m = await loadMe();
            go(m?.mustChangePassword ? '/change-password' : '/');
          }}
        />
      );
    }
    if (path === '/forgot') return <ForgotView />;
    return <ResetView token={params.get('token') || ''} />;
  }
  if (!meLoaded) return <div className="loading">Loading…</div>;
  if (!me) {
    // Mirror vanilla: bounce to login (deferred to avoid setState during render).
    queueMicrotask(() => { if (route().path !== '/login') go('/login'); });
    return <div className="loading">Loading…</div>;
  }
  if (me.mustChangePassword || path === '/change-password') {
    return shell(
      <ChangePasswordView
        forced={me.mustChangePassword}
        onDone={async () => { await loadMe(); go('/'); toast('Password changed.'); }}
      />,
    );
  }
  // The server decides what each role may load; the UI simply opens the dashboard for the signed-in role.
  const dashboards = { client: ClientDashboard, intern: InternDashboard, teamlead: LeadDashboard };
  const Dashboard = dashboards[me.user.role];
  if (Dashboard) {
    return <Dashboard me={me} path={path} onLogout={logout} onChangePassword={() => go('/change-password')} />;
  }
  return shell(<div className="card"><p>Unsupported role.</p></div>);
}
