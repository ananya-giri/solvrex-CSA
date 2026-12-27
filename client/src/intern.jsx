import React, { useEffect, useState } from 'react';
import { LOGO } from './logo.js';
import { api } from './api.js';
import {
  css, fmtDate, Pill, YesNo, JobLink, Btn, Field, Select,
  toast, Banner, openModal, Table, Icon, RawSvg,
} from './ui.jsx';

const PLATFORMS = ['LinkedIn', 'Indeed', 'Jobright', 'Career portal'];

function readResumePdf(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Resume PDF could not be read.'));
    reader.onload = () => resolve({ name: file.name, dataBase64: String(reader.result).split(',')[1] || '' });
    reader.readAsDataURL(file);
  });
}

function validateResumeAndAts(resumeFile, atsScore, { resumeRequired }) {
  if (resumeRequired && !resumeFile) return 'Upload Resume (PDF) is mandatory.';
  if (resumeFile && !/\.pdf$/i.test(resumeFile.name)) return 'Resume must be a PDF file.';
  if (resumeFile && resumeFile.size > 5 * 1024 * 1024) return 'Resume PDF must be 5 MB or smaller.';
  const ats = Number(atsScore);
  if (atsScore === '' || atsScore === null || atsScore === undefined || !Number.isFinite(ats) || ats < 1 || ats > 100) {
    return 'ATS Score is mandatory and must be between 1 and 100.';
  }
  return '';
}
const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'home' },
  { id: 'users', label: 'My Users', icon: 'users' },
  { id: 'work', label: 'My Work', icon: 'briefcase' },
  { id: 'add', label: 'Add / Edit Application', icon: 'plus' },
  { id: 'waiting', label: 'Waiting for Verification', icon: 'clock' },
  { id: 'reports', label: 'Reports', icon: 'chart' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];
const stack = css('display:flex;flex-direction:column;gap:18px');

