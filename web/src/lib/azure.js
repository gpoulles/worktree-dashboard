export const AZURE_ICON = { pullrequest: '🔀', workitem: '🐛', link: '🔗' };

// Client-side mirror of the server's parseAzureLink — just enough to drive the
// modal preview and name auto-fill. The server re-validates authoritatively.
export function parseAzure(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (u.hostname.toLowerCase() !== 'dev.azure.com') return null;
  const rest = u.pathname.split('/').filter(Boolean).slice(1);
  const pr = rest.indexOf('pullrequest');
  if (pr !== -1 && /^\d+$/.test(rest[pr + 1] || '')) return { type: 'pullrequest', id: rest[pr + 1] };
  const wi = rest.indexOf('_workitems');
  if (wi !== -1 && /^\d+$/.test(rest[wi + 2] || '')) return { type: 'workitem', id: rest[wi + 2] };
  return { type: 'link', id: null };
}

// Slugify a free-form title into a filesystem/git-safe worktree name.
export function slugifyName(str) {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
}
