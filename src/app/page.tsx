'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity as ActivityIcon,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FileText,
  History,
  Inbox,
  Layers2,
  Link2,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Paperclip,
  PenLine,
  Send,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import {
  defaults,
  generalOutreach,
  coldRoleIdeas,
  emptyFields,
  labels,
  render,
  validateDraft,
  type Fields,
  type Kind,
  type Snapshot,
  type Template,
} from '../lib/templates';
import { Selector, Editor, TemplateInputs } from '../components/Editor';
import { Preview } from '../components/Preview';
import { Review, type Reviewed } from '../components/Review';

const nav = [
  { name: 'Compose', icon: PenLine },
  { name: 'Templates', icon: Layers2 },
  { name: 'Activity', icon: History },
  { name: 'Settings', icon: Settings2 },
] as const;
type View = (typeof nav)[number]['name'];
const titles = {
  Compose: 'Compose outreach',
  Templates: 'Email templates',
  Activity: 'Outreach activity',
  Settings: 'Workspace settings',
};
const subtitles = {
  Compose: 'Personalize an email and review it before sending.',
  Templates: 'Manage the starting point for each outreach email.',
  Activity: 'Review sending attempts and Gmail confirmations.',
  Settings: 'Manage your sending account and private résumé.',
};
const initial: Snapshot = {
  identity: null,
  defaults,
  profile: { name: '' },
  maxPdf: 8 * 1048576,
  account: null,
  configured: false,
  templates: defaults,
  resume: null,
  history: [],
};
type Notice = { text: string; error: boolean };
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch('/api/' + path, {
    ...init,
    cache: 'no-store',
    headers: { 'x-applyflow': 'workspace', ...init.headers },
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed. Try again.');
  return data;
}
function post<T>(path: string, value: unknown = {}) {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
}

export default function Workspace() {
  const [screen, setScreen] = useState<View>('Compose');
  const [snap, setSnap] = useState(initial),
    [ready, setReady] = useState(false);
  const [kind, setKind] = useState<Kind>('cold'),
    [fields, setFields] = useState<Fields>({
      ...emptyFields,
      role: generalOutreach,
    });
  const [overrides, setOverrides] = useState<Partial<Record<Kind, Template>>>(
      {},
    ),
    [editing, setEditing] = useState(false);
  const [applied, setApplied] = useState(false),
    [notice, setNotice] = useState<Notice | null>(null);
  const [review, setReview] = useState<Reviewed | null>(null),
    [busy, setBusy] = useState(false);
  const working = useRef(false);
  const upload = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async () => {
    const data = await request<Snapshot>('session');
    setSnap({ ...initial, ...data });
    setReady(true);
  }, []);
  const fail = useCallback(
    (e: unknown) =>
      setNotice({
        text:
          e instanceof Error ? e.message : 'Unable to complete the request.',
        error: true,
      }),
    [],
  );
  useEffect(() => {
    let ignore = false;
    request<Snapshot>('session')
      .then((data) => {
        if (ignore) return;
        setSnap({ ...initial, ...data });
        setReady(true);
        const message = new URLSearchParams(window.location.search).get(
          'connection',
        );
        if (message) {
          setScreen(message === 'Signed in.' ? 'Compose' : 'Settings');
          setNotice({
            text: message,
            error: !['Signed in.', 'Gmail connected.'].includes(message),
          });
          window.history.replaceState({}, '', window.location.pathname);
          try {
            const saved = sessionStorage.getItem('applyflow-connect-draft');
            if (saved && data.identity && message !== 'Signed in.') {
              const d = JSON.parse(saved);
              if (d.identity !== data.identity) throw new Error();
              setFields(d.fields);
              setKind(d.kind);
              setOverrides(d.overrides);
              setApplied(d.applied);
            }
            sessionStorage.removeItem('applyflow-connect-draft');
          } catch {
            /* Draft recovery is optional in browsers with storage disabled. */
          }
        }
      })
      .catch((e) => {
        if (!ignore) fail(e);
      });
    return () => {
      ignore = true;
    };
  }, [fail]);
  async function act(f: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await f();
    } catch (e) {
      fail(e);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  function navigate(view: View) {
    setScreen(view);
    setNotice(null);
  }
  function selectKind(next: Kind) {
    if (next !== kind) {
      setFields((current) => ({
        ...current,
        role:
          next === 'followup' && current.role === generalOutreach
            ? ''
            : next === 'cold' && !current.role.trim()
              ? generalOutreach
              : current.role,
      }));
      setApplied(false);
    }
    setKind(next);
    setEditing(false);
    setNotice(null);
  }
  const template = overrides[kind] || snap.templates[kind];
  const message = render(template, fields, kind, snap.profile);
  async function startReview() {
    await act(async () => {
      const draft = {
        ...validateDraft({ ...fields, kind, ...message, applied }),
        applied,
      };
      const result = await post<{ id: string; attachment: string }>(
        'review',
        draft,
      );
      setReview({ ...result, draft });
    });
  }
  function confirm() {
    if (!review) return;
    void act(async () => {
      let result: { gmailId: string };
      try {
        result = await post('send', {
          ...review.draft,
          confirmed: true,
          reviewId: review.id,
        });
      } catch (e) {
        setReview(null);
        await refresh().catch(() => {});
        throw e;
      }
      setReview(null);
      setFields({
        ...emptyFields,
        role: kind === 'cold' ? generalOutreach : '',
      });
      setOverrides({});
      setApplied(false);
      setEditing(false);
      setNotice({
        text: 'Gmail confirmed your send to ' + review.draft.recipient + '.',
        error: false,
      });
      try {
        await refresh();
      } catch {
        setNotice({
          text:
            'Gmail confirmed message ' +
            result.gmailId +
            '. Reload to refresh Activity.',
          error: false,
        });
      }
    });
  }
  function connect() {
    void act(async () => {
      const { url } = await post<{ url: string }>('auth/google');
      try {
        sessionStorage.setItem(
          'applyflow-connect-draft',
          JSON.stringify({
            identity: snap.identity,
            fields,
            kind,
            overrides,
            applied,
          }),
        );
      } catch {}
      window.location.assign(url);
    });
  }
  function replace() {
    if (!snap.identity) {
      navigate('Settings');
      setNotice({
        text: 'Connect Gmail to manage your private résumé.',
        error: false,
      });
    } else upload.current?.click();
  }
  function field(
    key: keyof Fields,
    title: string,
    hint: string,
    required = false,
    type = 'text',
  ) {
    return (
      <label>
        {title}
        {required && <span className="required"> *</span>}
        <input
          type={type}
          required={required}
          list={
            key === 'role' && kind === 'cold' ? 'cold-role-ideas' : undefined
          }
          maxLength={
            key === 'recipient'
              ? 254
              : key === 'role' && kind === 'cold'
                ? 200
                : 120
          }
          value={fields[key]}
          placeholder={hint}
          onChange={(e) => {
            setFields({ ...fields, [key]: e.target.value });
            if (
              key === 'role' ||
              key === 'company' ||
              key === 'recipient' ||
              key === 'date'
            )
              setApplied(false);
          }}
        />
      </label>
    );
  }
  function attachment() {
    return (
      <div className="attachment">
        <span className="pdf-mark">
          <FileText size={19} />
        </span>
        <div>
          <strong>
            {snap.resume || (ready ? 'No résumé attached' : 'Loading résumé…')}
          </strong>
          <small>Private PDF attachment</small>
        </div>
        <button
          className="text-btn"
          type="button"
          onClick={replace}
          disabled={!ready || busy}
        >
          {snap.resume ? 'Replace' : 'Upload'}
        </button>
      </div>
    );
  }
  if (!ready || !snap.identity) {
    return (
      <main className="signin-page">
        <section className="signin-card">
          <div className="brand">
            <span>
              <Send size={21} />
            </span>
            ApplyFlow
          </div>
          <h1>Sign in to ApplyFlow</h1>
          <p>
            Prepare outreach emails, review your résumé attachment, and track
            messages in your own workspace.
          </p>
          {notice && (
            <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>
          )}
          {ready && !snap.configured && (
            <p role="status">Google sign-in is awaiting configuration.</p>
          )}
          <button
            className="primary"
            disabled={busy || !ready || !snap.configured}
            onClick={() =>
              void act(async () => {
                const r = await post<{ url: string }>('auth/login');
                window.location.assign(r.url);
              })
            }
          >
            {!ready
              ? 'Loading…'
              : busy
                ? 'Connecting…'
                : 'Continue with Google'}{' '}
            <ArrowRight size={16} />
          </button>
          <small>
            Your first sign-in creates your workspace. Connect Gmail separately
            when you want to send.
          </small>
        </section>
      </main>
    );
  }
  return (
    <div className="workspace">
      <a className="skip" href="#main">
        Skip to workspace
      </a>
      <aside>
        <div className="brand">
          <span>
            <Send size={21} />
          </span>
          ApplyFlow
        </div>
        <nav aria-label="Workspace">
          {nav.map(({ name, icon: Icon }) => (
            <button
              disabled={busy}
              key={name}
              aria-current={screen === name ? 'page' : undefined}
              onClick={() => navigate(name)}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
        </nav>
        <div className="profile">
          <span className="avatar">
            {snap.profile.name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <strong>{snap.profile.name}</strong>
            <small>Personal workspace</small>
          </div>
        </div>
      </aside>
      <main id="main">
        <header className="top">
          <div>
            <BookOpen size={16} /> Workspace <ChevronRight size={13} />
            <b>{screen}</b>
          </div>
          <button className="connection" onClick={() => navigate('Settings')}>
            <i className={snap.account ? 'connected' : ''} />
            {ready
              ? snap.account
                ? 'Gmail connected'
                : 'Gmail disconnected'
              : 'Loading workspace'}
          </button>
        </header>
        <div className="content">
          <div className="heading">
            <h1>{titles[screen]}</h1>
            <p>{subtitles[screen]}</p>
          </div>
          {notice && (
            <div
              className={'notice ' + (notice.error ? 'error' : '')}
              role={notice.error ? 'alert' : 'status'}
            >
              {notice.error ? (
                <CircleAlert size={17} />
              ) : (
                <CircleCheck size={17} />
              )}
              <span>{notice.text}</span>
              {!ready && (
                <button onClick={() => void act(refresh)}>Retry</button>
              )}
            </div>
          )}
          <input
            ref={upload}
            type="file"
            hidden
            accept="application/pdf,.pdf"
            aria-label="Upload private PDF"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              void act(async () => {
                if (f.size > snap.maxPdf)
                  throw new Error(
                    'Choose a PDF of ' + snap.maxPdf / 1048576 + ' MB or less.',
                  );
                await request('resume', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/pdf',
                    'x-file-name': f.name.replace(/[^a-zA-Z0-9_. -]/g, '_'),
                  },
                  body: f,
                });
                await refresh();
                setNotice({ text: 'Private résumé updated.', error: false });
              });
            }}
          />
          {screen === 'Compose' && (
            <>
              <Selector kind={kind} onChange={selectKind} />
              <div className="compose-grid">
                <form
                  className="panel compose-panel"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void startReview();
                  }}
                >
                  <div className="panel-title">
                    <SlidersHorizontal />
                    <h2>Outreach details</h2>
                  </div>
                  <div className="form-body">
                    {field(
                      'recipient',
                      'Recipient email',
                      'name@company.com',
                      true,
                      'email',
                    )}
                    {field(
                      'role',
                      kind === 'cold'
                        ? 'Job profile / roles of interest'
                        : 'Job profile / role',
                      kind === 'cold'
                        ? 'e.g. Data Science, Python Backend Engineer'
                        : 'e.g. Data Analyst Intern',
                      true,
                    )}
                    {kind === 'cold' && (
                      <datalist id="cold-role-ideas">
                        {coldRoleIdeas.map((role) => (
                          <option key={role} value={role} />
                        ))}
                      </datalist>
                    )}
                    <div className="pair">
                      {field('name', 'Recipient name', 'e.g. Taylor')}
                      {field('company', 'Company', 'e.g. Acme')}
                    </div>
                    {kind === 'followup' && (
                      <>
                        {field('date', 'Application date', '', false, 'date')}
                      </>
                    )}
                    <label>
                      Personal note <em>Optional</em>
                      <textarea
                        rows={3}
                        maxLength={1000}
                        placeholder="Add a detail you want to include…"
                        value={fields.note}
                        onChange={(e) =>
                          setFields({ ...fields, note: e.target.value })
                        }
                      />
                    </label>
                    {kind === 'followup' && (
                      <label className="check">
                        <input
                          type="checkbox"
                          required
                          checked={applied}
                          onChange={(e) => setApplied(e.target.checked)}
                        />{' '}
                        I have already applied for this role.
                      </label>
                    )}
                    {attachment()}
                    {editing && (
                      <div className="draft-edit">
                        <h3>Edit this draft</h3>
                        <TemplateInputs
                          value={template}
                          change={(v) =>
                            setOverrides({ ...overrides, [kind]: v })
                          }
                        />
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => {
                            setOverrides({ ...overrides, [kind]: undefined });
                            setEditing(false);
                          }}
                        >
                          Use saved template
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="form-footer">
                    <button className="primary wide" disabled={busy || !ready}>
                      {busy ? <LoaderCircle size={16} /> : <Send size={16} />}
                      Review email <ArrowRight size={16} />
                    </button>
                    {!snap.account && ready && (
                      <button
                        type="button"
                        className="info-link"
                        onClick={() => navigate('Settings')}
                      >
                        <Link2 size={13} /> Connect Gmail to send{' '}
                        <ArrowUpRight size={12} />
                      </button>
                    )}
                  </div>
                </form>
                <Preview
                  message={message}
                  to={fields.recipient}
                  sender={snap.profile.name}
                  from={snap.account}
                  file={snap.resume}
                  editing={editing}
                  onEdit={() => setEditing(!editing)}
                />
              </div>
            </>
          )}
          {screen === 'Templates' && (
            <div className="narrow">
              <Selector kind={kind} onChange={selectKind} />
              {ready && (
                <Editor
                  key={kind}
                  kind={kind}
                  original={snap.defaults[kind]}
                  saved={snap.templates[kind]}
                  busy={busy}
                  save={(t) =>
                    void act(async () => {
                      await post('templates', { kind, ...t });
                      await refresh();
                      setNotice({
                        text: labels[kind] + ' template saved.',
                        error: false,
                      });
                    })
                  }
                />
              )}
            </div>
          )}
          {screen === 'Activity' && (
            <section className="panel">
              <div className="panel-title">
                <ActivityIcon />
                <h2>Sending history</h2>
                <button
                  className="text-btn"
                  disabled={busy}
                  onClick={() => void act(refresh)}
                >
                  Refresh
                </button>
              </div>
              {snap.history.length ? (
                <ul className="history">
                  {snap.history.map((h) => (
                    <li key={h.id}>
                      <div>
                        <strong>
                          {h.role}
                          {h.company ? ' at ' + h.company : ''}
                        </strong>
                        <p>
                          {h.recipient} · {labels[h.kind]}
                        </p>
                        <small>
                          {new Date(h.at).toLocaleString()}
                          {h.gmailId ? ' · Gmail ID ' + h.gmailId : ''}
                        </small>
                      </div>
                      <span className={'status ' + h.status}>
                        {
                          {
                            sent: 'Sent',
                            failed: 'Failed',
                            pending: 'Sending',
                            uncertain: 'Unconfirmed',
                          }[h.status]
                        }
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty">
                  <Inbox size={30} />
                  <h3>
                    {snap.account ? 'No sends yet' : 'Connect to view activity'}
                  </h3>
                  <p>
                    {snap.account
                      ? 'Your first confirmed email will appear here.'
                      : 'Sign in with your configured Gmail account to view your sending history.'}
                  </p>
                  <button
                    className="secondary"
                    onClick={() =>
                      navigate(snap.account ? 'Compose' : 'Settings')
                    }
                  >
                    {snap.account ? 'Compose an email' : 'Open settings'}
                    <ArrowRight size={15} />
                  </button>
                </div>
              )}
            </section>
          )}
          {screen === 'Settings' && (
            <div className="narrow stack">
              <section className="panel">
                <div className="panel-title">
                  <LockKeyhole />
                  <h2>Signed-in account</h2>
                </div>
                <div className="settings-body">
                  <p>{snap.identity}</p>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await post('auth/signout');
                        sessionStorage.removeItem('applyflow-connect-draft');
                        window.location.replace('/');
                      })
                    }
                  >
                    Sign out
                  </button>
                </div>
              </section>
              <section className="panel">
                <div className="panel-title">
                  <Mail />
                  <h2>Sending account</h2>
                </div>
                <div className="settings-body">
                  <h3>{snap.account || 'Connect Gmail'}</h3>
                  <p>
                    {snap.account
                      ? 'Emails are sent from this account after you confirm.'
                      : snap.configured
                        ? 'Authorize ApplyFlow to send individual emails from your account.'
                        : 'Add your Google OAuth credentials, owner email and encryption key to .env.local, then restart the app. See README.md for setup.'}
                  </p>
                  {snap.account ? (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          const r = await post<{ revoked: boolean }>(
                            'auth/logout',
                          );
                          await refresh();
                          setNotice({
                            text: r.revoked
                              ? 'Gmail disconnected.'
                              : 'Disconnected locally. Check third-party access in your Google account to revoke the grant.',
                            error: !r.revoked,
                          });
                        })
                      }
                    >
                      Disconnect Gmail
                    </button>
                  ) : (
                    <button
                      className="primary"
                      disabled={busy || !ready || !snap.configured}
                      onClick={connect}
                    >
                      <Link2 size={16} />
                      Connect Gmail
                    </button>
                  )}
                </div>
              </section>
              <section className="panel">
                <div className="panel-title">
                  <Paperclip />
                  <h2>Résumé attachment</h2>
                </div>
                <div className="settings-body">
                  {attachment()}
                  {snap.resume && (
                    <a
                      className="info-link"
                      href="/api/resume"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Preview private PDF <ArrowUpRight size={13} />
                    </a>
                  )}
                  <p>
                    <LockKeyhole size={14} /> Private to your workspace. Maximum
                    PDF size is {snap.maxPdf / 1048576} MB.
                  </p>
                </div>
              </section>
            </div>
          )}
        </div>
      </main>
      {review && (
        <Review
          review={review}
          from={snap.account!}
          busy={busy}
          close={() => setReview(null)}
          confirm={confirm}
        />
      )}
    </div>
  );
}
