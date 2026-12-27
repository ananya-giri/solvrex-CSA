import React, { useEffect, useState } from 'react';
import { LOGO } from './logo.js';
import { api } from './api.js';
import {
  css, fmtDate, Pill, YesNo, JobLink, Btn, Field, Select,
  toast, Banner, openModal, Pager, Table, qs, Icon, initialsOf,
} from './ui.jsx';

const ROLE_LABEL = { client: 'User', intern: 'Associate', teamlead: 'Manager' };
const ROLE_PILL = { client: 'pill-blue', intern: 'pill-amber', teamlead: 'pill-green' };
const PLATFORMS = ['LinkedIn', 'Indeed', 'Jobright', 'Career portal'];
const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'users', label: 'Users', icon: 'users' },
  { id: 'associates', label: 'Associates', icon: 'briefcase' },
  { id: 'queue', label: 'Verification Queue', icon: 'check' },
  { id: 'work', label: 'All Applications', icon: 'list' },
  { id: 'activity', label: 'Work by Date', icon: 'calendar' },
  { id: 'accounts', label: 'Accounts', icon: 'shield' },
];

export function LeadDashboard({ onLogout, onChangePassword }) {
  const [tab, setTabState] = useState('overview');
  const [ov, setOv] = useState(null);
  const [sys, setSys] = useState(null);
  const [queuePreview, setQueuePreview] = useState([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dropdown, setDropdown] = useState(null);
  const [loadError, setLoadError] = useState(null);
  // bump to force apps/activity panels to redraw after changes (mirrors vanilla draw())
  const [panelKey, setPanelKey] = useState(0);

  async function load(announce) {
    try {
      const [o, s] = await Promise.all([
        api.get('/api/lead/overview'),
        api.get('/api/lead/system').catch(() => null),
      ]);
      setOv(o);
      setSys(s);
      if (o.queueSize > 0) {
        try {
          const q = await api.get('/api/lead/applications' + qs({ queue: '1', page: 1 }));
          setQueuePreview(q.items.slice(0, 5));
        } catch { setQueuePreview([]); }
      } else setQueuePreview([]);
      setLoadError(null);
      if (announce) toast('Data refreshed.');
    } catch (e) { setLoadError(e.message); }
  }
  useEffect(() => { load(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function setTab(next) {
    setTabState(next);
    setSidebarOpen(false);
    setDropdown(null);
  }

  async function afterChange() {
    await load(false);
    setPanelKey((k) => k + 1);
  }

  if (loadError && !ov) {
    return (
      <div className="associate-shell teamlead-shell">
        <div className="in-main"><Banner kind="error">{loadError}</Banner><Btn onClick={() => load(false)}>Try again</Btn></div>
      </div>
    );
  }
  if (!ov) {
    return (
      <div className="associate-shell teamlead-shell">
        <aside className="in-sidebar">
          <div className="in-brand">
            <img className="in-brand-logo" src={LOGO} alt="Logo" />
            <div className="in-brand-text"><strong>CSA</strong><span>Manager Portal</span></div>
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

  const { lead, queueSize } = ov;
  const initials = initialsOf(lead.name, 'TL');
  const ctx = { ov, sys, queuePreview, load, setTab, afterChange, onLogout, onChangePassword };

  return (
    <div className="associate-shell teamlead-shell" onClick={() => { if (dropdown) setDropdown(null); }}>
      {sidebarOpen ? <div className="tl-backdrop" onClick={() => setSidebarOpen(false)} /> : null}
      <aside className={`in-sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="in-brand">
          <img className="in-brand-logo" src={LOGO} alt="Logo" />
          <div className="in-brand-text"><strong>CSA</strong><span>Manager Portal</span></div>
          <button type="button" className="tl-sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>×</button>
        </div>
        <nav className="in-nav" aria-label="Manager navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id} type="button"
              className={`in-nav-item${tab === item.id ? ' active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.id === 'queue' && queueSize > 0 ? <span className="in-nav-badge tl-badge-warn">{String(queueSize)}</span> : null}
            </button>
          ))}
        </nav>
        <div className="in-sidebar-promo">
          <h4>Verify First, Apply Second</h4>
          <p>Only verified work shows as done to users.</p>
        </div>
      </aside>
      <main className="in-main" id="main" tabIndex="-1">
        <header className="in-header">
          <div className="in-header-left">
            <button type="button" className="in-menu-btn" aria-label="Toggle navigation" onClick={(e) => { e.stopPropagation(); setSidebarOpen(!sidebarOpen); }}>
              <Icon name="menu" size={20} />
            </button>
            <div className="in-welcome">
              <h1>{`Welcome, ${lead.name}`}</h1>
              <p>Manager dashboard — users, associates &amp; verification</p>
            </div>
          </div>
          <div className="in-header-actions">
            <button type="button" className="in-btn-ghost tl-refresh-btn" title="Refresh data" onClick={() => load(true)}>
              <Icon name="refresh" size={15} /><span>Refresh</span>
            </button>
            <button type="button" className="in-icon-btn" aria-label="Verification notifications" onClick={(e) => { e.stopPropagation(); setDropdown(dropdown === 'notif' ? null : 'notif'); }}>
              <Icon name="bell" size={18} />
              {queueSize > 0 ? <span className="in-notif-dot">{String(queueSize)}</span> : null}
            </button>
            <button type="button" className="in-avatar-btn" aria-label="Account menu" onClick={(e) => { e.stopPropagation(); setDropdown(dropdown === 'profile' ? null : 'profile'); }}>
              <div className="in-avatar">{initials}</div>
              <span className="tl-avatar-name">{lead.name}</span>
            </button>
            {dropdown === 'notif' ? (
              <div className="in-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                <div className="tl-drop-head">{`Verification Queue (${queueSize})`}</div>
                {queuePreview.length ? queuePreview.map((a) => (
                  <button key={a.id} type="button" className="in-dropdown-item" onClick={() => setTab('queue')}>
                    <span className="in-timeline-dot need" />
                    <span>{`${a.company || 'Application'} • ${a.clientName}`}</span>
                  </button>
                )) : <div className="tl-drop-empty">All caught up! Nothing waiting for verification.</div>}
                {queuePreview.length ? (
                  <button type="button" className="in-dropdown-item tl-drop-foot" onClick={() => setTab('queue')}>
                    Open full queue <Icon name="arrow" size={14} />
                  </button>
                ) : null}
              </div>
            ) : null}
            {dropdown === 'profile' ? (
              <div className="in-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="in-dropdown-item" onClick={() => { setDropdown(null); load(true); }}>Refresh data</button>
                <button type="button" className="in-dropdown-item" onClick={() => setTab('accounts')}>Manage accounts</button>
                {onChangePassword ? <button type="button" className="in-dropdown-item" onClick={() => onChangePassword()}>Change password</button> : null}
                {onLogout ? <button type="button" className="in-dropdown-item tl-logout" onClick={() => onLogout()}>Log out</button> : null}
              </div>
            ) : null}
          </div>
        </header>
        {tab === 'users' ? <ClientsView {...ctx} />
          : tab === 'associates' ? <InternsView {...ctx} />
          : tab === 'accounts' ? <AccountsView {...ctx} />
          : tab === 'queue' ? <AppsPanel key={`q${panelKey}`} ctx={ctx} queue />
          : tab === 'work' ? <AppsPanel key={`w${panelKey}`} ctx={ctx} queue={false} />
          : tab === 'activity' ? <ActivityPanel key={`a${panelKey}`} ctx={ctx} />
          : <OverviewView {...ctx} />}
        <footer className="in-footer">
          <span>CSA Work Tracker • Manager Dashboard</span>
          <span>{`Today: ${fmtDate(ov.today)}`}</span>
        </footer>
      </main>
    </div>
  );
}

function Kpi({ val, label, sub, icon, color, onClick }) {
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

function OverviewView(ctx) {
  const { ov, setTab } = ctx;
  const { clients: users, interns: associates, queueSize } = ov;
  const activeInterns = associates.filter((i) => i.active).length;
  const verifiedTotal = associates.reduce((sum, i) => sum + i.verified, 0);
  const doneThisWeek = associates.reduce((sum, i) => sum + i.doneThisWeek, 0);
  const unassigned = users.filter((c) => c.active && !(c.internIds || []).length).length;
  return (
    <div className="tl-stack">
      <section className="in-hero tl-hero">
        <div className="in-hero-left">
          <div className="in-hero-badge"><Icon name="shield" size={26} /></div>
          <div>
            <h2>Team Operations Overview</h2>
            <p>{queueSize > 0
              ? `${queueSize} application${queueSize === 1 ? ' is' : 's are'} waiting for your verification. Only verified work shows as done to users.`
              : 'Assign associates to users, review work by date, and verify applications before they appear as done.'}</p>
          </div>
        </div>
        <div className="in-hero-visual">
          <button type="button" className="tl-hero-btn" onClick={() => setTab(queueSize > 0 ? 'queue' : 'users')}>
            {queueSize > 0 ? `Review Queue (${queueSize})` : 'Assign Users'}
          </button>
          <button type="button" className="tl-hero-btn tl-hero-btn-alt" onClick={() => setTab('accounts')}>+ New Account</button>
        </div>
      </section>
      {unassigned > 0 ? (
        <div className="banner banner-warn tl-banner" role="alert">
          {`${unassigned} active user${unassigned === 1 ? ' has' : 's have'} no associate assigned yet. `}
          <button className="btn btn-link" type="button" onClick={() => setTab('users')}>Assign now</button>
        </div>
      ) : null}
      <section className="in-kpi-grid">
        <Kpi val={users.length} label="Total Users" sub={unassigned ? `${unassigned} unassigned` : 'All assigned'} icon="users" color="blue" onClick={() => setTab('users')} />
        <Kpi val={activeInterns} label="Active Associates" sub={`${associates.length} total accounts`} icon="briefcase" color="indigo" onClick={() => setTab('associates')} />
        <Kpi val={queueSize} label="Pending Verification" sub={queueSize ? 'Needs review' : 'All caught up'} icon="check" color="amber" onClick={() => setTab('queue')} />
        <Kpi val={verifiedTotal} label="Verified Applications" sub={`${doneThisWeek} done this week`} icon="list" color="emerald" onClick={() => setTab('work')} />
      </section>
      <div className="in-grid-2">
        <QueuePreviewCard {...ctx} />
        <ClientSnapshotCard {...ctx} />
      </div>
    </div>
  );
}

function QueuePreviewCard(ctx) {
  const { queuePreview, setTab } = ctx;
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="check" size={18} /><span>Needs Verification</span></h3>
        <button type="button" className="in-btn-ghost" onClick={() => setTab('queue')}>View Queue <Icon name="arrow" size={14} /></button>
      </div>
      {queuePreview.length ? (
        <div className="in-timeline">
          {queuePreview.map((a) => (
            <div key={a.id} className="in-timeline-item tl-queue-item">
              <div className="tl-queue-meta">
                <span className="in-timeline-dot need" />
                <div>
                  <div className="tl-item-title">{`${a.company || '(No company)'} • ${a.clientName}`}</div>
                  <div className="tl-item-sub">{`${fmtDate(a.date)} • by ${a.internName || 'unknown'}${a.platform ? ` • ${a.platform}` : ''}`}</div>
                </div>
              </div>
              <div className="actions">
                <Pill status={a.status} />
                <Btn small kind="primary" onClick={() => verifyModal(ctx, a, null)}>Verify</Btn>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><h3>Queue is clear</h3><p>All submitted applications have been verified.</p></div>
      )}
    </section>
  );
}

function ClientSnapshotCard({ ov, setTab }) {
  const list = ov.clients.slice(0, 5);
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="users" size={18} /><span>User Progress</span></h3>
        <button type="button" className="in-btn-ghost" onClick={() => setTab('users')}>Manage All <Icon name="arrow" size={14} /></button>
      </div>
      {list.length ? (
        <div className="in-user-list">
          {list.map((c) => {
            const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
            return (
              <div key={c.id} className="in-user-row tl-user-snap" onClick={() => setTab('users')}>
                <div className="tl-user-left">
                  <div className="in-user-avatar">{initialsOf(c.name, 'CL')}</div>
                  <div>
                    <div className="tl-item-title">{c.name}</div>
                    <div className="tl-item-sub">{(c.internNames || []).length ? `Associates: ${c.internNames.join(', ')}` : 'Unassigned'}</div>
                  </div>
                </div>
                <div className="tl-user-right">
                  {!(c.internIds || []).length ? <span className="pill pill-amber">Unassigned</span> : null}
                  <div className="in-progress-wrap">
                    <div className="in-progress-bar"><div className="in-progress-fill" style={css(`width:${pct}%`)} /></div>
                    <span className="tl-pct">{`${c.done}/${c.total}`}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <h3>No users yet</h3>
          <p>Create a user account under Accounts to get started.</p>
          <Btn kind="primary" onClick={() => setTab('accounts')}>Go to Accounts</Btn>
        </div>
      )}
    </section>
  );
}

function ClientsView(ctx) {
  const { ov, load, setTab } = ctx;
  const { clients: users, interns: associates } = ov;
  if (!users.length) {
    return (
      <section className="in-card">
        <div className="empty">
          <h3>No users yet</h3>
          <p>Create a user account under Accounts to get started.</p>
          <Btn kind="primary" onClick={() => setTab('accounts')}>Go to Accounts</Btn>
        </div>
      </section>
    );
  }
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="users" size={18} /><span>All Users &amp; Assignments</span></h3>
        <Btn kind="secondary" small onClick={() => setTab('accounts')}>Add User Account</Btn>
      </div>
      <p className="small-note tl-subnote">A user can have several associates. Add an associate, or remove one with ×. Done counts verified work only.</p>
      <Table headers={['User', 'Assigned Associates', 'Done', 'In Progress', 'Need Details', 'Verified', 'Waiting', 'Total', '']} caption="Users">
        {users.map((c) => {
          const assignedIds = c.internIds || [];
          return (
            <tr key={c.id}>
              <td>
                <div className="tl-user-cell">
                  <div className="in-user-avatar tl-avatar-sm">{initialsOf(c.name, 'CL')}</div>
                  <div>
                    <strong>{c.name}</strong>
                    <div className="small-note">{c.email}</div>
                    {c.active ? null : <span className="pill pill-grey">Inactive</span>}
                  </div>
                </div>
              </td>
              <td>
                <div className="tl-chip-wrap">
                  {assignedIds.length ? assignedIds.map((id, ix) => (
                    <span key={id} className="tl-chip">
                      <span>{(c.internNames || [])[ix] || 'Associate'}</span>
                      <Btn
                        small title="Remove this associate from the user"
                        onClick={async () => {
                          try {
                            await api.del(`/api/lead/assignments/${encodeURIComponent(c.id)}/${encodeURIComponent(id)}`);
                            toast('Associate removed from user.');
                            await load(false);
                          } catch (e) { toast(e.message, 'error'); }
                        }}
                      >×</Btn>
                    </span>
                  )) : <span className="muted">Unassigned</span>}
                </div>
                <Select
                  options={[['', '— add associate —'], ...associates.filter((i) => i.active && !assignedIds.includes(i.id)).map((i) => [i.id, i.name])]}
                  value="" aria-label={`Add an associate for ${c.name}`}
                  className={`tl-select${!assignedIds.length ? ' tl-select-warn' : ''}`}
                  onChange={async (e) => {
                    if (!e.target.value) return;
                    e.target.disabled = true;
                    try {
                      await api.put('/api/lead/assignments', { clientId: c.id, internId: e.target.value });
                      toast('Associate assigned.');
                      await load(false);
                    } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
                  }}
                />
              </td>
              {[c.done, c.inProgress, c.needDetails, c.verified, c.waiting, c.total].map((n, i) => (
                <td key={i} className="num">{String(n)}</td>
              ))}
              <td><Btn small onClick={() => resumeModal(ctx, c)}>Resumes</Btn></td>
            </tr>
          );
        })}
      </Table>
    </section>
  );
}

function resumeModal(ctx, c) {
  openModal(`Resume versions — ${c.name}`, () => <ResumeModalBody ctx={ctx} user={c} />);
}

function ResumeModalBody({ ctx, user: c }) {
  const [resumes, setResumes] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState('');
  const [date, setDate] = useState(ctx.ov.today);
  const [ats, setAts] = useState('');
  const [err, setErr] = useState('');

  async function loadResumes() {
    try {
      const r = await api.get('/api/lead/resumes' + qs({ clientId: c.id }));
      setResumes(r.resumes);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { loadResumes(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function editResume(x) {
    const v = window.prompt('Resume version name', x.version);
    if (v === null) return;
    const d = window.prompt('Date (YYYY-MM-DD)', x.date);
    if (d === null) return;
    const a = window.prompt('ATS score 0-100 (blank = not recorded)', x.atsScore ?? '');
    if (a === null) return;
    try {
      await api.patch(`/api/lead/resumes/${encodeURIComponent(x.id)}`, { version: v, date: d, atsScore: a === '' ? null : a });
      toast('Resume version updated.');
      await loadResumes(); await ctx.load(false);
    } catch (e) { toast(e.message, 'error'); }
  }
  async function deleteResume(x) {
    if (!window.confirm(`Delete resume version "${x.version}" for ${c.name}?`)) return;
    try {
      await api.del(`/api/lead/resumes/${encodeURIComponent(x.id)}`);
      toast('Resume version deleted.');
      await loadResumes(); await ctx.load(false);
    } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <div>
      <div style={css('margin-bottom:16px')}>
        {error ? <Banner kind="error">{error}</Banner>
          : resumes === null ? <p className="small-note">Loading resume versions…</p>
          : resumes.length ? (
            <Table headers={['Version', 'Date', 'ATS Score', '']} caption="Resume versions">
              {resumes.map((x) => (
                <tr key={x.id}>
                  <td style={css('font-weight:600')}>{x.version}</td>
                  <td>{fmtDate(x.date)}</td>
                  <td className={x.atsScore === null ? 'muted' : 'num'}>{x.atsScore === null ? 'Not recorded' : String(x.atsScore)}</td>
                  <td>
                    <div className="actions">
                      <Btn small onClick={() => editResume(x)}>Edit</Btn>
                      <Btn small kind="danger" onClick={() => deleteResume(x)}>Delete</Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : <p className="small-note">No resume versions recorded for this user yet.</p>}
      </div>
      <hr style={css('border:0;border-top:1px solid var(--line);margin:14px 0')} />
      <h3 style={css('margin-bottom:10px')}>Add new resume version</h3>
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault(); setErr('');
          try {
            await api.post('/api/lead/resumes', { clientId: c.id, version, date, atsScore: ats === '' ? null : ats });
            toast('Resume version saved.');
            setVersion(''); setAts('');
            await loadResumes();
          } catch (x) { setErr(x.message); }
        }}
      >
        <p className="form-error" role="alert" hidden={!err}>{err}</p>
        <Field label="Version name"><input type="text" maxLength="80" required placeholder="e.g. Resume v3" value={version} onChange={(e) => setVersion(e.target.value)} /></Field>
        <Field label="Date"><input type="date" value={date} max={ctx.ov.today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="ATS score (0–100)"><input type="number" min="0.1" max="100" step="0.1" placeholder="Leave blank if not recorded" value={ats} onChange={(e) => setAts(e.target.value)} /></Field>
        <div className="modal-actions"><button className="btn btn-primary" type="submit">Save resume version</button></div>
      </form>
    </div>
  );
}

function InternsView({ ov, setTab }) {
  const { interns: associates } = ov;
  if (!associates.length) {
    return (
      <section className="in-card">
        <div className="empty">
          <h3>No associates yet</h3>
          <p>Create associate accounts under Accounts.</p>
          <Btn kind="primary" onClick={() => setTab('accounts')}>Go to Accounts</Btn>
        </div>
      </section>
    );
  }
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="briefcase" size={18} /><span>Associate Performance</span></h3>
      </div>
      <Table headers={['Associate', 'Users Assigned', 'Done', 'In Progress', 'Need Details', 'Waiting', 'Verified', 'Done This Week']} caption="Associates">
        {associates.map((i) => (
          <tr key={i.id}>
            <td>
              <div className="tl-user-cell">
                <div className="in-user-avatar tl-avatar-sm">{initialsOf(i.name, 'IN')}</div>
                <div>
                  <strong>{i.name}</strong>
                  <div className="small-note">{i.email}</div>
                  {i.active ? null : <span className="pill pill-grey">Inactive</span>}
                </div>
              </div>
            </td>
            <td>
              {i.clients.length ? (
                <div className="tl-chip-wrap">{i.clients.map((c) => <span key={c.id} className="tl-chip">{c.name}</span>)}</div>
              ) : <span className="muted">None</span>}
            </td>
            {[i.done, i.inProgress, i.needDetails, i.waiting, i.verified, i.doneThisWeek].map((n, ix) => (
              <td key={ix} className="num">{String(n)}</td>
            ))}
          </tr>
        ))}
      </Table>
    </section>
  );
}

function AppsPanel({ ctx, queue }) {
  const { ov, afterChange } = ctx;
  const { clients: users, interns: associates } = ov;
  const [f, setF] = useState({ search: '', clientId: '', internId: '', status: '', verified: '', dateFrom: '', dateTo: '' });
  const [draft, setDraft] = useState(f);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  async function draw(filters = f, p = page) {
    try {
      const d = await api.get('/api/lead/applications' + qs({ ...filters, queue: queue ? '1' : '', page: p }));
      setData(d);
      setError('');
      setSelected((prev) => {
        const visible = new Set(d.items.map((x) => x.id));
        return new Set([...prev].filter((id) => visible.has(id)));
      });
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { draw(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (next) => { setF(next); setDraft(next); setPage(1); setSelected(new Set()); draw(next, 1); };
  const change = (k) => (e) => apply({ ...draft, [k]: e.target.value });
  const clear = () => apply({ search: '', clientId: '', internId: '', status: '', verified: '', dateFrom: '', dateTo: '' });
  const redraw = () => draw();

  async function exportLeadCsv() {
    try {
      await api.download('/api/lead/export' + qs({ ...f, queue: queue ? '1' : '' }));
      toast('Applications exported as CSV.');
    } catch (e) { toast(e.message, 'error'); }
  }
  async function runBulkVerify(markDone) {
    if (!selected.size) return;
    try {
      const res = await api.post('/api/lead/applications/bulk-verify', { ids: [...selected], markDone });
      setSelected(new Set());
      toast(`Verified ${res.verifiedCount} application${res.verifiedCount === 1 ? '' : 's'}.`);
      await afterChange();
    } catch (e) { toast(e.message, 'error'); }
  }

  if (error && !data) return <Banner kind="error">{error}</Banner>;
  if (!data) return <section className="in-card"><div className="loading">Loading applications…</div></section>;
  const active = Object.values(f).some(Boolean);
  const headers = queue
    ? ['Select', '#', 'Date', 'User', 'Associate', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'ATS', 'Resume', 'Resume Status', '']
    : ['#', 'Date', 'User', 'Associate', 'Company', 'Platform', 'Job Link', 'Status', 'Verified', 'ATS', 'Resume', 'Resume Status', ''];

  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name={queue ? 'check' : 'list'} size={18} /><span>{queue ? 'Verification Queue' : 'All Applications'}</span></h3>
        <div className="actions">
          {queue ? null : <Btn small kind="primary" onClick={() => addModal(ctx, redraw)}>Add application</Btn>}
          <Btn small onClick={exportLeadCsv}>{active ? 'Export filtered CSV' : 'Export CSV'}</Btn>
        </div>
      </div>
      {queue ? <p className="small-note tl-subnote">Work associates have submitted for verification. Unsubmitted in-progress work stays out of this queue. Only verified work shows as done for users.</p> : null}
      <form className="filters tl-filters" onSubmit={(e) => { e.preventDefault(); apply(draft); }}>
        <Field label="Search company"><input type="search" value={draft.search} placeholder="Company name" onChange={(e) => setDraft({ ...draft, search: e.target.value })} /></Field>
        <Field label="User"><Select options={[['', 'All users'], ...users.map((c) => [c.id, c.name])]} value={draft.clientId} onChange={change('clientId')} /></Field>
        <Field label="Associate"><Select options={[['', 'All associates'], ...associates.map((i) => [i.id, i.name])]} value={draft.internId} onChange={change('internId')} /></Field>
        <Field label="Status"><Select options={[['', 'All statuses'], ...ov.statuses]} value={draft.status} onChange={change('status')} /></Field>
        {queue ? null : <Field label="Verified"><Select options={[['', 'Verified: any'], ['yes', 'Verified: yes'], ['no', 'Verified: no']]} value={draft.verified} onChange={change('verified')} /></Field>}
        <Field label="From date"><input type="date" value={draft.dateFrom} onChange={change('dateFrom')} /></Field>
        <Field label="To date"><input type="date" value={draft.dateTo} onChange={change('dateTo')} /></Field>
        <div className="actions">
          <Btn kind="primary" type="submit">Apply</Btn>
          <Btn disabled={!active} onClick={clear}>Clear filters</Btn>
        </div>
      </form>
      {queue && data.total > 0 ? (
        <div className="tl-bulk-bar">
          <span className="small-note">{selected.size ? `${selected.size} selected` : 'Select items to verify in bulk'}</span>
          <div className="actions">
            <Btn
              small
              onClick={() => {
                if (selected.size === data.items.length) setSelected(new Set());
                else setSelected(new Set(data.items.map((a) => a.id)));
              }}
            >
              {selected.size === data.items.length && data.items.length ? 'Deselect page' : 'Select page'}
            </Btn>
            <Btn small disabled={!selected.size} onClick={() => runBulkVerify(false)}>Verify Selected</Btn>
            <Btn small kind="primary" disabled={!selected.size} onClick={() => runBulkVerify(true)}>Verify &amp; Mark IT'S DONE</Btn>
          </div>
        </div>
      ) : null}
      <div className="list-meta">
        <span>{`Showing ${data.items.length} of ${data.total}`}</span>
        <span className="small-note">Newest first</span>
      </div>
      {!data.total ? (
        <div className="empty">
          <h3>{active ? 'No applications match your filters' : (queue ? 'The verification queue is empty' : 'No applications yet')}</h3>
          <p>{active ? 'Try different filters.' : (queue ? 'Everything entered so far has been verified.' : 'Applications appear here once associates start adding them.')}</p>
          {active ? <Btn kind="primary" onClick={clear}>Clear filters</Btn> : null}
        </div>
      ) : (
        <Table headers={headers} caption={queue ? 'Verification queue' : 'All applications'}>
          {data.items.map((a) => (
            <tr key={a.id}>
              {queue ? (
                <td>
                  <input
                    type="checkbox" className="tl-check" checked={selected.has(a.id)}
                    aria-label={`Select ${a.company || 'application'} for ${a.clientName}`}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(a.id); else next.delete(a.id);
                      setSelected(next);
                    }}
                  />
                </td>
              ) : null}
              <td className="num">{a.serial != null ? `#${a.serial}` : ''}</td><td>{fmtDate(a.date)}</td><td>{a.clientName}</td><td>{a.internName}</td><td>{a.company}</td>
              <td>{a.platform}</td><td><JobLink url={a.jobLink} /></td><td><Pill status={a.status} /></td><td><YesNo v={a.verified} /></td>
              <td className="num">{a.atsScore === null ? '' : String(a.atsScore)}</td>
              <td>{a.hasResumePdf
                ? <a href={`/api/lead/applications/${encodeURIComponent(a.id)}/resume`} target="_blank" rel="noreferrer">View Resume</a>
                : <span className="small-note">No resume</span>}</td>
              <td>
                <Select
                  aria-label={`Resume status for ${a.company || 'application'}`}
                  options={['Under Review', 'Approved', 'Needs Changes', 'Rejected']}
                  value={a.resumeStatus || 'Under Review'}
                  onChange={async (e) => {
                    try {
                      await api.patch(`/api/lead/applications/${encodeURIComponent(a.id)}`, { resumeStatus: e.target.value });
                      toast('Resume status updated.'); await redraw();
                    } catch (x) { toast(x.message, 'error'); }
                  }}
                />
              </td>
              <td>
                <div className="actions">
                  <Btn small onClick={() => editModal(ctx, a, redraw)}>Edit</Btn>
                  {a.verified
                    ? <Btn small kind="danger" onClick={() => unverify(ctx, a, redraw)}>Unverify</Btn>
                    : <Btn small kind="primary" onClick={() => verifyModal(ctx, a, redraw)}>Verify</Btn>}
                  <Btn small kind="danger" onClick={() => deleteApp(ctx, a, redraw)}>Delete</Btn>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Pager p={data} onPage={(p) => { setPage(p); draw(f, p); }} />
    </section>
  );
}

function verifyModal(ctx, a, redraw) {
  openModal('Verify application', (close) => <VerifyForm ctx={ctx} a={a} close={close} redraw={redraw} />);
}
function VerifyForm({ ctx, a, close, redraw }) {
  const [ats, setAts] = useState(a.atsScore ?? '');
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        try {
          const body = { markDone: done };
          if (ats !== '') body.atsScore = ats;
          await api.post(`/api/lead/applications/${encodeURIComponent(a.id)}/verify`, body);
          close(); toast('Verified.'); await (redraw ? Promise.all([redraw(), ctx.load(false)]) : ctx.afterChange());
        } catch (x) { setErr(x.message); }
      }}
    >
      <p className="form-error" role="alert" hidden={!err}>{err}</p>
      <p>{`${a.clientName} — ${a.company || '(no company name)'} on ${fmtDate(a.date)}, entered by ${a.internName || 'unknown'}.`}</p>
      <Field label="ATS score (optional, 0–100)">
        <input type="number" min="0.1" max="100" step="0.1" value={ats} placeholder="Leave blank if not recorded" onChange={(e) => setAts(e.target.value)} />
      </Field>
      <div className="field">
        <label><input type="checkbox" id="markdone" checked={done} onChange={(e) => setDone(e.target.checked)} /> Mark as IT'S DONE (shows as done to the user)</label>
      </div>
      <div className="modal-actions"><button className="btn btn-primary" type="submit">Verify</button></div>
    </form>
  );
}

async function unverify(ctx, a, redraw) {
  if (!window.confirm('Remove verification? It will no longer count as done for the user.')) return;
  try {
    await api.post(`/api/lead/applications/${encodeURIComponent(a.id)}/unverify`);
    toast('Verification removed.'); await (redraw ? Promise.all([redraw(), ctx.load(false)]) : ctx.afterChange());
  } catch (e) { toast(e.message, 'error'); }
}

function editModal(ctx, a, redraw) {
  openModal('Edit application', (close) => <EditForm ctx={ctx} a={a} close={close} redraw={redraw} />);
}
function EditForm({ ctx, a, close, redraw }) {
  const { ov } = ctx;
  const [form, setForm] = useState({
    clientId: a.clientId, internId: a.internId || '', date: a.date, company: a.company,
    platform: a.platform || PLATFORMS[0], jobLink: a.jobLink,
    status: ov.statuses.includes(a.rawStatus) ? a.rawStatus : ov.statuses[0],
    atsScore: a.atsScore ?? '',
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        try {
          await api.patch(`/api/lead/applications/${encodeURIComponent(a.id)}`, {
            clientId: form.clientId, internId: form.internId,
            date: form.date, company: form.company, platform: form.platform, jobLink: form.jobLink,
            status: form.status, atsScore: form.atsScore === '' ? null : form.atsScore,
          });
          close(); toast('Changes saved.'); await (redraw ? Promise.all([redraw(), ctx.load(false)]) : ctx.afterChange());
        } catch (x) { setErr(x.message); }
      }}
    >
      <p className="form-error" role="alert" hidden={!err}>{err}</p>
      <div className="form-grid">
        <Field label="User"><Select options={ov.clients.map((c) => [c.id, c.name])} value={form.clientId} onChange={set('clientId')} /></Field>
        <Field label="Associate"><Select options={[['', '— none —'], ...ov.interns.filter((i) => i.active).map((i) => [i.id, i.name])]} value={form.internId} onChange={set('internId')} /></Field>
      </div>
      <div className="form-grid">
        <Field label="Date"><input type="date" value={form.date} required onChange={set('date')} /></Field>
        <Field label="Company"><input type="text" value={form.company} maxLength="200" onChange={set('company')} /></Field>
        <Field label="Platform">
          <Select options={a.platform && !PLATFORMS.includes(a.platform) ? [...PLATFORMS, a.platform] : PLATFORMS} value={form.platform} onChange={set('platform')} />
        </Field>
        <Field label="Job link"><input type="url" value={form.jobLink} onChange={set('jobLink')} /></Field>
        <Field label="Status" hint="Choosing IT'S DONE also verifies the application."><Select options={ov.statuses} value={form.status} onChange={set('status')} /></Field>
        <Field label="ATS score" hint="Blank = not recorded."><input type="number" min="0.1" max="100" step="0.1" value={form.atsScore} onChange={set('atsScore')} /></Field>
      </div>
      <div className="modal-actions"><button className="btn btn-primary" type="submit">Save changes</button></div>
    </form>
  );
}

async function deleteApp(ctx, a, redraw) {
  if (!window.confirm(`Delete this application for ${a.clientName} (${a.company || 'no company'})? This cannot be undone.`)) return;
  try {
    await api.del(`/api/lead/applications/${encodeURIComponent(a.id)}`);
    toast('Application deleted.');
    await (redraw ? Promise.all([redraw(), ctx.load(false)]) : ctx.afterChange());
  } catch (e) { toast(e.message, 'error'); }
}

function addModal(ctx, redraw) {
  openModal('Add application', (close) => <AddForm ctx={ctx} close={close} redraw={redraw} />);
}
function AddForm({ ctx, close, redraw }) {
  const { ov } = ctx;
  const [form, setForm] = useState({
    clientId: ov.clients.find((c) => c.active)?.id || '', internId: '',
    date: ov.today, company: '', platform: PLATFORMS[0], jobLink: '',
    status: ov.statuses[0], atsScore: '',
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        try {
          await api.post('/api/lead/applications', {
            clientId: form.clientId, internId: form.internId,
            date: form.date, company: form.company, platform: form.platform, jobLink: form.jobLink,
            status: form.status, atsScore: form.atsScore === '' ? null : form.atsScore,
          });
          close(); toast('Application added.'); await ctx.afterChange();
        } catch (x) { setErr(x.message); }
      }}
    >
      <p className="form-error" role="alert" hidden={!err}>{err}</p>
      <div className="form-grid">
        <Field label="User"><Select options={ov.clients.filter((c) => c.active).map((c) => [c.id, c.name])} value={form.clientId} onChange={set('clientId')} /></Field>
        <Field label="Associate"><Select options={[['', '— none —'], ...ov.interns.filter((i) => i.active).map((i) => [i.id, i.name])]} value={form.internId} onChange={set('internId')} /></Field>
        <Field label="Date"><input type="date" value={form.date} max={ov.today} required onChange={set('date')} /></Field>
        <Field label="Company"><input type="text" value={form.company} maxLength="200" onChange={set('company')} /></Field>
        <Field label="Platform"><Select options={PLATFORMS} value={form.platform} onChange={set('platform')} /></Field>
        <Field label="Job link"><input type="url" value={form.jobLink} placeholder="https://…" onChange={set('jobLink')} /></Field>
        <Field label="Status" hint="Choosing IT'S DONE also verifies the application."><Select options={ov.statuses} value={form.status} onChange={set('status')} /></Field>
        <Field label="ATS score"><input type="number" min="0.1" max="100" step="0.1" value={form.atsScore} placeholder="Blank = not recorded" onChange={set('atsScore')} /></Field>
      </div>
      <div className="modal-actions"><button className="btn btn-primary" type="submit">Add application</button></div>
    </form>
  );
}

function ActivityPanel({ ctx }) {
  const { ov } = ctx;
  const { clients: users, interns: associates } = ov;
  const [f, setF] = useState({ internId: '', clientId: '', dateFrom: '', dateTo: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  async function draw(filters = f, p = page) {
    try {
      setData(await api.get('/api/lead/activity' + qs({ ...filters, page: p })));
      setError('');
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { draw(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (next) => { setF(next); setPage(1); draw(next, 1); };
  const change = (k) => (e) => apply({ ...f, [k]: e.target.value });
  const active = Object.values(f).some(Boolean);

  if (error && !data) return <Banner kind="error">{error}</Banner>;
  if (!data) return <section className="in-card"><div className="loading">Loading activity…</div></section>;
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="calendar" size={18} /><span>Associate Work by Date and User</span></h3>
      </div>
      <form className="filters tl-filters" onSubmit={(e) => { e.preventDefault(); apply(f); }}>
        <Field label="Associate"><Select options={[['', 'All associates'], ...associates.map((i) => [i.id, i.name])]} value={f.internId} onChange={change('internId')} /></Field>
        <Field label="User"><Select options={[['', 'All users'], ...users.map((c) => [c.id, c.name])]} value={f.clientId} onChange={change('clientId')} /></Field>
        <Field label="From date"><input type="date" value={f.dateFrom} onChange={change('dateFrom')} /></Field>
        <Field label="To date"><input type="date" value={f.dateTo} onChange={change('dateTo')} /></Field>
        <div className="actions">
          <Btn disabled={!active} onClick={() => apply({ internId: '', clientId: '', dateFrom: '', dateTo: '' })}>Clear filters</Btn>
        </div>
      </form>
      {data.total ? (
        <Table headers={['Work Date', 'Associate', 'User', 'Entries', 'Done', 'In Progress', 'Need Details', 'Waiting', 'Verified']} caption="Associate work">
          {data.items.map((g, ix) => (
            <tr key={ix}>
              <td>{fmtDate(g.date)}</td><td>{g.internName || 'Unknown'}</td><td>{g.clientName}</td>
              {[g.total, g.done, g.inProgress, g.needDetails, g.waiting, g.verified].map((n, i) => (
                <td key={i} className="num">{String(n)}</td>
              ))}
            </tr>
          ))}
        </Table>
      ) : (
        <div className="empty">
          <h3>{active ? 'No work matches these filters' : 'No work recorded yet'}</h3>
          <p>{active ? 'Try a wider date range.' : 'Entries appear here as associates add applications.'}</p>
        </div>
      )}
      <Pager p={data} onPage={(p) => { setPage(p); draw(f, p); }} />
    </section>
  );
}

function secretModal(title, user, tempPassword) {
  openModal(title, (
    <div>
      <p>{`Give this temporary password to ${user.name} (${user.email}). It is shown only once and must be changed at first log-in.`}</p>
      <div className="secret">{tempPassword}</div>
      <div className="modal-actions">
        <Btn onClick={async () => {
          try { await navigator.clipboard.writeText(tempPassword); toast('Copied.'); }
          catch { toast('Select the password and copy it manually.', 'error'); }
        }}>Copy</Btn>
      </div>
    </div>
  ));
}

function openBulkImportModal(ctx) {
  openModal('Bulk Create Accounts', () => <BulkImportForm ctx={ctx} />);
}
function BulkImportForm({ ctx }) {
  const sample = 'Jane Doe, jane@example.com, user\nAlex Smith, alex@example.com, associate';
  const [box, setBox] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function onFile(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    const text = await f.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines[0] && /^name\s*,\s*e?-?mail/i.test(lines[0])) lines.shift();
    setBox(lines.join('\n'));
    toast(`Loaded ${lines.length} row(s) from ${f.name}.`);
  }

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        const lines = box.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const users = [];
        for (const line of lines) {
          const parts = line.split(',').map((s) => s.trim());
          if (parts.length < 3) {
            setErr(`Invalid line "${line}". Use: Full Name, email, role`);
            return;
          }
          const [name, email, role] = parts;
          if (name.toLowerCase() === 'name' && email.toLowerCase() === 'email') continue;
          users.push({ name, email, role: role.toLowerCase() });
        }
        if (!users.length) { setErr('Paste at least one account row.'); return; }
        setBusy(true);
        try {
          const res = await api.post('/api/lead/users/bulk', { users });
          setResult(res);
          await ctx.load(false);
        } catch (x) { setErr(x.message); }
        setBusy(false);
      }}
    >
      <p className="form-error" role="alert" hidden={!err}>{err}</p>
      <p className="small-note">Upload a .csv file or enter one account per line as: Name, email@example.com, role (user | associate | teamlead). Temporary passwords are generated automatically.</p>
      <Field label="Upload CSV file (optional)"><input type="file" accept=".csv,text/csv" onChange={onFile} /></Field>
      <Field label="Accounts list (CSV / comma-separated)">
        <textarea className="in-textarea" placeholder={sample} value={box} onChange={(e) => setBox(e.target.value)} />
      </Field>
      <div className="modal-actions"><button className="btn btn-primary" type="submit" disabled={busy}>Create Accounts</button></div>
      <div>
        {result && result.created.length ? (
          <>
            <Banner kind="ok">{`Created ${result.created.length} account(s). Save these one-time temporary passwords now:`}</Banner>
            <Table headers={['Name', 'E-mail', 'Role', 'Temporary Password']} caption="Created credentials">
              {result.created.map((x, i) => (
                <tr key={i}>
                  <td>{x.user.name}</td><td>{x.user.email}</td>
                  <td>{ROLE_LABEL[x.user.role] || x.user.role}</td>
                  <td><code>{x.tempPassword}</code></td>
                </tr>
              ))}
            </Table>
            <div className="modal-actions">
              <Btn onClick={async () => {
                const textOut = result.created.map((x) => `${x.user.name} <${x.user.email}> (${x.user.role}): ${x.tempPassword}`).join('\n');
                try { await navigator.clipboard.writeText(textOut); toast('Copied.'); }
                catch { toast('Copy failed.', 'error'); }
              }}>Copy all passwords</Btn>
            </div>
          </>
        ) : null}
        {result && result.errors.length ? (
          <Banner kind="error">{`${result.errors.length} row(s) failed: ` + result.errors.map((x) => `Row ${x.row} (${x.email}): ${x.error}`).join('; ')}</Banner>
        ) : null}
      </div>
    </form>
  );
}

function SystemCard({ sys }) {
  if (!sys) return null;
  const s = sys;
  const sheetText = s.dataSource === 'sheets'
    ? (s.sheetsStatus?.ok ? 'Connected & columns verified' : `Error: ${s.sheetsStatus?.error || 'Check configuration'}`)
    : (s.sheetsConfigured ? 'Configured (switch DATA_SOURCE=sheets)' : 'Local JSON store (Sheets not configured)');
  return (
    <section className="in-card">
      <div className="in-card-head">
        <h3><Icon name="shield" size={18} /><span>System &amp; Integration Status</span></h3>
      </div>
      <div className="tl-sys-grid">
        <div className="tl-sys-item">
          <div className="tl-sys-label">Work Data Source</div>
          <div className="tl-sys-val">{({ sheets: 'Google Sheets', mongodb: 'MongoDB', 'mongodb+sheets': 'MongoDB + Google Sheets', local: 'Local Store' })[s.dataSource] || s.dataSource}</div>
        </div>
        <div className="tl-sys-item">
          <div className="tl-sys-label">CSA Work Tracker Sheet</div>
          <div className="tl-sys-val">{sheetText}</div>
        </div>
        <div className="tl-sys-item">
          <div className="tl-sys-label">Password Reset Mail</div>
          <div className="tl-sys-val">{s.mailMode.toUpperCase()}</div>
        </div>
        <div className="tl-sys-item">
          <div className="tl-sys-label">App Timezone</div>
          <div className="tl-sys-val">{s.timezone}</div>
        </div>
      </div>
      {(s.warnings || []).map((w, i) => <Banner key={i} kind="error">{w}</Banner>)}
    </section>
  );
}

function AccountsView(ctx) {
  const { ov, load } = ctx;
  const [form, setForm] = useState({ name: '', email: '', role: 'client', pw: '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const all = [...ov.teamLeads, ...ov.interns, ...ov.clients];
  const me = ov.lead;
  return (
    <div className="tl-stack">
      <SystemCard sys={ctx.sys} />
      <section className="in-card">
        <div className="in-card-head">
          <h3><Icon name="plus" size={18} /><span>Create an Account</span></h3>
          <Btn small onClick={() => openBulkImportModal(ctx)}>Bulk Import Accounts</Btn>
        </div>
        <p className="small-note tl-subnote">There is no public sign-up. Every account is created here.</p>
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault(); setErr('');
            try {
              const r = await api.post('/api/lead/users', {
                name: form.name, email: form.email, role: form.role, password: form.pw || undefined,
              });
              secretModal('Account created', r.user, r.tempPassword || form.pw);
              setForm({ name: '', email: '', role: 'client', pw: '' });
              await load(false);
            } catch (x) { setErr(x.message); }
          }}
        >
          <p className="form-error" role="alert" hidden={!err}>{err}</p>
          <div className="form-grid">
            <Field label="Full name"><input type="text" maxLength="100" required autoComplete="off" value={form.name} onChange={set('name')} /></Field>
            <Field label="E-mail"><input type="email" required autoComplete="off" value={form.email} onChange={set('email')} /></Field>
            <Field label="Role"><Select options={[['client', 'User'], ['intern', 'Associate'], ['teamlead', 'Manager']]} value={form.role} onChange={set('role')} /></Field>
            <Field label="Temporary password (optional)" hint="Min. 10 characters with a letter and a number.">
              <input type="text" autoComplete="off" placeholder="Leave blank to generate one" value={form.pw} onChange={set('pw')} />
            </Field>
          </div>
          <div className="modal-actions"><button className="btn btn-primary" type="submit">Create account</button></div>
        </form>
      </section>
      <section className="in-card">
        <div className="in-card-head">
          <h3><Icon name="shield" size={18} /><span>{`All Accounts (${all.length})`}</span></h3>
        </div>
        <Table headers={['Name', 'E-mail', 'Role', 'User ID', 'Status', '']} caption="Accounts">
          {all.map((u) => (
            <tr key={u.id}>
              <td><strong>{u.name}</strong></td>
              <td>{u.email}</td>
              <td><span className={`pill ${ROLE_PILL[u.role] || 'pill-grey'}`}>{ROLE_LABEL[u.role]}</span></td>
              <td><code className="small-note">{u.id}</code></td>
              <td><span className={`pill ${u.active ? 'pill-green' : 'pill-grey'}`}>{u.active ? 'Active' : 'Inactive'}</span></td>
              <td>
                <div className="actions">
                  <Btn
                    small
                    onClick={async () => {
                      if (!window.confirm(`Reset the password for ${u.name}? They will be signed out everywhere.`)) return;
                      try {
                        const r = await api.post(`/api/lead/users/${encodeURIComponent(u.id)}/reset-password`);
                        secretModal('Password reset', r.user, r.tempPassword);
                      } catch (x) { toast(x.message, 'error'); }
                    }}
                  >Reset password</Btn>
                  {u.id === me.id ? null : (
                    <Btn
                      small kind={u.active ? 'danger' : 'secondary'}
                      onClick={async () => {
                        if (u.active && !window.confirm(`Deactivate ${u.name}? They will be signed out and unable to log in.`)) return;
                        try {
                          await api.patch(`/api/lead/users/${encodeURIComponent(u.id)}`, { active: !u.active });
                          toast('Account updated.'); await load(false);
                        } catch (x) { toast(x.message, 'error'); }
                      }}
                    >{u.active ? 'Deactivate' : 'Reactivate'}</Btn>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}
