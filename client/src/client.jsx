import React, { useCallback, useEffect, useState } from 'react';
import { LOGO } from './logo.js';
import { api } from './api.js';
import {
  css, fmtDate, fmtDateTime, Pill, YesNo, JobLink, Btn, Field, Select,
  toast, Banner, openModal, Pager, Table, qs, Icon, RawSvg, initialsOf,
} from './ui.jsx';

const EMPTY_FILTERS = { search: '', platform: '', status: '', verified: '', dateFrom: '', dateTo: '', sort: 'date_desc' };
const RANGES = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All time']];
const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'applications', label: 'All Applications', icon: 'list' },
  { id: 'need-details', label: 'Need Details', icon: 'alert' },
];

export function ClientDashboard({ onLogout, onChangePassword }) {
  const [tab, setTabState] = useState('overview');
  const [range, setRange] = useState('30');
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [overview, setOverview] = useState(null);
  const [listData, setListData] = useState(null);
  const [needData, setNeedData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dropdown, setDropdown] = useState(null);

  const fetchList = useCallback(async (f = filters, p = page, ps = pageSize) => {
    setListData(await api.get('/api/client/applications' + qs({ ...f, page: p, pageSize: ps })));
  }, [filters, page, pageSize]);

  const fetchNeedDetails = useCallback(async () => {
    const first = await api.get('/api/client/applications' + qs({ status: 'NEED DETAILS', page: 1, pageSize: 100 }));
    let items = first.items;
    for (let p = 2; p <= first.pages; p++) {
      const next = await api.get('/api/client/applications' + qs({ status: 'NEED DETAILS', page: p, pageSize: 100 }));
      items = items.concat(next.items);
    }
    setNeedData({ ...first, items });
  }, []);

  const refresh = useCallback(async (announce, rangeOverride, tabOverride) => {
    try {
      setOverview(await api.get('/api/client/overview' + qs({ range: rangeOverride ?? range })));
      const t = tabOverride ?? tab;
      if (t === 'applications') await fetchList();
      if (t === 'need-details') await fetchNeedDetails();
      setLoadError(null);
      if (announce) toast('Dashboard refreshed.');
    } catch (e) {
      setLoadError(e.message);
    }
  }, [range, tab, fetchList, fetchNeedDetails]);

  useEffect(() => { refresh(false); /* initial load */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportOverview() {
    try { await api.download('/api/client/export?type=overview'); toast('Overview export downloaded.'); } catch (e) { toast(e.message, 'error'); }
  }
  async function exportList() {
    try { await api.download('/api/client/export' + qs({ type: 'list', ...filters })); toast('Filtered list downloaded.'); } catch (e) { toast(e.message, 'error'); }
  }

  async function setTab(next, nextFilters) {
    setTabState(next);
    setSidebarOpen(false);
    setDropdown(null);
    let f = filters;
    if (nextFilters) {
      f = { ...EMPTY_FILTERS, ...nextFilters };
      setFilters(f);
      setPage(1);
    }
    if (next === 'applications') {
      try { await fetchList(f, nextFilters ? 1 : page, pageSize); } catch (e) { toast(e.message, 'error'); }
    } else if (next === 'need-details') {
      try { await fetchNeedDetails(); } catch (e) { toast(e.message, 'error'); }
    }
  }

  async function showDetail(id) {
    try {
      const { application: a } = await api.get(`/api/client/applications/${encodeURIComponent(id)}`);
      openModal('Application details', (
        <dl className="detail">
          <dt>Date</dt><dd>{fmtDate(a.date)}</dd>
          <dt>Company</dt><dd>{a.company || '—'}</dd>
          <dt>Platform</dt><dd>{a.platform || '—'}</dd>
          <dt>Job link</dt><dd><JobLink url={a.jobLink} /></dd>
          <dt>Status</dt><dd><Pill status={a.status} /></dd>
          <dt>Verified</dt><dd><YesNo v={a.verified} /></dd>
          <dt>ATS score</dt><dd>{a.atsScore === null ? 'Not recorded yet' : String(a.atsScore)}</dd>
        </dl>
      ));
    } catch (e) { toast(e.message, 'error'); }
  }

  const appRow = (a) => (
    <tr
      key={a.id} className="clickable" tabIndex="0"
      aria-label={`View application ${a.company || 'with no company name'}`}
      onClick={() => showDetail(a.id)}
      onKeyDown={(e) => { if (e.key === 'Enter') showDetail(a.id); }}
    >
      <td>{fmtDate(a.date)}</td>
      <td style={css('font-weight:600')}>{a.company}</td>
      <td>{a.platform}</td>
      <td onClick={(e) => e.stopPropagation()}><JobLink url={a.jobLink} /></td>
      <td><Pill status={a.status} /></td>
      <td><YesNo v={a.verified} /></td>
      <td className="num">{a.atsScore === null ? '' : String(a.atsScore)}</td>
    </tr>
  );

  const emptyBlock = (title, text, action) => (
    <div className="empty"><h3>{title}</h3><p>{text}</p>{action || null}</div>
  );

  if (loadError && !overview) {
    return (
      <div className="associate-shell user-shell">
        <div className="in-main">
          <Banner kind="error">{loadError}</Banner>
          <Btn onClick={() => refresh(false)}>Try again</Btn>
        </div>
      </div>
    );
  }
  if (!overview) {
    return (
      <div className="associate-shell user-shell">
        <aside className="in-sidebar">
          <div className="in-brand">
            <img className="in-brand-logo" src={LOGO} alt="Logo" />
            <div className="in-brand-text"><strong>CSA</strong><span>User Portal</span></div>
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

  const o = overview;
  const needCount = o.counts.needDetails || 0;
  const initials = initialsOf(o.client.name, 'CL');

  return (
    <div className="associate-shell user-shell" onClick={() => { if (dropdown) setDropdown(null); }}>
      {sidebarOpen ? <div className="in-backdrop" onClick={() => setSidebarOpen(false)} /> : null}
      <aside className={`in-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="in-brand">
          <img className="in-brand-logo" src={LOGO} alt="Logo" />
          <div className="in-brand-text"><strong>CSA</strong><span>User Portal</span></div>
          <button type="button" className="in-sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>×</button>
        </div>
        <nav className="in-nav" aria-label="User navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id} type="button"
              className={`in-nav-item${tab === item.id ? ' active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.id === 'need-details' && needCount > 0
                ? <span className="in-nav-badge tl-badge-warn">{String(needCount)}</span> : null}
            </button>
          ))}
        </nav>
        <div className="in-sidebar-promo">
          <h4>Application Tracker</h4>
          <p>Verified progress &amp; ATS insights updated in real time.</p>
        </div>
      </aside>
      <main className="in-main" id="main" tabIndex="-1">
        <header className="in-header">
          <div className="in-header-left">
            <button
              type="button" className="in-menu-btn" aria-label="Toggle navigation"
              onClick={(e) => { e.stopPropagation(); setSidebarOpen(!sidebarOpen); }}
            >
              <Icon name="menu" size={20} />
            </button>
            <div className="in-welcome">
              <h1>{o.client.name || 'Your Progress'}</h1>
              <p>{`Last updated: ${fmtDateTime(o.lastUpdated)}${o.dataLastUpdated ? ` · Data last changed: ${fmtDateTime(o.dataLastUpdated)}` : ''}`}</p>
            </div>
          </div>
          <div className="in-header-actions">
            <button type="button" className="in-btn-ghost tl-refresh-btn" title="Refresh data" onClick={() => refresh(true)}>
              <Icon name="refresh" size={15} /><span>Refresh</span>
            </button>
            <button
              type="button" className="in-icon-btn" aria-label="Alerts"
              onClick={(e) => { e.stopPropagation(); setDropdown(dropdown === 'notif' ? null : 'notif'); }}
            >
              <Icon name="bell" size={18} />
              {needCount > 0 ? <span className="in-notif-dot">{String(needCount)}</span> : null}
            </button>
            <button
              type="button" className="in-avatar-btn" aria-label="Account menu"
              onClick={(e) => { e.stopPropagation(); setDropdown(dropdown === 'profile' ? null : 'profile'); }}
            >
              <div className="in-avatar">{initials}</div>
              <span className="tl-avatar-name">{o.client.name || 'User'}</span>
            </button>
            {dropdown === 'notif' ? (
              <div className="in-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                <div className="tl-drop-head">Action Items</div>
                {needCount > 0 ? (
                  <button type="button" className="in-dropdown-item" onClick={() => setTab('need-details')}>
                    <span className="in-timeline-dot need" />
                    <span>{o.alert || `${needCount} application(s) need details.`}</span>
                  </button>
                ) : <div className="tl-drop-empty">All caught up! Nothing needs your input right now.</div>}
                {needCount > 0 ? (
                  <button type="button" className="in-dropdown-item tl-drop-foot" onClick={() => setTab('need-details')}>
                    Review applications <Icon name="arrow" size={14} />
                  </button>
                ) : null}
              </div>
            ) : null}
            {dropdown === 'profile' ? (
              <div className="in-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="in-dropdown-item" onClick={() => { setDropdown(null); refresh(true); }}>Refresh data</button>
                <button type="button" className="in-dropdown-item" onClick={() => { setDropdown(null); exportOverview(); }}>Export CSV summary</button>
                {onChangePassword ? <button type="button" className="in-dropdown-item" onClick={() => onChangePassword()}>Change password</button> : null}
                {onLogout ? <button type="button" className="in-dropdown-item tl-logout" onClick={() => onLogout()}>Log out</button> : null}
              </div>
            ) : null}
          </div>
        </header>
        {tab === 'applications' ? listView() : tab === 'need-details' ? needDetailsView() : overviewView()}
        <footer className="in-footer">
          <span>CSA Work Tracker • User Dashboard</span>
          <span>{`Timezone: ${o.timezone || 'UTC'}`}</span>
        </footer>
      </main>
    </div>
  );

  function kpiCard(val, label, sub, icon, color, onClick) {
    return (
      <div
        className="in-kpi" role="button" tabIndex="0" onClick={onClick}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
      >
        <div className="in-kpi-left">
          <div className={`in-kpi-icon ${color}`}><Icon name={icon} size={22} /></div>
          <div>
            <div className="in-kpi-val">{String(val)}</div>
            <div className="in-kpi-label">{label}</div>
            {sub ? <div className="tl-kpi-sub">{sub}</div> : null}
          </div>
        </div>
        <span className="in-kpi-arrow"><Icon name="arrow" size={18} /></span>
      </div>
    );
  }

  function overviewView() {
    const c = o.counts;
    const pctDone = c.total ? Math.round((c.done / c.total) * 100) : 0;
    const ringR = 50; const ringC = 2 * Math.PI * ringR;
    const ringDash = (pctDone / 100) * ringC;
    const statLine = (dotColor, label, count) => {
      const pct = c.total ? ((count / c.total) * 100).toFixed(2) : '0.00';
      return (
        <div className="cl-ats-stat-row" key={label}>
          <div className="in-donut-label">
            <span className="in-donut-dot" style={css(`background:${dotColor}`)} />
            <span>{label}</span>
          </div>
          <span style={css('font-weight:700;color:#0b1b3d')}>{`${pct}%`}</span>
        </div>
      );
    };
    return (
      <div className="in-stack">
        <section className="in-hero tl-hero">
          <div className="in-hero-left">
            <div className="in-hero-badge"><Icon name="award" size={26} /></div>
            <div>
              <h2>Your Job Application Progress</h2>
              <p>{c.total
                ? `${c.done} verified completion${c.done === 1 ? '' : 's'} out of ${c.total} tracked applications.`
                : 'Your verified application progress, ATS scores, and resume versions appear here.'}</p>
            </div>
          </div>
          <div className="in-hero-visual">
            <button type="button" className="tl-hero-btn" onClick={exportOverview}>Export Data</button>
            <button type="button" className="tl-hero-btn tl-hero-btn-alt" onClick={() => setTab('applications')}>All Applications</button>
          </div>
        </section>
        {o.alert ? (
          <div className="banner banner-warn tl-banner" role="alert">
            {o.alert}{' '}
            <button className="btn btn-link" type="button" onClick={() => setTab('need-details')}>Show them</button>
          </div>
        ) : null}
        <section className="in-kpi-grid">
          {kpiCard(c.done, 'Applications Done', `${c.doneThisWeek} done this week`, 'check', 'emerald', () => setTab('applications', { status: "IT'S DONE" }))}
          {kpiCard(c.inProgress, 'In Progress', 'Being worked on', 'clock', 'blue', () => setTab('applications', { status: 'ON IT' }))}
          {kpiCard(c.needDetails, 'Need Details', c.needDetails ? 'Waiting for your input' : 'Nothing needed from you', 'alert', 'amber', () => setTab('need-details'))}
          {kpiCard(c.verified, 'Verified', 'Checked by the Manager', 'shield', 'indigo', () => setTab('applications', { verified: 'yes' }))}
        </section>
        <div className="in-grid-2">
          {chartCard()}
          <section className="in-card">
            <div className="in-card-head">
              <h3><Icon name="shield" size={18} /><span>ATS &amp; Progress Breakdown</span></h3>
              <button type="button" className="in-btn-ghost" onClick={() => setTab('applications')}>See All <Icon name="arrow" size={14} /></button>
            </div>
            <div className="cl-ats-layout">
              <svg width="132" height="132" viewBox="0 0 132 132" style={css('flex-shrink:0')}>
                <circle cx="66" cy="66" r={ringR} fill="none" stroke="#dbeafe" strokeWidth="13" />
                <circle
                  cx="66" cy="66" r={ringR} fill="none" stroke="#2563eb" strokeWidth="13"
                  strokeLinecap="round" strokeDasharray={`${ringDash.toFixed(1)} ${ringC.toFixed(1)}`}
                  transform="rotate(-90 66 66)"
                />
                <text x="66" y="61" textAnchor="middle" fontSize="22" fontWeight="800" fill="#0b1b3d">{`${pctDone}%`}</text>
                <text x="66" y="78" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#64748b">Overall</text>
                <text x="66" y="90" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#64748b">Progress</text>
              </svg>
              <div className="cl-ats-right">
                <div className="cl-ats-top-row">
                  <div>
                    <div className="in-donut-label">
                      <span className="in-donut-dot in-dot-0" />
                      <span>{o.ats ? `Latest ATS Score: ${o.ats.score}` : 'Latest ATS Score'}</span>
                    </div>
                    <div className="small-note" style={css('margin-left:19px')}>{o.ats ? `Recorded ${fmtDate(o.ats.date)}` : 'Not recorded yet'}</div>
                  </div>
                </div>
                {statLine('#10b981', "Verified & Done (IT'S DONE)", c.done)}
                {statLine('#f59e0b', 'In Progress (ON IT)', c.inProgress)}
                {statLine('#7c3aed', 'Need Details', c.needDetails)}
              </div>
            </div>
          </section>
        </div>
        <section className="in-card">
          <div className="in-card-head">
            <h3><Icon name="list" size={18} /><span>Recent Applications</span></h3>
            <button type="button" className="in-btn-ghost" onClick={() => setTab('applications')}>See All <Icon name="arrow" size={14} /></button>
          </div>
          {o.recent.length ? (
            <Table headers={['Date', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'ATS Score']} caption="Recent applications">
              {o.recent.map(appRow)}
            </Table>
          ) : (
            <div className="empty" style={css('display:flex;align-items:center;justify-content:center;gap:20px;padding:28px 16px;text-align:left;flex-wrap:wrap')}>
              <RawSvg width={76} height={64} viewBox="0 0 76 64" html='<ellipse cx="38" cy="56" rx="28" ry="5" fill="rgba(59,130,246,0.18)"/><rect x="26" y="10" width="24" height="10" rx="4" fill="none" stroke="#60a5fa" stroke-width="3"/><rect x="10" y="18" width="56" height="34" rx="8" fill="#2563eb"/><rect x="33" y="29" width="10" height="8" rx="2" fill="#dbeafe"/>' />
              <div>
                <h3 style={css('margin:0 0 4px')}>No applications yet</h3>
                <p style={css('margin:0')}>When your team starts applying for you, the latest ones will appear here.</p>
              </div>
            </div>
          )}
        </section>
        <section className="in-card">
          <div className="in-card-head">
            <h3><Icon name="file" size={18} /><span>Approved Resumes</span></h3>
          </div>
          <p className="small-note tl-subnote">Shown only after your Manager verifies the application.</p>
          {(o.approvedResumes || []).length ? (
            <Table headers={['Company', 'Date', 'ATS Score', 'Resume']} caption="Approved resumes">
              {o.approvedResumes.map((r) => (
                <tr key={r.id}>
                  <td style={css('font-weight:600')}>{r.company || '—'}</td>
                  <td>{fmtDate(r.date)}</td>
                  <td className={r.atsScore === null ? 'muted' : 'num'}>{r.atsScore === null ? 'Not recorded yet' : String(r.atsScore)}</td>
                  <td><a href={`/api/client/applications/${encodeURIComponent(r.id)}/resume`} target="_blank" rel="noreferrer">View Resume</a></td>
                </tr>
              ))}
            </Table>
          ) : <div className="empty"><p>No approved resumes yet. Once your Manager verifies an application, its resume will appear here.</p></div>}
        </section>
      </div>
    );
  }

  function chartCard() {
    const { points } = o.chart;
    const total = points.reduce((s, p) => s + p.count, 0);
    const best = points.reduce((m, p) => (p.count > m.count ? p : m), { count: 0 });
    return (
      <section className="in-card">
        <div className="in-card-head">
          <h3><Icon name="chart" size={18} /><span>Applications Per Day</span></h3>
          <div className="range-switch" role="group" aria-label="Chart range">
            {RANGES.map(([v, label]) => (
              <button
                key={v} type="button" aria-pressed={String(range === v)}
                onClick={async () => { setRange(v); await refresh(false, v); }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {!total ? emptyBlock('No applications in this period', 'Try a longer range, or check back once applications have been sent.') : (
          <>
            {barChart(points)}
            <p className="chart-summary">{`${total} application${total === 1 ? '' : 's'} in this period. Busiest day: ${fmtDate(best.date)} (${best.count}).`}</p>
          </>
        )}
      </section>
    );
  }

  function barChart(points) {
    const W = 760, H = 230, L = 36, R = 10, T = 10, B = 28;
    const max = Math.max(1, ...points.map((p) => p.count));
    const iw = W - L - R, ih = H - T - B;
    const step = iw / points.length;
    const bw = Math.max(1, Math.min(24, step * 0.7));
    const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max];
    const labelEvery = Math.max(1, Math.ceil(points.length / 7));
    return (
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart of applications per day">
        <title>Applications per day</title>
        {ticks.map((t) => {
          const y = T + ih - (t / max) * ih;
          return (
            <React.Fragment key={t}>
              <line className="grid" x1={L} x2={W - R} y1={y} y2={y} />
              <text x={L - 6} y={y + 4} textAnchor="end">{String(t)}</text>
            </React.Fragment>
          );
        })}
        {points.map((p, i) => {
          const bh = (p.count / max) * ih;
          if (!p.count) return null;
          return (
            <rect key={p.date} className="bar" x={L + i * step + (step - bw) / 2} y={T + ih - bh} width={bw} height={bh} rx="2">
              <title>{`${fmtDate(p.date)}: ${p.count}`}</title>
            </rect>
          );
        })}
        {points.map((p, i) => {
          if (i % labelEvery !== 0) return null;
          const short = new Date(`${p.date}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
          return <text key={p.date} x={L + i * step + step / 2} y={H - 8} textAnchor="middle">{short}</text>;
        })}
      </svg>
    );
  }

  function listView() {
    return <ClientList
      overview={o} filters={filters} setFilters={setFilters}
      page={page} setPage={setPage} pageSize={pageSize} setPageSize={setPageSize}
      listData={listData} fetchList={fetchList} exportList={exportList}
      appRow={appRow} emptyBlock={emptyBlock}
    />;
  }

  function needDetailsView() {
    const data = needData;
    if (!data) return <section className="in-card"><div className="loading">Loading items…</div></section>;
    return (
      <div className="in-stack">
        <section
          className="in-card"
          style={css('border-left:4px solid #2563eb;background:linear-gradient(135deg,rgba(239,246,255,0.95),rgba(255,255,255,0.9));display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap')}
        >
          <div style={css('display:flex;align-items:center;gap:14px')}>
            <div className="in-kpi-icon blue" style={css('width:44px;height:44px;border-radius:12px')}><Icon name="alert" size={22} /></div>
            <div>
              <h3 style={css('margin:0 0 3px;font-size:17px;color:#0b1b3d')}>Applications Needing Details</h3>
              <p className="small-note" style={css('margin:0')}>These applications are paused until you share any requested details with your CSA team.</p>
            </div>
          </div>
          <button type="button" className="in-btn-ghost" onClick={() => setTab('applications')}>View All Applications →</button>
        </section>
        <section className="in-card">
          {data.items.length ? (
            <Table headers={['Date', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'ATS Score']} caption="Applications needing details">
              {data.items.map(appRow)}
            </Table>
          ) : (
            <div className="empty" style={css('padding:44px 20px')}>
              <RawSvg width={100} height={86} viewBox="0 0 100 86" style="margin:0 auto 12px;display:block" html='<ellipse cx="50" cy="78" rx="36" ry="5" fill="rgba(59,130,246,0.18)"/><rect x="26" y="12" width="44" height="56" rx="9" fill="#eff6ff" stroke="#60a5fa" stroke-width="2"/><rect x="38" y="7" width="20" height="8" rx="4" fill="#2563eb"/><line x1="35" y1="28" x2="60" y2="28" stroke="#93c5fd" stroke-width="3" stroke-linecap="round"/><line x1="35" y1="38" x2="54" y2="38" stroke="#bfdbfe" stroke-width="3" stroke-linecap="round"/><circle cx="66" cy="52" r="12" fill="#2563eb"/><text x="66" y="57" text-anchor="middle" fill="#ffffff" font-size="15" font-weight="800">!</text>' />
              <h3>Nothing needs your input</h3>
              <p>All of your recent applications are moving forward smoothly.</p>
            </div>
          )}
        </section>
      </div>
    );
  }

}

function ClientList({ overview, filters, setFilters, page, setPage, pageSize, setPageSize, listData, fetchList, exportList, appRow, emptyBlock }) {
  const [draft, setDraft] = useState(filters);
  useEffect(() => { setDraft(filters); }, [filters]);
  const data = listData;
  if (!data) return <section className="in-card"><div className="loading">Loading applications…</div></section>;
  const active = Object.entries(filters).some(([k, v]) => k !== 'sort' && Boolean(v));
  const reload = async (f, p, ps) => { try { await fetchList(f, p, ps); } catch (e) { toast(e.message, 'error'); } };
  const apply = (next) => { setFilters(next); setPage(1); reload(next, 1, pageSize); };
  const change = (k) => (e) => { const next = { ...draft, [k]: e.target.value }; setDraft(next); apply(next); };
  const clear = () => { const next = { ...EMPTY_FILTERS }; setDraft(next); apply(next); };

  let content;
  if (data.overallTotal === 0) {
    content = (
      <div className="empty" style={css('padding:36px 20px')}>
        <RawSvg width={92} height={80} viewBox="0 0 92 80" style="margin:0 auto 10px;display:block" html='<ellipse cx="46" cy="72" rx="34" ry="5" fill="rgba(59,130,246,0.18)"/><rect x="24" y="12" width="40" height="52" rx="8" fill="#eff6ff" stroke="#60a5fa" stroke-width="2"/><rect x="35" y="7" width="18" height="8" rx="4" fill="#2563eb"/><line x1="32" y1="28" x2="56" y2="28" stroke="#93c5fd" stroke-width="3" stroke-linecap="round"/><line x1="32" y1="38" x2="52" y2="38" stroke="#bfdbfe" stroke-width="3" stroke-linecap="round"/><circle cx="58" cy="48" r="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2.5"/><line x1="65" y1="55" x2="73" y2="63" stroke="#1d4ed8" stroke-width="3" stroke-linecap="round"/>' />
        <h3>No applications yet</h3>
        <p>Nothing has been recorded for you so far. Applications will show up here as your team works on them.</p>
      </div>
    );
  } else if (data.total === 0) {
    content = emptyBlock('No applications match your filters', 'Try a different company name, date range or status.',
      <Btn kind="primary" onClick={clear}>Clear filters</Btn>);
  } else {
    content = (
      <Table headers={['Date', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'ATS Score']} caption="Applications">
        {data.items.map(appRow)}
      </Table>
    );
  }

  return (
    <div className="in-stack">
      <section className="in-card">
        <div className="in-card-head">
          <div style={css('display:flex;align-items:center;gap:12px')}>
            <div className="in-kpi-icon blue" style={css('width:40px;height:40px;border-radius:12px')}><Icon name="list" size={20} /></div>
            <div>
              <h3 style={css('margin:0')}>All Applications</h3>
              <p className="small-note" style={css('margin:2px 0 0')}>Search and filter your applications easily</p>
            </div>
          </div>
          <div className="actions">
            <Btn kind="primary" small onClick={exportList}>{active ? '↓ Export Filtered List' : '↓ Export List'}</Btn>
          </div>
        </div>
        <form className="cl-filter-box" onSubmit={(e) => { e.preventDefault(); apply(draft); }}>
          <div className="cl-filter-grid">
            <Field label="Search company">
              <input type="search" value={draft.search} placeholder="Company name" onChange={(e) => setDraft({ ...draft, search: e.target.value })} />
            </Field>
            <Field label="Platform">
              <Select options={[['', 'All platforms'], ...overview.platforms.map((p) => [p.toLowerCase(), p])]} value={draft.platform} onChange={change('platform')} />
            </Field>
            <Field label="Status">
              <Select options={[['', 'All statuses'], ["IT'S DONE", "IT'S DONE"], ['ON IT', 'ON IT'], ['NEED DETAILS', 'NEED DETAILS']]} value={draft.status} onChange={change('status')} />
            </Field>
            <Field label="Verified">
              <Select options={[['', 'Verified: any'], ['yes', 'Verified: yes'], ['no', 'Verified: no']]} value={draft.verified} onChange={change('verified')} />
            </Field>
            <Field label="From date"><input type="date" value={draft.dateFrom} onChange={change('dateFrom')} /></Field>
            <Field label="To date"><input type="date" value={draft.dateTo} onChange={change('dateTo')} /></Field>
            <Field label="Sort by">
              <Select options={[['date_desc', 'Date: newest first'], ['date_asc', 'Date: oldest first'], ['company_asc', 'Company: A to Z'], ['company_desc', 'Company: Z to A']]} value={draft.sort || 'date_desc'} onChange={change('sort')} />
            </Field>
          </div>
          <div className="actions">
            <Btn kind="primary" type="submit">Apply Filters</Btn>
            <Btn disabled={!active} onClick={clear}>Clear Filters</Btn>
          </div>
        </form>
        <div className="list-meta">
          <span aria-live="polite" style={css('font-weight:700')}>
            {data.total
              ? `Showing ${(data.page - 1) * data.pageSize + 1}–${(data.page - 1) * data.pageSize + data.items.length} of ${data.total}${active ? ` matching (${data.overallTotal} total)` : ''}`
              : `Showing 0 of ${data.overallTotal}`}
          </span>
          <span className="small-note">Click a row to view full details</span>
          <Select
            options={[10, 25, 50, 100].map((n) => [String(n), `${n} per page`])}
            value={String(pageSize)} aria-label="Rows per page" style={css('width:auto')}
            onChange={(e) => { const ps = Number(e.target.value); setPageSize(ps); setPage(1); reload(filters, 1, ps); }}
          />
        </div>
        {content}
        <Pager p={data} onPage={(p) => { setPage(p); reload(filters, p, pageSize); }} />
      </section>
    </div>
  );
}
