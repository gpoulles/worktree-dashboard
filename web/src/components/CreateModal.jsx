import { useState, useEffect, useRef } from 'preact/hooks';
import { post } from '../lib/api.js';
import { parseAzure, slugifyName, AZURE_ICON } from '../lib/azure.js';

export function CreateModal({ cfg, onClose }) {
  const templates = Array.isArray(cfg.templates) ? cfg.templates : [];

  const [templateId, setTemplateId] = useState('');
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [remote, setRemote] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [branchTouched, setBranchTouched] = useState(false);
  const [azureUrl, setAzureUrl] = useState('');
  const [azureLink, setAzureLink] = useState(null);
  const [vars, setVars] = useState({});
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const nameRef = useRef(null);

  const tpl = templates.find((t) => t.id === templateId);

  useEffect(() => {
    if (nameRef.current) nameRef.current.focus();
  }, []);

  // Fill the (untouched) name field and derive the branch from it — mirrors the
  // name→branch auto-fill used when typing a name.
  const autofillName = (value) => {
    if (nameTouched) return;
    setName(value);
    if (!remote && !branchTouched) setBranch('feat/' + value.toLowerCase().replace(/\s+/g, '-'));
  };

  const applyAzure = (url, title) => {
    setAzureUrl(url);
    if (!url) { setAzureLink(null); return; }
    const parsed = parseAzure(url);
    const link = {
      url,
      title: title || null,
      type: parsed ? parsed.type : null,
      id: parsed ? parsed.id : null,
      recognized: !!parsed,
    };
    setAzureLink(link);
    // Prefer the pasted title (a link copied from ADO/Teams carries the PR/work
    // item title) as the worktree name; fall back to pr-/wi-<id>.
    if (parsed) {
      const slug = slugifyName(link.title);
      if (slug) autofillName(slug);
      else if (parsed.id) {
        const prefix = parsed.type === 'pullrequest' ? 'pr-' : parsed.type === 'workitem' ? 'wi-' : '';
        if (prefix) autofillName(prefix + parsed.id);
      }
    }
  };

  // Smart paste: a link copied from ADO/Teams carries both the display title and
  // the URL in the HTML clipboard flavor. Pull the first anchor's text + href;
  // fall back to the plain-text URL.
  const onAzurePaste = (e) => {
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    let url = null;
    let title = null;
    if (html) {
      try {
        const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a[href]');
        if (a) { url = a.getAttribute('href'); title = a.textContent.trim() || null; }
      } catch { /* fall through to plain text */ }
    }
    if (!url && text) url = text.trim();
    if (!url) return;
    e.preventDefault();
    applyAzure(url, title);
  };

  const onNameInput = (e) => {
    const v = e.currentTarget.value;
    setName(v);
    setNameTouched(!!v);
    if (remote) return;
    if (!branchTouched) setBranch('feat/' + v.toLowerCase().replace(/\s+/g, '-'));
  };

  const onBranchInput = (e) => {
    const v = e.currentTarget.value;
    setBranch(v);
    setBranchTouched(!!v);
    if (!remote) return;
    if (!nameTouched) {
      const seg = v.split('/').pop() || '';
      setName(seg.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
    }
  };

  const submit = async () => {
    if (creating) return;
    setError('');

    let payload;
    if (templateId && tpl) {
      const v = {};
      for (const f of tpl.fields || []) {
        const value = (vars[f.key] || '').trim();
        if (!value) { setError((f.label || f.key) + ' is required.'); return; }
        v[f.key] = value;
      }
      payload = { template: templateId, vars: v };
    } else {
      const n = name.trim();
      const b = branch.trim();
      if (!n) { setError('Worktree name is required.'); return; }
      if (!b) { setError((remote ? 'Origin branch name' : 'Branch name') + ' is required.'); return; }
      payload = { name: n, branch: b };
      if (remote) payload.remote = 'origin';
    }

    if (azureLink && azureLink.recognized) {
      payload.azure = { url: azureLink.url, title: azureLink.title || null };
    }

    setCreating(true);
    try {
      const result = await post('/api/worktree/create', payload);
      setCreating(false);
      onClose();
      if (result.path) post('/api/open', { path: result.path }).catch(console.error);
    } catch (e) {
      setCreating(false);
      setError(e.message);
    }
  };

  // Enter submits, Escape closes (Escape is disabled while a create is in flight).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !creating) onClose();
      if (e.key === 'Enter') submit();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const onBackdrop = (e) => {
    if (e.target === e.currentTarget && !creating) onClose();
  };

  const branchLabel = remote ? 'Origin branch name' : 'Branch name';
  const branchPlaceholder = remote ? 'review/12345' : 'feat/hotel-page';

  return (
    <div class="modal-backdrop" onClick={onBackdrop}>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-title" id="modal-title">New worktree</div>

        {templates.length > 0 && (
          <div class="field">
            <label for="wt-type">Type</label>
            <select
              id="wt-type"
              value={templateId}
              onChange={(e) => { setTemplateId(e.currentTarget.value); setVars({}); }}
            >
              <option value="">Blank</option>
              {templates.map((t) => <option value={t.id} key={t.id}>{t.label || t.id}</option>)}
            </select>
          </div>
        )}

        {tpl && (tpl.fields || []).map((f) => (
          <div class="field" key={f.key}>
            <label for={`tpl-${f.key}`}>{f.label || f.key}</label>
            <input
              id={`tpl-${f.key}`}
              type="text"
              placeholder={f.placeholder || ''}
              autocomplete="off"
              value={vars[f.key] || ''}
              onInput={(e) => setVars({ ...vars, [f.key]: e.currentTarget.value })}
            />
          </div>
        ))}

        <div class="field">
          <label for="wt-azure">Azure issue / PR link (optional)</label>
          <input
            id="wt-azure"
            type="text"
            placeholder="Paste a copied Azure DevOps work item or PR link"
            autocomplete="off"
            value={azureUrl}
            onPaste={onAzurePaste}
            onInput={(e) => applyAzure(e.currentTarget.value.trim(), null)}
          />
          <AzurePreview link={azureLink} />
        </div>
        <div class="field-hint">
          Paste a work item or pull request copied from Azure DevOps — the linked title and URL
          are captured, shown on the worktree card, and passed to Claude so it can fetch the status
          (and, for a PR, check out the review branch).
        </div>

        {!tpl && (
          <div>
            <div class="field">
              <label for="wt-name">Worktree name</label>
              <input
                id="wt-name"
                ref={nameRef}
                type="text"
                placeholder="hotel-page"
                autocomplete="off"
                value={name}
                onInput={onNameInput}
              />
            </div>
            <div class="field">
              <label for="wt-branch">{branchLabel}</label>
              <input
                id="wt-branch"
                type="text"
                placeholder={branchPlaceholder}
                autocomplete="off"
                value={branch}
                onInput={onBranchInput}
              />
            </div>
            <div class="field field-check">
              <input
                id="wt-remote"
                type="checkbox"
                checked={remote}
                onChange={(e) => setRemote(e.currentTarget.checked)}
              />
              <label for="wt-remote">Check out an existing branch from origin</label>
            </div>
            {remote && (
              <div class="field-hint">
                The branch is fetched from <code>origin</code> and checked out — use this to pull down a peer review.
              </div>
            )}
          </div>
        )}

        <div class="error-msg">{error}</div>
        <div class="modal-actions">
          <button class="btn" disabled={creating} onClick={() => !creating && onClose()}>Cancel</button>
          <button class="btn btn-primary" disabled={creating} onClick={submit}>
            {creating ? <><span class="spinner" aria-hidden="true"></span>Creating…</> : 'Create →'}
          </button>
        </div>
      </div>
    </div>
  );
}

function AzurePreview({ link }) {
  if (!link) return null;
  if (!link.recognized) {
    return <div class="wt-azure-preview azure-preview-warn">⚠ Not an Azure DevOps link — it won’t be attached.</div>;
  }
  const icon = AZURE_ICON[link.type] || AZURE_ICON.link;
  const label = link.id
    ? `${link.type === 'pullrequest' ? 'PR' : 'Work item'} #${link.id}`
    : 'Azure link';
  const title = link.title ? ` — ${link.title}` : '';
  return <div class="wt-azure-preview">{icon} {label}{title}</div>;
}
