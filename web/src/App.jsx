import { useState, useEffect, useRef } from 'preact/hooks';
import { Header } from './components/Header.jsx';
import { Summary } from './components/Summary.jsx';
import { Grid } from './components/Grid.jsx';
import { CreateModal } from './components/CreateModal.jsx';

export function App({ cfg }) {
  const [worktrees, setWorktrees] = useState([]);
  const [connected, setConnected] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  // Names whose remove succeeded locally: hidden immediately (so the card slides
  // out) until the server's next SSE tick drops them from the payload. Preact's
  // keyed rendering keeps every other card's in-flight state intact across ticks,
  // which is the reconciliation the old vanilla build did by hand.
  const [hidden, setHidden] = useState(() => new Set());
  const prevStatuses = useRef({});

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    let es;
    let retry;
    const connect = () => {
      es = new EventSource('/events');
      es.addEventListener('worktrees', (e) => {
        const data = JSON.parse(e.data);
        for (const wt of data) {
          const prev = prevStatuses.current[wt.name];
          if (wt.status === 'waiting' && prev && prev !== 'waiting') notify(wt.name);
        }
        prevStatuses.current = Object.fromEntries(data.map((wt) => [wt.name, wt.status]));
        setWorktrees(data);
      });
      es.onopen = () => setConnected(true);
      es.onerror = () => {
        setConnected(false);
        es.close();
        retry = setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      if (es) es.close();
      clearTimeout(retry);
    };
  }, []);

  // Once a hidden worktree has actually left the data, stop tracking it.
  useEffect(() => {
    setHidden((prev) => {
      if (prev.size === 0) return prev;
      const names = new Set(worktrees.map((w) => w.name));
      let changed = false;
      const next = new Set();
      for (const n of prev) {
        if (names.has(n)) next.add(n);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [worktrees]);

  const visible = worktrees.filter((w) => !hidden.has(w.name));
  const hide = (name) => setHidden((prev) => new Set(prev).add(name));

  return (
    <>
      <Header cfg={cfg} connected={connected} onNew={() => setModalOpen(true)} />
      <Summary worktrees={visible} />
      <Grid worktrees={visible} onHide={hide} />
      {modalOpen && <CreateModal cfg={cfg} onClose={() => setModalOpen(false)} />}
    </>
  );
}

function notify(name) {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(name + ' is waiting', {
      body: 'The Claude agent has a question for you.',
    });
  }
}
