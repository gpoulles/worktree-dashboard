export function Header({ cfg, connected, onNew }) {
  return (
    <header class="header">
      <div class="header-left">
        {cfg.logo && <img class="header-logo" src={cfg.logo} alt="Logo" />}
        <span class="header-title">{cfg.title || 'Worktree Dashboard'}</span>
      </div>
      <div class="header-right">
        {cfg.version && <span class="version-badge">v{cfg.version}</span>}
        <button class="btn" onClick={onNew}>+ New worktree</button>
        <div class="pulse-wrap">
          <div class={'pulse' + (connected ? '' : ' disconnected')}></div>
          <span>{connected ? 'Live' : 'Disconnected'}</span>
        </div>
      </div>
    </header>
  );
}