export function InternDashboard({ onLogout, onChangePassword }) {
  const [data, setData] = useState(null);
  const [tab, setTabState] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dropdown, setDropdown] = useState(null);
  const [chartRange, setChartRange] = useState('7');
  const [search, setSearch] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('');
  const [sortOrder, setSortOrder] = useState('newest');
  const [editingApp, setEditingApp] = useState(null);
  const [clientSearch, setClientSearch] = useState('');
  const [clientStatus, setClientStatus] = useState('');
  const [clientSort, setClientSort] = useState('progress-desc');
  const [waitingSearch, setWaitingSearch] = useState('');
  const [waitingClient, setWaitingClient] = useState('');
  const [reportRange, setReportRange] = useState('30');
  const [loadError, setLoadError] = useState(null);

  async function load(announce) {
    try {
      setData(await api.get('/api/intern/overview'));
      setLoadError(null);
      if (announce) toast('Dashboard refreshed.');
    } catch (e) { setLoadError(e.message); }
  }
  useEffect(() => { load(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function setTab(next, extra = {}) {
    setTabState(next);
    setSidebarOpen(false);
    setDropdown(null);
    if ('filterClient' in extra) setFilterClient(extra.filterClient);
    if ('editingApp' in extra) setEditingApp(extra.editingApp);
    else if (next !== 'add') setEditingApp(null);
  }

  if (loadError && !data) {
    return (
      <div className="associate-shell">
        <div className="in-main"><Banner kind="error">{loadError}</Banner><Btn onClick={() => load(false)}>Try again</Btn></div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="associate-shell">
        <aside className="in-sidebar">
          <div className="in-brand">
            <img className="in-brand-logo" src={LOGO} alt="Logo" />
            <div className="in-brand-text"><strong>CSA</strong><span>Career Services</span></div>
          </div>
        </aside>
        <div className="in-main">
          <div className="in-skeleton" />
          <div className="in-kpi-grid">
            <div className="in-skeleton" /><div className="in-skeleton" />
            <div className="in-skeleton" /><div className="in-skeleton" />
          </div>
        </div>
      </div>
    );
  }

  const waitingCount = data.waiting.length;
  const verifiedCount = data.history.filter((r) => r.verified).length;
  const totalCount = data.history.length;
  const initials = (data.intern.name || 'IN').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const ctx = {
    data, load, setTab, chartRange, setChartRange,
    search, setSearch, filterClient, setFilterClient, filterStatus, setFilterStatus,
    filterPlatform, setFilterPlatform, sortOrder, setSortOrder,
    editingApp, setEditingApp,
    clientSearch, setClientSearch, clientStatus, setClientStatus, clientSort, setClientSort,
    waitingSearch, setWaitingSearch, waitingClient, setWaitingClient,
    reportRange, setReportRange, onLogout, onChangePassword,
  };

  return (
    <div className="associate-shell" onClick={() => { if (dropdown) setDropdown(null); }}>
      {sidebarOpen ? <div className="in-backdrop" onClick={() => setSidebarOpen(false)} /> : null}
      <aside className={`in-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="in-brand">
          <img className="in-brand-logo" src={LOGO} alt="Logo" />
          <div className="in-brand-text"><strong>CSA</strong><span>Career Services • Associate</span></div>
          <button type="button" className="in-sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>×</button>
        </div>
        <nav className="in-nav" aria-label="Associate navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id} type="button"
              className={`in-nav-item${tab === item.id ? ' active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.id === 'waiting' && waitingCount > 0 ? <span className="in-nav-badge">{String(waitingCount)}</span> : null}
            </button>
          ))}
        </nav>
        <div className="in-sidebar-promo">
          <h4>Grow Your Career with CSA</h4>
          <p>Track • Apply • Get Hired</p>
        </div>
      </aside>
      <main className="in-main" id="main" tabIndex="-1">
        <header className="in-header">
          <div className="in-header-left">
            <button type="button" className="in-menu-btn" aria-label="Toggle menu" onClick={(e) => { e.stopPropagation(); setSidebarOpen(!sidebarOpen); }}>
              <Icon name="menu" size={20} />
            </button>
            <div className="in-welcome">
              <h1>{`Welcome, ${data.intern.name || 'Associate'}!`}</h1>
              <p>Your CSA Work Tracker Dashboard</p>
            </div>
          </div>
          <div className="in-header-actions">
            <button type="button" className="in-btn-ghost tl-refresh-btn" title="Refresh data" onClick={() => load(true)}>
              <Icon name="refresh" size={15} /><span>Refresh</span>
            </button>
            <button type="button" className="in-icon-btn" aria-label="Notifications" onClick={(e) => { e.stopPropagation(); setDropdown(dropdown === 'notif' ? null : 'notif'); }}>
              <Icon name="bell" size={18} />
              {waitingCount > 0 ? <span className="in-notif-dot">{String(waitingCount)}</span> : null}
            </button>
            <button type="button" className="in-avatar-btn" aria-label="Profile menu" onClick={(e) => { e.stopPropagation(); setDropdown(dropdown === 'profile' ? null : 'profile'); }}>
              <div className="in-avatar">{initials}</div>
              <span className="tl-avatar-name">{data.intern.name || 'Associate'}</span>
            </button>
            {dropdown === 'notif' ? (
              <div className="in-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                <div style={css('padding:6px 10px;font-size:12px;font-weight:700;color:#64748b')}>{`Pending Verification (${data.waiting.length})`}</div>
                {data.waiting.slice(0, 4).length ? data.waiting.slice(0, 4).map((r) => (
                  <button key={r.id} type="button" className="in-dropdown-item" onClick={() => setTab('waiting')}>
                    <span className="in-timeline-dot" />
                    <span>{`${r.company || 'Application'} • ${r.clientName}`}</span>
                  </button>
                )) : <div style={css('padding:10px;font-size:12.5px;color:#64748b')}>All caught up! No pending items.</div>}
              </div>
            ) : null}
            {dropdown === 'profile' ? (
              <div className="in-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="in-dropdown-item" onClick={() => { setDropdown(null); load(true); }}>Refresh data</button>
                <button type="button" className="in-dropdown-item" onClick={() => setTab('settings')}>Settings</button>
                {onChangePassword ? <button type="button" className="in-dropdown-item" onClick={() => onChangePassword()}>Change password</button> : null}
                {onLogout ? <button type="button" className="in-dropdown-item" style={css('color:#dc2626')} onClick={() => onLogout()}>Log out</button> : null}
              </div>
            ) : null}
          </div>
        </header>
        {tab === 'users' ? <ClientsView {...ctx} />
          : tab === 'work' ? <WorkView {...ctx} />
          : tab === 'add' ? <AddEditView {...ctx} />
          : tab === 'waiting' ? <WaitingView {...ctx} />
          : tab === 'reports' ? <ReportsView {...ctx} />
          : tab === 'settings' ? <SettingsView {...ctx} />
          : (
            <div style={stack}>
              <Hero />
              <Kpis ctx={ctx} totalCount={totalCount} verifiedCount={verifiedCount} waitingCount={waitingCount} />
              <div className="in-grid-2"><TrendCard {...ctx} /><ClientInfoCard {...ctx} /></div>
              <div className="in-grid-2"><RecentActivityCard {...ctx} /><WaitingPreviewCard {...ctx} /></div>
            </div>
          )}
        <footer className="in-footer">
          <span>CSA Work Tracker • Associate Dashboard</span>
          <span>Build Your Career. Together.</span>
        </footer>
      </main>
    </div>
  );
}

function Hero() {
  return (
    <section className="in-hero" style={css('padding:18px 26px')}>
      <div className="in-hero-left">
        <div className="in-hero-badge"><Icon name="target" size={28} /></div>
        <div>
          <h2 style={css('color:#0f1f4d;margin:0 0 4px;font-size:20px;font-weight:700')}>Track Your Progress</h2>
          <p style={css('color:#475569;margin:0;font-size:13.5px')}>Manage your applications, users and internship journey in one place.</p>
        </div>
      </div>
      <div className="in-hero-visual" style={css('display:flex;align-items:center;gap:14px')}>
        <RawSvg width={160} height={86} viewBox="0 0 180 96" html='<defs><linearGradient id="lapScreen" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b1f4d"/><stop offset="100%" stop-color="#1d4ed8"/></linearGradient><linearGradient id="lapBase" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#94a3b8"/><stop offset="50%" stop-color="#e2e8f0"/><stop offset="100%" stop-color="#64748b"/></linearGradient></defs><ellipse cx="90" cy="84" rx="74" ry="9" fill="rgba(59,130,246,0.35)"/><rect x="34" y="10" width="112" height="64" rx="6" fill="#0f172a" stroke="#60a5fa" stroke-width="1.5"/><rect x="38" y="14" width="104" height="56" rx="4" fill="url(#lapScreen)"/><text x="90" y="48" text-anchor="middle" fill="#ffffff" font-size="18" font-weight="800" font-family="Inter,sans-serif" letter-spacing="1.5">CSA</text><polygon points="22,74 158,74 170,83 10,83" fill="url(#lapBase)"/>' />
      </div>
    </section>
  );
}

function Kpi({ val, label, icon, color, onClick }) {
  return (
    <div
      className="in-kpi" {...(onClick ? { role: 'button', tabIndex: '0', onClick } : {})}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className="in-kpi-left">
        <div className={`in-kpi-icon ${color}`}><Icon name={icon} size={22} /></div>
        <div>
          <div className="in-kpi-val">{String(val)}</div>
          <div className="in-kpi-label">{label}</div>
        </div>
      </div>
      <span className="in-kpi-arrow"><Icon name="arrow" size={18} /></span>
    </div>
  );
}

function Kpis({ ctx, totalCount, verifiedCount, waitingCount }) {
  const { data, setTab } = ctx;
  return (
    <section className="in-kpi-grid">
      <Kpi val={data.clients.length} label="My Users" icon="users" color="blue" onClick={() => setTab('users')} />
      <Kpi val={totalCount} label="My Applications" icon="briefcase" color="indigo" onClick={() => setTab('work')} />
      <Kpi val={verifiedCount} label="Verified" icon="check" color="emerald" onClick={() => setTab('work')} />
      <Kpi val={waitingCount} label="Pending Verification" icon="clock" color="amber" onClick={() => setTab('waiting')} />
    </section>
  );
}

function TrendCard({ data, chartRange, setChartRange }) {
  const days = Number(chartRange);
  const today = new Date(`${data.today}T00:00:00Z`);
  const buckets = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const count = data.history.filter((r) => r.date === iso).length;
    buckets.push({ iso, label, count });
  }
  const max = Math.max(4, ...buckets.map((b) => b.count));
  const W = 440, H = 140, padL = 28, padR = 18, padT = 24, padB = 22;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const pts = buckets.map((b, i) => ({
    x: padL + (i * plotW) / Math.max(1, buckets.length - 1),
    y: padT + plotH - (b.count / max) * plotH,
    ...b,
  }));
  let linePath = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i], p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    linePath += ` C${cx},${p0.y.toFixed(1)} ${cx},${p1.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${padT + plotH} L${pts[0].x.toFixed(1)},${padT + plotH} Z`;
  const last = pts[pts.length - 1];
  const html = `
    <defs><linearGradient id="inTrendGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.32"/><stop offset="100%" stop-color="#3b82f6" stop-opacity="0.02"/>
    </linearGradient></defs>
    ${[0, 0.5, 1].map((t) => {
      const y = (padT + plotH - t * plotH).toFixed(1);
      const val = Math.round(t * max);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3 3"/><text x="${padL - 8}" y="${Number(y) + 3}" text-anchor="end" font-size="10" fill="#94a3b8">${val}</text>`;
    }).join('')}
    <path d="${areaPath}" fill="url(#inTrendGrad)"/>
    <path d="${linePath}" fill="none" stroke="#2563eb" stroke-width="2.8" stroke-linecap="round"/>
    ${pts.map((p, idx) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.8" fill="#2563eb" stroke="#fff" stroke-width="2"><title>${p.iso}: ${p.count} applications</title></circle>
      ${(days <= 7 || idx % 5 === 0) ? `<text x="${p.x.toFixed(1)}" y="${H - 2}" text-anchor="middle" font-size="10" fill="#64748b">${p.label}</text>` : ''}
    `).join('')}
    <rect x="${(last.x - 14).toFixed(1)}" y="${Math.max(2, last.y - 24).toFixed(1)}" width="28" height="18" rx="6" fill="#0f2962"/>
    <text x="${last.x.toFixed(1)}" y="${Math.max(14, last.y - 11).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">${data.history.length}</text>`;
  return (
    <section className="in-card">
      <div className="in-card-head" style={css('margin-bottom:6px')}>
        <h3><Icon name="chart" size={18} /><span>Overview</span></h3>
        <Select
          options={[['7', 'This Week'], ['30', 'Last 30 Days']]} value={chartRange}
          aria-label="Chart range"
          style={css('width:auto;padding:5px 10px;border-radius:10px;font-size:12.5px;font-weight:600;background:#f8fafc;border:1px solid #cbd5e1')}
          onChange={(e) => setChartRange(e.target.value)}
        />
      </div>
      <div style={css('font-size:12.5px;font-weight:600;color:#475569;margin-bottom:8px')}>Applications Trend</div>
      <RawSvg viewBox={`0 0 ${W} ${H + 6}`} style="width:100%;height:auto;display:block" html={html} />
    </section>
  );
}

function openClientModal(ctx, c) {
  const { data, setTab } = ctx;
  const apps = (data.applications || data.history).filter((r) => r.clientId === c.id);
  openModal(`User: ${c.name}`, (close) => (
    <div>
      <p className="small-note">{`Done: ${c.done} • In Progress: ${c.inProgress} • Need Details: ${c.needDetails}`}</p>
      {apps.length ? (
        <Table headers={['Date', 'Company', 'Platform', 'Status', 'Verified']} caption="User applications">
          {apps.slice(0, 10).map((r) => (
            <tr key={r.id}>
              <td>{fmtDate(r.date)}</td><td>{r.company}</td><td>{r.platform}</td>
              <td><Pill status={r.status} /></td><td><YesNo v={r.verified} /></td>
            </tr>
          ))}
        </Table>
      ) : <p className="small-note">No applications recorded for this user yet.</p>}
      <div className="modal-actions">
        <Btn kind="primary" onClick={() => { close(); setTab('work', { filterClient: c.id }); }}>Filter My Work</Btn>
        <Btn onClick={close}>Close</Btn>
      </div>
    </div>
  ));
}

function ClientInfoCard(ctx) {
  const { data, setTab } = ctx;
  const list = data.clients.slice(0, 3);
  const statusBadge = (c) => {
    if (c.needDetails > 0) return { label: '• Need Details', bg: '#ede9fe', fg: '#6d28d9' };
    if (c.inProgress > 0) return { label: '• In Progress', bg: '#dbeafe', fg: '#1d4ed8' };
    return { label: '• Active', bg: '#d1fae5', fg: '#047857' };
  };
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="users" size={18} /><span>User Information</span></h3>
        <button type="button" className="in-btn-ghost" onClick={() => setTab('users')}>View All <Icon name="arrow" size={14} /></button>
      </div>
      {list.length ? (
        <div className="in-user-list">
          {list.map((c) => {
            const st = statusBadge(c);
            return (
              <div key={c.id} className="in-user-row" onClick={() => openClientModal(ctx, c)}>
                <div style={css('display:flex;align-items:center;gap:12px')}>
                  <div className="in-user-avatar">{c.name.slice(0, 2).toUpperCase()}</div>
                  <div>
                    <div style={css('font-weight:600;font-size:14px;color:#0f172a')}>{c.name}</div>
                    <div style={css('font-size:12px;color:#64748b')}>{`${c.done} Done • ${c.inProgress} In Progress`}</div>
                  </div>
                </div>
                <div style={css('display:flex;align-items:center;gap:10px')}>
                  <span style={css(`padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:600;background:${st.bg};color:${st.fg}`)}>{st.label}</span>
                  <span style={css('color:#94a3b8;font-weight:700')}>›</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : <div className="empty"><p>No users assigned yet.</p></div>}
    </section>
  );
}

function RecentActivityCard({ data, setTab }) {
  const recent = data.history.slice(0, 5);
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="clock" size={18} /><span>Recent Activity</span></h3>
        <button type="button" className="in-btn-ghost" onClick={() => setTab('work')}>View All <Icon name="arrow" size={14} /></button>
      </div>
      {recent.length ? (
        <div className="in-timeline">
          {recent.map((r) => (
            <div key={r.id} className="in-timeline-item">
              <div style={css('display:flex;align-items:center;gap:10px')}>
                <span className={`in-timeline-dot ${r.verified ? 'done' : r.status === 'NEED DETAILS' ? 'need' : ''}`} />
                <div>
                  <div style={css('font-size:13px;font-weight:600;color:#0f172a')}>{`${r.company || 'Application'} • ${r.clientName}`}</div>
                  <div style={css('font-size:11.5px;color:#64748b')}>{`${fmtDate(r.date)} • ${r.platform || 'Platform not set'}`}</div>
                </div>
              </div>
              <Pill status={r.status} />
            </div>
          ))}
        </div>
      ) : <div className="empty"><p>No recent activity yet.</p></div>}
    </section>
  );
}

function WaitingPreviewCard(ctx) {
  const { data, setTab } = ctx;
  const list = data.clients.slice(0, 3);
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="clock" size={18} /><span>Verification &amp; Progress</span></h3>
        <button type="button" className="in-btn-ghost" onClick={() => setTab('waiting')}>View Details <Icon name="arrow" size={14} /></button>
      </div>
      {list.length ? (
        <Table headers={['User', 'Status', 'Progress', 'Action']} caption="User progress">
          {list.map((c) => {
            const total = c.done + c.inProgress + c.needDetails;
            const pct = total ? Math.round((c.done / total) * 100) : 0;
            return (
              <tr key={c.id}>
                <td style={css('font-weight:600')}>{c.name}</td>
                <td><Pill status={c.needDetails > 0 ? 'NEED DETAILS' : c.inProgress > 0 ? 'ON IT' : "IT'S DONE"} /></td>
                <td>
                  <div className="in-progress-wrap">
                    <div className="in-progress-bar"><div className="in-progress-fill" style={css(`width:${pct}%`)} /></div>
                    <span style={css('font-size:12px;font-weight:700;color:#1d4ed8')}>{`${pct}%`}</span>
                  </div>
                </td>
                <td>
                  <button type="button" className="in-btn-primary" style={css('padding:5px 12px;font-size:12px;border-radius:8px;background:#0f2962')} onClick={() => openClientModal(ctx, c)}>View</button>
                </td>
              </tr>
            );
          })}
        </Table>
      ) : <div className="empty"><p>Nothing waiting for verification.</p></div>}
    </section>
  );
}

function ClientsView(ctx) {
  const { data, load, clientSearch, setClientSearch, clientStatus, setClientStatus, clientSort, setClientSort } = ctx;
  const totalClients = data.clients.length;
  const totalApps = data.clients.reduce((s, c) => s + c.done + c.inProgress + c.needDetails, 0);
  const totalDone = data.clients.reduce((s, c) => s + c.done, 0);
  const totalNeed = data.clients.reduce((s, c) => s + c.needDetails, 0);
  const accents = [
    { bg: 'linear-gradient(135deg,#2dd4bf,#0d9488)', fg: '#fff' },
    { bg: 'linear-gradient(135deg,#818cf8,#4f46e5)', fg: '#fff' },
    { bg: 'linear-gradient(135deg,#60a5fa,#2563eb)', fg: '#fff' },
  ];
  let filtered = data.clients.map((c) => {
    const total = c.done + c.inProgress + c.needDetails;
    return { ...c, pct: total ? Math.round((c.done / total) * 100) : 0 };
  }).filter((c) => {
    if (clientSearch && !c.name.toLowerCase().includes(clientSearch.toLowerCase())) return false;
    if (clientStatus === 'need' && c.needDetails === 0) return false;
    if (clientStatus === 'progress' && c.inProgress === 0) return false;
    if (clientStatus === 'done' && c.done === 0) return false;
    return true;
  });
  if (clientSort === 'progress-desc') filtered.sort((a, b) => b.pct - a.pct);
  else if (clientSort === 'progress-asc') filtered.sort((a, b) => a.pct - b.pct);
  else filtered.sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div style={stack}>
      <section className="in-hero" style={css('padding:18px 26px')}>
        <div className="in-hero-left">
          <div className="in-hero-badge"><Icon name="target" size={28} /></div>
          <div>
            <h2 style={css('color:#0f1f4d;margin:0 0 4px;font-size:20px;font-weight:700')}>My Assigned Users</h2>
            <p style={css('color:#475569;margin:0;font-size:13.5px')}>Track your assigned users and monitor application progress.</p>
          </div>
        </div>
        <div className="in-hero-visual">
          <button type="button" className="in-btn-ghost" style={css('background:rgba(255,255,255,0.92);color:#0f172a;border:0;padding:8px 14px;border-radius:10px')} onClick={() => load(true)}>↻ Refresh</button>
        </div>
      </section>
      <section className="in-kpi-grid">
        <Kpi val={totalClients} label="Total Assigned Users" icon="users" color="blue" />
        <Kpi val={totalApps} label="Total Applications" icon="briefcase" color="indigo" />
        <Kpi val={totalDone} label="Completed" icon="check" color="emerald" />
        <Kpi val={totalNeed} label="Need Details" icon="clock" color="amber" />
      </section>
      <section className="in-card">
        <div className="in-card-head">
          <h3><Icon name="chart" size={18} /><span>User Progress Overview</span></h3>
          <span style={css('padding:4px 12px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-size:12px;font-weight:700;border:1px solid #bfdbfe')}>
            {`${totalClients} User${totalClients === 1 ? '' : 's'}`}
          </span>
        </div>
        {totalClients ? (
          <div className="in-users-grid">
            {data.clients.map((c, idx) => {
              const total = c.done + c.inProgress + c.needDetails;
              const pct = total ? Math.round((c.done / total) * 100) : 0;
              const acc = accents[idx % accents.length];
              return (
                <div key={c.id} className="in-user-card" onClick={() => openClientModal(ctx, c)}>
                  <div className="in-user-card-top">
                    <div style={css('display:flex;align-items:center;gap:10px')}>
                      <div className="in-user-avatar" style={css(`background:${acc.bg};color:${acc.fg};border-radius:50%`)}>{c.name.slice(0, 2).toUpperCase()}</div>
                      <div>
                        <div style={css('font-weight:700;font-size:14px;color:#0f172a')}>{c.name}</div>
                        <div style={css('font-size:12px;color:#64748b')}>{`${c.done} / ${total} Applications`}</div>
                      </div>
                    </div>
                    <span style={css('font-size:16px;font-weight:800;color:#0b1b3d')}>{`${pct}%`}</span>
                  </div>
                  <div className="in-progress-bar" style={css('height:8px')}>
                    <div className="in-progress-fill" style={css(`width:${pct}%`)} />
                  </div>
                  <div className="in-user-card-meta">
                    <span className="in-dot-stat"><i style={css('background:#10b981')} />{`Done: ${c.done}`}</span>
                    <span className="in-dot-stat"><i style={css('background:#3b82f6')} />{`In Progress: ${c.inProgress}`}</span>
                    <span className="in-dot-stat"><i style={css('background:#f59e0b')} />{`Need Details: ${c.needDetails}`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty"><h3>No users assigned yet</h3><p>Your Manager assigns users to you. Once assigned, they will appear here.</p></div>
        )}
      </section>
      <section className="in-card">
        <div className="in-card-head" style={css('flex-wrap:wrap')}>
          <h3><Icon name="users" size={18} /><span>All Assigned Users</span></h3>
          <div className="in-toolbar" style={css('margin-bottom:0')}>
            <input type="search" placeholder="Search users…" value={clientSearch} style={css('min-width:170px')} onChange={(e) => setClientSearch(e.target.value)} />
            <Select options={[['', 'All Status'], ['progress', 'In Progress'], ['need', 'Need Details'], ['done', 'Completed']]} value={clientStatus} aria-label="Filter by status" onChange={(e) => setClientStatus(e.target.value)} />
            <Select options={[['progress-desc', 'Sort by: Progress (High)'], ['progress-asc', 'Sort by: Progress (Low)'], ['name', 'Sort by: Name']]} value={clientSort} aria-label="Sort users" onChange={(e) => setClientSort(e.target.value)} />
            <button type="button" className="in-btn-ghost" onClick={() => { setClientSearch(''); setClientStatus(''); setClientSort('progress-desc'); }}>Clear Filters</button>
          </div>
        </div>
        {filtered.length ? (
          <Table headers={['User', 'Done', 'In Progress', 'Need Details', 'Progress', 'Actions']} caption="All assigned users">
            {filtered.map((c, idx) => {
              const acc = accents[idx % accents.length];
              return (
                <tr key={c.id}>
                  <td>
                    <div style={css('display:flex;align-items:center;gap:10px')}>
                      <div className="in-user-avatar" style={css(`width:30px;height:30px;font-size:11px;border-radius:50%;background:${acc.bg};color:${acc.fg}`)}>{c.name.slice(0, 2).toUpperCase()}</div>
                      <span style={css('font-weight:600')}>{c.name}</span>
                    </div>
                  </td>
                  <td className="num">{String(c.done)}</td>
                  <td className="num">{String(c.inProgress)}</td>
                  <td className="num">{String(c.needDetails)}</td>
                  <td>
                    <div className="in-progress-wrap">
                      <span style={css('font-size:12px;font-weight:700;color:#0b1b3d;min-width:34px')}>{`${c.pct}%`}</span>
                      <div className="in-progress-bar"><div className="in-progress-fill" style={css(`width:${c.pct}%`)} /></div>
                    </div>
                  </td>
                  <td>
                    <button type="button" className="in-btn-primary" style={css('padding:6px 14px;font-size:12px;border-radius:999px;background:linear-gradient(135deg,#1e3a8a,#1d4ed8)')} onClick={() => openClientModal(ctx, c)}>View Details →</button>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <div className="empty"><p>No users match your current filters.</p></div>}
      </section>
    </div>
  );
}

function WorkTable(ctx, list, emptyText) {
  if (!list.length) return <div className="empty"><p>{emptyText}</p></div>;
  return (
    <Table headers={['#', 'Date', 'User', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', '']} caption="Work">
      {list.map((r) => (
        <tr key={r.id}>
          <td className="num">{r.serial != null ? `#${r.serial}` : ''}</td>
          <td>{fmtDate(r.date)}</td><td>{r.clientName}</td><td>{r.company}</td><td>{r.platform}</td>
          <td><JobLink url={r.jobLink} /></td><td><Pill status={r.status} /></td><td><YesNo v={r.verified} /></td>
          <td>
            {r.locked ? <span className="small-note">Locked</span> : (
              <div className="actions">
                <Btn small onClick={() => openEditModal(ctx, r)}>Edit</Btn>
                {r.verified ? null : r.waiting
                  ? <Btn small onClick={() => toggleSubmit(ctx, r, false)}>Withdraw</Btn>
                  : <Btn small kind="primary" onClick={() => toggleSubmit(ctx, r, true)}>Submit for verification</Btn>}
              </div>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

async function toggleSubmit(ctx, r, submit) {
  try {
    await api.post(`/api/intern/applications/${encodeURIComponent(r.id)}/${submit ? 'submit' : 'withdraw'}`);
    toast(submit ? 'Submitted for verification.' : 'Withdrawn from verification.');
    await ctx.load(false);
  } catch (e) { toast(e.message, 'error'); }
}

function openEditModal(ctx, r) {
  openModal('Edit application', (close) => (
    <AppForm
      ctx={ctx} initial={r} submitLabel="Save Application" onCancel={close}
      onSaved={async () => { close(); toast('Changes saved.'); await ctx.load(false); }}
      onDeleted={async () => { close(); toast('Application deleted.'); await ctx.load(false); }}
    />
  ));
}

function WorkView(ctx) {
  const {
    data, load, setTab, search, setSearch, filterClient, setFilterClient,
    filterStatus, setFilterStatus, filterPlatform, setFilterPlatform, sortOrder, setSortOrder,
  } = ctx;
  const totalApps = data.history.length;
  const verifiedCount = data.history.filter((r) => r.verified).length;
  const pendingCount = data.waiting.length;
  const needDetailsCount = data.history.filter((r) => r.status === 'NEED DETAILS').length;
  let list = data.history.filter((r) => {
    if (filterClient && r.clientId !== filterClient) return false;
    if (filterStatus && r.status !== filterStatus) return false;
    if (filterPlatform && r.platform.toLowerCase() !== filterPlatform.toLowerCase()) return false;
    if (search && !`${r.company} ${r.clientName} ${r.platform}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });
  if (sortOrder === 'oldest') list = [...list].reverse();
  const extraPlatforms = [...new Set(data.history.map((r) => r.platform).filter((p) => p && !PLATFORMS.includes(p)))].sort();
  const allPlatforms = [...PLATFORMS, ...extraPlatforms];
  return (
    <div style={stack}>
      <section className="in-hero" style={css('padding:18px 26px')}>
        <div className="in-hero-left">
          <div className="in-hero-badge"><Icon name="briefcase" size={28} /></div>
          <div>
            <h2 style={css('color:#0f1f4d;margin:0 0 4px;font-size:20px;font-weight:700')}>My Work</h2>
            <p style={css('color:#475569;margin:0;font-size:13.5px')}>Track and manage your application activities.</p>
          </div>
        </div>
        <div className="in-hero-visual">
          <button type="button" className="in-btn-primary" style={css('background:rgba(255,255,255,0.94);color:#0f172a;border:0;padding:8px 16px;border-radius:10px')} onClick={() => setTab('add', { editingApp: null })}>
            <Icon name="plus" size={16} /><span>Add New Application</span>
          </button>
        </div>
      </section>
      <section className="in-kpi-grid">
        <Kpi val={totalApps} label="Total Applications" icon="briefcase" color="blue" />
        <Kpi val={verifiedCount} label="Verified" icon="check" color="emerald" />
        <Kpi val={pendingCount} label="Pending Verification" icon="clock" color="indigo" />
        <Kpi val={needDetailsCount} label="Need Details" icon="clock" color="amber" />
      </section>
      <section className="in-card">
        <div className="in-toolbar" style={css('justify-content:space-between;flex-wrap:wrap')}>
          <div style={css('display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1')}>
            <input type="search" placeholder="Search by company or user…" value={search} style={css('min-width:190px;flex:1 1 200px')} onChange={(e) => setSearch(e.target.value)} />
            <Select options={[['', 'All Status'], ...data.statuses.map((s) => [s, s]), ["IT'S DONE", "IT'S DONE"]]} value={filterStatus} aria-label="Filter by status" onChange={(e) => setFilterStatus(e.target.value)} />
            <Select options={[['', 'All Users'], ...data.clients.map((c) => [c.id, c.name])]} value={filterClient} aria-label="Filter by user" onChange={(e) => setFilterClient(e.target.value)} />
            <Select options={[['', 'All Platforms'], ...allPlatforms.map((p) => [p, p])]} value={filterPlatform} aria-label="Filter by platform" onChange={(e) => setFilterPlatform(e.target.value)} />
            <Select options={[['newest', 'Sort: Newest First'], ['oldest', 'Sort: Oldest First']]} value={sortOrder} aria-label="Sort by date" onChange={(e) => setSortOrder(e.target.value)} />
          </div>
          <button type="button" className="in-btn-ghost" onClick={() => load(true)}>↻ Refresh</button>
        </div>
        {WorkTable(ctx, list, 'No matching applications found.')}
      </section>
    </div>
  );
}

function WaitingView(ctx) {
  const { data, load, waitingSearch, setWaitingSearch, waitingClient, setWaitingClient } = ctx;
  const pendingCount = data.waiting.length;
  const verifiedCount = data.history.filter((r) => r.verified).length;
  const needDetailsCount = data.history.filter((r) => r.status === 'NEED DETAILS').length;
  const totalApps = data.history.length;
  const filtered = data.waiting.filter((r) => {
    if (waitingClient && r.clientId !== waitingClient) return false;
    if (waitingSearch && !`${r.company} ${r.clientName} ${r.platform}`.toLowerCase().includes(waitingSearch.toLowerCase())) return false;
    return true;
  });
  return (
    <div style={stack}>
      <section className="in-hero" style={css('padding:18px 26px')}>
        <div className="in-hero-left">
          <div className="in-hero-badge"><Icon name="clock" size={28} /></div>
          <div>
            <h2 style={css('color:#0f1f4d;margin:0 0 4px;font-size:20px;font-weight:700')}>Waiting for Verification</h2>
            <p style={css('color:#475569;margin:0;font-size:13.5px')}>Applications submitted to the Manager that are not yet verified.</p>
          </div>
        </div>
        <div className="in-hero-visual">
          <RawSvg width={84} height={76} viewBox="0 0 84 76" html='<ellipse cx="42" cy="68" rx="30" ry="6" fill="rgba(59,130,246,0.35)"/><path d="M42 8 L68 18 V38 C68 54 56 64 42 69 C28 64 16 54 16 38 V18 Z" fill="#1d4ed8" stroke="#93c5fd" stroke-width="2"/><path d="M31 38 L39 46 L54 30" fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>' />
        </div>
      </section>
      <section className="in-kpi-grid">
        <Kpi val={pendingCount} label="Pending Verification" icon="clock" color="blue" />
        <Kpi val={verifiedCount} label="Verified" icon="check" color="emerald" />
        <Kpi val={needDetailsCount} label="Need Details" icon="clock" color="amber" />
        <Kpi val={totalApps} label="Total Applications" icon="briefcase" color="indigo" />
      </section>
      <section className="in-card">
        <div className="in-card-head" style={css('flex-wrap:wrap;margin-bottom:14px')}>
          <div>
            <h3 style={css('margin-bottom:2px')}><Icon name="clock" size={18} /><span>Pending Verification</span></h3>
            <p className="small-note" style={css('margin:0')}>Applications waiting for Manager verification.</p>
          </div>
          <div className="in-toolbar" style={css('margin-bottom:0')}>
            <input type="search" placeholder="Search by company or user…" value={waitingSearch} onChange={(e) => setWaitingSearch(e.target.value)} />
            <Select options={[['', 'All Users'], ...data.clients.map((c) => [c.id, c.name])]} value={waitingClient} aria-label="Filter by user" onChange={(e) => setWaitingClient(e.target.value)} />
            <button type="button" className="in-btn-ghost" onClick={() => load(true)}>↻ Refresh</button>
          </div>
        </div>
        {WorkTable(ctx, filtered, 'Nothing is waiting for verification.')}
      </section>
    </div>
  );
}

function AddEditView(ctx) {
  const { data, load, setTab, editingApp, setEditingApp } = ctx;
  const editing = !!editingApp;
  const locked = editing && editingApp.locked === true;
  const initial = () => ({
    clientId: editingApp?.clientId || data.clients[0]?.id || '',
    date: editingApp?.date || data.today,
    company: editingApp?.company || '',
    jobLink: editingApp?.jobLink || '',
    platform: editingApp?.platform || PLATFORMS[0],
    status: editingApp?.status && data.statuses.includes(editingApp.status) ? editingApp.status : data.statuses[0],
    submitForVerification: editingApp?.waiting === true,
    atsScore: editingApp?.atsScore ?? '',
  });
  const [form, setForm] = useState(initial);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [resumeFile, setResumeFile] = useState(null);
  useEffect(() => { setForm(initial()); setErr(''); setResumeFile(null); }, [editingApp]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data.clients.length) {
    return (
      <section className="in-card">
        <div className="empty">
          <h3>No users assigned yet</h3>
          <p>You need at least one assigned user from your Manager before adding an application.</p>
        </div>
      </section>
    );
  }
  const platformOptions = editingApp?.platform && !PLATFORMS.includes(editingApp.platform) ? [...PLATFORMS, editingApp.platform] : PLATFORMS;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    if (locked) return;
    setErr('');
    if (form.jobLink && !/^https?:\/\/.+/i.test(form.jobLink.trim())) {
      setErr('Job Link must start with http:// or https://');
      return;
    }
    const mandatoryErr = validateResumeAndAts(resumeFile, form.atsScore, { resumeRequired: !editingApp?.resumeFileName });
    if (mandatoryErr) { setErr(mandatoryErr); return; }
    setSaving(true);
    try {
      const payload = {
        clientId: form.clientId,
        date: form.date, company: form.company, jobLink: form.jobLink,
        platform: form.platform, status: form.status, submitForVerification: form.submitForVerification,
        atsScore: Number(form.atsScore),
        ...(resumeFile ? { resumePdf: await readResumePdf(resumeFile) } : {}),
      };
      if (editing) await api.patch(`/api/intern/applications/${encodeURIComponent(editingApp.id)}`, payload);
      else await api.post('/api/intern/applications', payload);
      toast(editing ? 'Application updated.' : 'Application added.');
      setEditingApp(null);
      await load(false);
      setTab('work');
    } catch (x) { setErr(x.message); } finally { setSaving(false); }
  }

  return (
    <div style={stack}>
      <section className="in-hero" style={css('padding:18px 26px')}>
        <div className="in-hero-left">
          <div className="in-hero-badge"><Icon name="plus" size={28} /></div>
          <div>
            <h2 style={css('color:#0f1f4d;margin:0 0 4px;font-size:20px;font-weight:700')}>{editing ? 'Edit Application' : 'Add New Application'}</h2>
            <p style={css('color:#475569;margin:0;font-size:13.5px')}>{editing ? 'Update the details for your assigned user application.' : 'Submit a new application for your assigned users.'}</p>
          </div>
        </div>
        <div className="in-hero-visual">
          <RawSvg width={96} height={76} viewBox="0 0 96 76" html='<ellipse cx="48" cy="68" rx="38" ry="6" fill="rgba(59,130,246,0.35)"/><rect x="34" y="10" width="28" height="12" rx="4" fill="none" stroke="#93c5fd" stroke-width="3.5"/><rect x="14" y="20" width="68" height="44" rx="10" fill="#1d4ed8" stroke="#60a5fa" stroke-width="1.5"/><path d="M14 34 Q48 44 82 34" fill="none" stroke="#93c5fd" stroke-width="2"/><rect x="42" y="34" width="12" height="10" rx="3" fill="#e0f2fe"/>' />
        </div>
      </section>
      <section className="in-card">
        <div className="in-card-head" style={css('margin-bottom:4px')}>
          <h3><Icon name="briefcase" size={18} /><span>Application Details</span></h3>
          <div style={css('display:flex;align-items:center;gap:8px')}>
            <span style={css('font-size:12px;font-weight:600;color:#475569')}>User:</span>
            <Select options={data.clients.map((c) => [c.id, c.name])} value={form.clientId} disabled={locked} onChange={set('clientId')} />
          </div>
        </div>
        <p className="small-note" style={css('margin-bottom:18px')}>{editing ? 'Review or update the application details below.' : 'Fill in the details to add a new application.'}</p>
        <form noValidate onSubmit={onSubmit}>
          {locked ? <Banner kind="ok">This application is verified and completed, so it is locked.</Banner> : null}
          {editing && editingApp.verified && !locked ? <Banner kind="ok">Verified by your Manager. Editing it will send it back for a fresh check.</Banner> : null}
          <p className="form-error" role="alert" hidden={!err}>{err}</p>
          <div className="in-form-row-3">
            <Field label="Application Date *"><input type="date" value={form.date} max={data.today} required disabled={locked} onChange={set('date')} /></Field>
            <Field label="Company Name"><input type="text" value={form.company} placeholder="Enter company name…" maxLength="200" autoComplete="off" disabled={locked} onChange={set('company')} /></Field>
            <Field label="Job Link"><input type="url" value={form.jobLink} placeholder="https://…" disabled={locked} onChange={set('jobLink')} /></Field>
          </div>
          <div className="in-form-row-2">
            <Field label="Platform"><Select options={platformOptions} value={form.platform} disabled={locked} onChange={set('platform')} /></Field>
            <Field label="Status *"><Select options={data.statuses} value={form.status} disabled={locked} onChange={set('status')} /></Field>
          </div>
          <div className="in-form-row-2">
            <Field label="Upload Resume (PDF) *" hint={editingApp?.resumeFileName ? `Current: ${editingApp.resumeFileName} — choose a file only to replace it.` : 'Resume PDF for this company is mandatory.'}>
              <input type="file" accept="application/pdf,.pdf" disabled={locked} onChange={(e) => setResumeFile(e.target.files?.[0] || null)} />
            </Field>
            <Field label="ATS Score *"><input type="number" min="1" max="100" step="any" placeholder="Enter ATS score (e.g. 96)" value={form.atsScore} disabled={locked} onChange={set('atsScore')} /></Field>
          </div>
          <div className="field">
            <label><input type="checkbox" checked={form.submitForVerification} disabled={locked} onChange={set('submitForVerification')} /> Submit for Manager verification</label>
          </div>
          <div className="modal-actions" style={css('justify-content:flex-end;margin-top:22px;gap:10px')}>
            <button type="button" className="in-btn-ghost" disabled={locked} onClick={() => { setForm(initial()); setErr(''); setResumeFile(null); }}>↻ Reset</button>
            <button className="in-btn-primary" type="submit" disabled={locked || saving}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Save Application'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function ReportsView(ctx) {
  const { data, reportRange, setReportRange } = ctx;
  const today = new Date(`${data.today}T00:00:00Z`);
  const cutoff = reportRange === 'all' ? null : new Date(today.getTime() - (Number(reportRange) - 1) * 86400000).toISOString().slice(0, 10);
  const filtered = data.history.filter((r) => !cutoff || r.date >= cutoff);
  const totalApps = filtered.length;
  const verifiedCount = filtered.filter((r) => r.verified).length;
  const pendingCount = filtered.filter((r) => !r.verified).length;
  const needDetailsCount = filtered.filter((r) => r.status === 'NEED DETAILS').length;

  const exportCsv = () => {
    const esc = (v) => {
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ['Date', 'User', 'Company', 'Platform', 'Job Link', 'Status', 'Verified'];
    const rows = filtered.map((r) => [r.date, r.clientName, r.company, r.platform, r.jobLink, r.status, r.verified ? 'Yes' : 'No']);
    const csv = '\uFEFF' + [header, ...rows].map((row) => row.map(esc).join(',')).join('\r\n') + '\r\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `associate-report-${reportRange}d.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Report exported as CSV.');
  };

  const byPlatform = {};
  for (const r of filtered) { const p = r.platform || 'Other'; byPlatform[p] = (byPlatform[p] || 0) + 1; }
  const platEntries = Object.entries(byPlatform).sort((a, b) => b[1] - a[1]);
  const colors = ['#2563eb', '#7c3aed', '#f59e0b', '#10b981', '#06b6d4'];
  const R = 64, C = 2 * Math.PI * R;
  let offset = 0;
  const donutHtml = `
    <circle cx="90" cy="90" r="${R}" fill="none" stroke="#e2e8f0" stroke-width="24"/>
    ${platEntries.map(([name, count], i) => {
      const frac = totalApps ? count / totalApps : 0;
      const dash = frac * C;
      const seg = `<circle cx="90" cy="90" r="${R}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="24" stroke-dasharray="${dash.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 90 90)"><title>${name}: ${count}</title></circle>`;
      offset += dash;
      return seg;
    }).join('')}
    <text x="90" y="86" text-anchor="middle" font-size="26" font-weight="800" fill="#0b1b3d">${totalApps}</text>
    <text x="90" y="106" text-anchor="middle" font-size="12" font-weight="600" fill="#64748b">Total</text>`;

  const byClient = {};
  for (const r of filtered) byClient[r.clientName] = (byClient[r.clientName] || 0) + 1;
  const clientEntries = Object.entries(byClient).sort((a, b) => b[1] - a[1]);

  return (
    <div style={stack}>
      <section className="in-hero" style={css('padding:18px 26px')}>
        <div className="in-hero-left">
          <div className="in-hero-badge"><Icon name="chart" size={28} /></div>
          <div>
            <h2 style={css('color:#0f1f4d;margin:0 0 4px;font-size:20px;font-weight:700')}>Application Analytics &amp; Reports</h2>
            <p style={css('color:#475569;margin:0;font-size:13.5px')}>Track your performance, platform distribution and user-wise progress.</p>
          </div>
        </div>
        <div className="in-hero-visual" style={css('display:flex;align-items:center;gap:10px')}>
          <Select
            options={[['7', 'Last 7 Days'], ['30', 'Last 30 Days'], ['90', 'Last 90 Days'], ['all', 'All Time']]}
            value={reportRange} aria-label="Report date range"
            style={css('width:auto;background:rgba(255,255,255,0.92);color:#0f172a;border:0;border-radius:10px;padding:7px 12px;font-weight:600;font-size:12.5px')}
            onChange={(e) => setReportRange(e.target.value)}
          />
          <button type="button" className="in-btn-primary in-nowrap" style={css('background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.35)')} onClick={exportCsv}>↓ Export CSV</button>
        </div>
      </section>
      <section className="in-kpi-grid">
        <Kpi val={totalApps} label="Total Applications" icon="briefcase" color="blue" />
        <Kpi val={verifiedCount} label="Verified Applications" icon="check" color="emerald" />
        <Kpi val={pendingCount} label="Pending Verification" icon="clock" color="indigo" />
        <Kpi val={needDetailsCount} label="Need Details" icon="clock" color="amber" />
      </section>
      <div className="in-grid-2">
        <section className="in-card">
          <div className="in-card-head"><h3><Icon name="chart" size={18} /><span>Platform Distribution</span></h3></div>
          {platEntries.length ? (
            <div className="in-donut-wrap">
              <RawSvg className="in-donut-svg" width={180} height={180} viewBox="0 0 180 180" html={donutHtml} />
              <div className="in-donut-legend">
                {platEntries.map(([name, count], i) => {
                  const pct = totalApps ? Math.round((count / totalApps) * 100) : 0;
                  return (
                    <div key={name} className="in-donut-row">
                      <div className="in-donut-label">
                        <span className={`in-donut-dot in-dot-${i % 5}`} />
                        <span>{name}</span>
                      </div>
                      <span style={css('color:#475569;font-weight:600')}>{`${pct}% (${count})`}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : <div className="empty"><p>No platform data in this range.</p></div>}
        </section>
        <TrendCard {...ctx} />
      </div>
      <div className="in-grid-2">
        <section className="in-card">
          <div className="in-card-head"><h3><Icon name="users" size={18} /><span>User-wise Breakdown</span></h3></div>
          {clientEntries.length ? (
            <Table headers={['User', 'Applications', 'Percentage']} caption="User breakdown">
              {clientEntries.map(([name, count]) => {
                const pct = totalApps ? Math.round((count / totalApps) * 100) : 0;
                return (
                  <tr key={name}>
                    <td style={css('font-weight:600')}>{name}</td>
                    <td className="num">{String(count)}</td>
                    <td>
                      <div className="in-progress-wrap">
                        <span style={css('font-size:12px;font-weight:700;color:#0b1b3d;min-width:34px')}>{`${pct}%`}</span>
                        <div className="in-progress-bar"><div className="in-progress-fill" style={css(`width:${pct}%`)} /></div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : <div className="empty"><p>No user data in this range.</p></div>}
        </section>
        <RecentActivityCard {...ctx} />
      </div>
    </div>
  );
}

function SettingsView({ data, onLogout, onChangePassword }) {
  return (
    <section className="in-card">
      <div className="in-card-head"><h3><Icon name="settings" size={18} /><span>Account Settings</span></h3></div>
      <p>{`Signed in as ${data.intern.name || 'Associate'} (Associate role).`}</p>
      <div style={css('display:flex;gap:10px;margin-top:12px;flex-wrap:wrap')}>
        {onChangePassword ? <Btn kind="primary" onClick={() => onChangePassword()}>Change password</Btn> : null}
        {onLogout ? <Btn onClick={() => onLogout()}>Log out</Btn> : null}
      </div>
    </section>
  );
}

function AppForm({ ctx, initial, onSaved, onDeleted, onCancel, submitLabel }) {
  const { data } = ctx;
  const editing = !!initial;
  const [form, setForm] = useState({
    clientId: initial?.clientId || data.clients[0]?.id || '',
    date: initial?.date || data.today,
    company: initial?.company || '',
    jobLink: initial?.jobLink || '',
    platform: initial?.platform || PLATFORMS[0],
    status: initial?.status && data.statuses.includes(initial.status) ? initial.status : data.statuses[0],
    submitForVerification: initial?.waiting === true,
    atsScore: initial?.atsScore ?? '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [resumeFile, setResumeFile] = useState(null);
  const platformOptions = initial?.platform && !PLATFORMS.includes(initial.platform) ? [...PLATFORMS, initial.platform] : PLATFORMS;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(''); setBusy(true);
        const mandatoryErr = validateResumeAndAts(resumeFile, form.atsScore, { resumeRequired: !initial?.resumeFileName });
        if (mandatoryErr) { setErr(mandatoryErr); setBusy(false); return; }
        try {
          const payload = {
            clientId: form.clientId,
            date: form.date, company: form.company, jobLink: form.jobLink,
            platform: form.platform, status: form.status, submitForVerification: form.submitForVerification,
            atsScore: Number(form.atsScore),
            ...(resumeFile ? { resumePdf: await readResumePdf(resumeFile) } : {}),
          };
          if (editing) await api.patch(`/api/intern/applications/${encodeURIComponent(initial.id)}`, payload);
          else await api.post('/api/intern/applications', payload);
          await onSaved();
        } catch (x) { setErr(x.message); }
        setBusy(false);
      }}
    >
      <p className="form-error" role="alert" hidden={!err}>{err}</p>
      <div className="form-grid">
        <Field label="User"><Select options={data.clients.map((c) => [c.id, c.name])} value={form.clientId} onChange={set('clientId')} /></Field>
        <Field label="Application Date"><input type="date" value={form.date} max={data.today} required onChange={set('date')} /></Field>
        <Field label="Company Name" hint="Leave blank if unknown."><input type="text" value={form.company} maxLength="200" autoComplete="off" onChange={set('company')} /></Field>
        <Field label="Job Link" hint="Leave blank if there is no link."><input type="url" value={form.jobLink} placeholder="https://…" onChange={set('jobLink')} /></Field>
        <Field label="Platform"><Select options={platformOptions} value={form.platform} onChange={set('platform')} /></Field>
        <Field label="Status"><Select options={data.statuses} value={form.status} onChange={set('status')} /></Field>
        <Field label="Upload Resume (PDF) *" hint={initial?.resumeFileName ? `Current: ${initial.resumeFileName}` : 'Resume PDF for this company is mandatory.'}>
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => setResumeFile(e.target.files?.[0] || null)} />
        </Field>
        <Field label="ATS Score *">
          <input type="number" min="1" max="100" step="any" placeholder="Enter ATS score (e.g. 96)" value={form.atsScore} onChange={set('atsScore')} />
        </Field>
      </div>
      <div className="field">
        <label><input type="checkbox" checked={form.submitForVerification} onChange={set('submitForVerification')} /> Submit for Manager verification</label>
      </div>
      <div className="modal-actions">
        {editing && onDeleted ? (
          <Btn
            kind="danger"
            onClick={async () => {
              if (!window.confirm(`Delete this application${initial.company ? ` for ${initial.company}` : ''}? This cannot be undone.`)) return;
              setErr(''); setBusy(true);
              try {
                await api.del(`/api/intern/applications/${encodeURIComponent(initial.id)}`);
                await onDeleted();
              } catch (x) { setErr(x.message); }
              setBusy(false);
            }}
          >
            Delete Application
          </Btn>
        ) : null}
        {onCancel ? <Btn onClick={onCancel}>Cancel</Btn> : null}
        <button className="in-btn-primary" type="submit" disabled={busy}>{submitLabel}</button>
      </div>
    </form>
  );
}
