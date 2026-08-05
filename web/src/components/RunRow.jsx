import { useState } from 'preact/hooks';
import { post } from '../lib/api.js';

export function RunRow({ wt }) {
  const [selected, setSelected] = useState(null);
  if (!wt.scripts || wt.scripts.length === 0) return null;

  const run = wt.running;
  if (run && run.status === 'running') {
    return (
      <div class="run-row">
        <span class="run-dot"></span>
        <span class="run-script">{run.script}</span>
        <a class="run-port" href={run.url} target="_blank" rel="noopener" title={`Open ${run.url}`}>
          localhost:{run.port} ↗
        </a>
        <button
          class="btn btn-sm btn-danger"
          onClick={() => post('/api/worktree/stop', { name: wt.name }).catch((e) => alert('Stop failed: ' + e.message))}
        >
          Stop
        </button>
      </div>
    );
  }

  const exited = run && run.status === 'exited';
  const script = selected || wt.scripts[0];
  const label = wt.scripts.length === 1 ? `▶ Start (${wt.scripts[0]})` : '▶ Start';
  const start = () =>
    post('/api/worktree/start', { name: wt.name, script }).catch((e) => alert('Start failed: ' + e.message));

  return (
    <div class="run-row">
      {exited && <span class="run-exited" title={`exited with code ${run.exitCode}`}>stopped</span>}
      {wt.scripts.length > 1 && (
        <select class="run-select" value={script} onChange={(e) => setSelected(e.currentTarget.value)}>
          {wt.scripts.map((s) => <option value={s} key={s}>{s}</option>)}
        </select>
      )}
      <button class="btn btn-sm" onClick={start}>{label}</button>
      {wt.defaultPort != null && <span class="run-hint">:{wt.defaultPort}</span>}
    </div>
  );
}
