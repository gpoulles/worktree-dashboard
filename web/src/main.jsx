import { render } from 'preact';
import { App } from './App.jsx';
import './dashboard.css';

// The server injects window.__CONFIG__ (an inline classic <script>) before this
// deferred module runs, so it's always available by the time we render.
const cfg = window.__CONFIG__ || {};
document.title = cfg.title || 'Worktree Dashboard';

render(<App cfg={cfg} />, document.getElementById('app'));
