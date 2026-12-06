import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppContext, type Route } from './context';
import { NAV } from './nav';
import { Icon } from './components/Icons';
import { initDatabase, dueTopics, sweepMissedTasks, allSessions } from './db/api';
import Dashboard from './pages/Dashboard';
import Syllabus from './pages/Syllabus';
import Practice from './pages/Practice';
import Swot from './pages/Swot';
import StudyMode from './pages/StudyMode';
import Mentor from './pages/Mentor';
import Settings from './pages/Settings';

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  const found = NAV.find((r) => r.id === raw) ?? (raw === 'settings' ? { id: 'settings' as Route } : undefined);
  return found ? found.id : 'dashboard';
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState<Route>(parseHash());
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    initDatabase()
      .then(() => {
        sweepMissedTasks();
        if (!cancelled) setReady(true);
      })
      .catch((err: unknown) => {
        console.error(err);
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 2600);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  const navigate = useCallback((next: Route) => {
    window.location.hash = `#/${next}`;
    setRoute(next);
  }, []);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((message: string) => setToastMessage(message), []);

  const ctx = useMemo(() => ({ version, refresh, toast, navigate }), [version, refresh, toast, navigate]);

  const dueCount = useMemo(() => (ready ? dueTopics().length : 0), [ready, version]);
  const activeSession = useMemo(
    () => (ready ? allSessions().find((s) => s.endedAt === null) : undefined),
    [ready, version],
  );

  if (error) {
    return (
      <div className="main">
        <h1>LockIn could not start</h1>
        <p className="muted">The local database failed to initialise.</p>
        <div className="alert">{error}</div>
        <p className="small dim" style={{ marginTop: 14 }}>
          If this is a fresh checkout, run <code>npm install</code> and reload. If the stored database is corrupted, clear
          site data for this origin, or open Settings → Reset.
        </p>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="main">
        <p className="muted">Starting local SQLite database…</p>
      </div>
    );
  }

  // Practice runs as a full-width CBT screen with its own top bar, like a real
  // exam interface: no app chrome competing with the paper.
  const full = route === 'practice';

  return (
    <AppContext.Provider value={ctx}>
      <div className={`shell${full ? ' full' : ''}`}>
        {!full && (
          <aside className="sidebar">
            <div className="brand">
              <div className="brand-mark">
                <Icon name="lock" size={17} />
              </div>
              <div className="brand-name">LockIn</div>
            </div>

            {NAV.map((item) => (
              <button
                key={item.id}
                className={`nav-item${route === item.id ? ' active' : ''}`}
                onClick={() => navigate(item.id)}
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {item.id === 'syllabus' && dueCount > 0 && <span className="nav-badge">{dueCount}</span>}
                {item.id === 'focus' && activeSession && <span className="nav-badge">live</span>}
              </button>
            ))}

            <div className="sidebar-foot">
              <button
                className={`nav-item${route === 'settings' ? ' active' : ''}`}
                onClick={() => navigate('settings')}
              >
                <Icon name="settings" />
                <span>Settings</span>
              </button>
            </div>
          </aside>
        )}

        <main className={`main${full ? ' wide' : ''}`}>
          {route === 'dashboard' && <Dashboard />}
          {route === 'syllabus' && <Syllabus />}
          {route === 'practice' && <Practice />}
          {route === 'swot' && <Swot />}
          {route === 'focus' && <StudyMode />}
          {route === 'mentor' && <Mentor />}
          {route === 'settings' && <Settings />}
        </main>
      </div>
      {toastMessage && <div className="toast">{toastMessage}</div>}
    </AppContext.Provider>
  );
}
