import { useState, useEffect } from 'preact/hooks';
import { post } from '../lib/api.js';
import { RunRow } from './RunRow.jsx';
import { AZURE_ICON } from '../lib/azure.js';

const statusLabels = {
  working: 'Working',
  thinking: 'Thinking',
  waiting: 'Waiting',
  done: 'Done',
  idle: 'Idle',
  'no session': 'No session',
};

export function Card({ wt, onHide }) {
  // Remove state machine: idle → confirm → removing → (slide out | error).
  // Local component state, so an SSE re-render can't clobber an in-flight step.
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [entering, setEntering] = useState(true);
  const [leaving, setLeaving] = useState(false);

  // Play the entrance transition once: mount hidden, then release next frame.
  useEffect(() => {
    let raf2;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setEntering(false));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, []);

  const doRemove = async () => {
    setPhase('removing');
    setError(null);
    try {
      await post('/api/worktree/remove', { name: wt.name });
      // Gone server-side — slide out now instead of waiting for the next tick.
      setLeaving(true);
      setTimeout(() => onHide(wt.name), 450);
    } catch (e) {
      setPhase('error');
      setError(e.message || 'Remove failed');
    }
  };

  const statusKey = (wt.status || 'no session').replace(/\s+/g, '-');
  const cls = ['card', `status-${statusKey}`];
  if (entering) cls.push('card-entering');
  if (leaving) cls.push('card-exiting');
  if (phase === 'removing') cls.push('card-removing');

  return (
    <div class={cls.join(' ')} data-name={wt.name}>
      <div class="card-top-border"></div>
      <div class="card-body">
        <CardBody wt={wt} />
      </div>
      <RunRow wt={wt} />
      <div class="card-footer">
        <Footer
          wt={wt}
          phase={phase}
          error={error}
          onConfirm={() => { setPhase('confirm'); setError(null); }}
          onCancel={() => setPhase('idle')}
          onDismiss={() => setPhase('idle')}
          onRemove={doRemove}
        />
      </div>
    </div>
  );
}

function CardBody({ wt }) {
  const badgeKey = wt.status === 'no session' ? 'no-session' : (wt.status || 'idle');
  const label = statusLabels[wt.status] || wt.status;
  const lp = wt.lastPrompt;

  return (
    <>
      <div class="card-header">
        <span class="card-name">
          {wt.name}
          {wt.isMain && <> <span class="main-badge">main</span></>}
        </span>
        <span class={`status-badge badge-${badgeKey}`}>{label}</span>
      </div>
      {wt.branch && <div><span class="branch-pill">{wt.branch}</span></div>}
      {wt.azure && <AzurePill a={wt.azure} />}
      {lp && lp.text && <LastPrompt lp={lp} />}
      <div class="card-path">{wt.path}</div>
      <div class="card-meta">
        {wt.lastActivity && <div class="card-meta-item">⏱ {wt.lastActivity}</div>}
        {wt.lastTool && <div class="card-meta-item">🔧 {wt.lastTool}</div>}
        {wt.sessionDuration && <div class="card-meta-item">⌚ {wt.sessionDuration}</div>}
        {wt.tokenCount ? <div class="card-meta-item">~{(wt.tokenCount / 1000).toFixed(1)}k tokens</div> : null}
      </div>
      <div class="card-meta-item" style="gap:6px">
        <span class="section-label">File</span>
        {wt.lastFile ? (
          <a
            class="file-link"
            href="#"
            title={wt.lastFile}
            onClick={(e) => {
              e.preventDefault();
              post('/api/open-file', { path: wt.lastFile, line: wt.lastLine || null }).catch(console.error);
            }}
          >
            {wt.lastFile.split('/').pop()}{wt.lastLine ? ':' + wt.lastLine : ''}
          </a>
        ) : (
          <span style="color:var(--muted)">—</span>
        )}
      </div>
      {wt.lastMessage && <div class="card-message">"{wt.lastMessage}"</div>}
      {wt.changedFiles && wt.changedFiles.length > 0 && (
        <div class="changed-files">
          {wt.changedFiles.map((f) => <FilePill key={f} f={f} />)}
        </div>
      )}
      {wt.commits && wt.commits.length > 0 && (
        <>
          <div class="card-meta-item" style="gap:6px"><span class="section-label">Commits</span></div>
          <div class="commits">
            {wt.commits.map((c) => <CommitRow key={c.hash} c={c} />)}
          </div>
        </>
      )}
    </>
  );
}

function Footer({ wt, phase, error, onConfirm, onCancel, onDismiss, onRemove }) {
  if (phase === 'removing') {
    return (
      <div class="confirm-remove removing" role="status" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <span>Removing <strong>{wt.name}</strong>…</span>
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <div class="confirm-remove error-state">
        <span class="remove-error">⚠ {error}</span>
        <button class="btn btn-sm" onClick={onDismiss}>Dismiss</button>
        <button class="btn btn-sm btn-danger" onClick={onRemove}>Retry</button>
      </div>
    );
  }
  if (phase === 'confirm') {
    return (
      <div class="confirm-remove">
        <span>Remove <strong>{wt.name}</strong>?</span>
        <button class="btn btn-sm" onClick={onCancel}>Cancel</button>
        <button class="btn btn-sm btn-danger" onClick={onRemove}>Remove</button>
      </div>
    );
  }
  return (
    <>
      <button
        class="btn btn-sm"
        onClick={() => post('/api/open', { path: wt.path }).catch(console.error)}
      >
        Open in VS Code
      </button>
      {!wt.isMain && <button class="btn btn-sm btn-danger" onClick={onConfirm}>Remove</button>}
    </>
  );
}

// A clickable pill showing the attached Azure work item / PR, so worktrees are
// easy to tell apart at a glance. Opens the ADO link in a new tab.
function AzurePill({ a }) {
  const icon = AZURE_ICON[a.type] || AZURE_ICON.link;
  const kind = a.type === 'pullrequest' ? 'PR' : a.type === 'workitem' ? 'WI' : '';
  const parts = [];
  if (kind && a.id) parts.push(`${kind} #${a.id}`);
  if (a.title) parts.push(a.title);
  const text = parts.join(' · ') || 'Azure link';
  return (
    <div>
      <a class="azure-pill" href={a.url} target="_blank" rel="noopener" title={a.url}>{icon} {text}</a>
    </div>
  );
}

function LastPrompt({ lp }) {
  return (
    <div class={'last-prompt' + (lp.working ? ' last-prompt-active' : '')}>
      <div class="last-prompt-head">
        <span class="section-label last-prompt-label">{lp.working ? 'Working on' : 'Last prompt'}</span>
        {lp.at && <span class="last-prompt-at">{lp.at}</span>}
      </div>
      <div class="last-prompt-summary">{lp.text}</div>
      {lp.files && lp.files.length > 0 && (
        <div class="changed-files">{lp.files.map((f) => <FilePill key={f} f={f} />)}</div>
      )}
    </div>
  );
}

function FilePill({ f }) {
  return <span class="file-pill" title={f}>{f.split('/').pop()}</span>;
}

function CommitRow({ c }) {
  return (
    <div class="commit-row" title={`${c.subject} — ${c.author || ''}`}>
      <span class="commit-hash">{c.hash}</span>
      <span class="commit-subject">{c.subject}</span>
      <span class="commit-date">{c.relativeDate || ''}</span>
    </div>
  );
}
