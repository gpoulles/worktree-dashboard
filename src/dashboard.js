(function () {
  const cfg = window.__CONFIG__ || {};

  // ── Init ─────────────────────────────────────────────────────────────────────

  if (cfg.logo) {
    const img = document.getElementById('header-logo');
    img.src = cfg.logo;
    img.style.display = 'block';
  }
  document.getElementById('header-title').textContent = cfg.title || 'Worktree Dashboard';
  document.title = cfg.title || 'Worktree Dashboard';
  if (cfg.version) document.getElementById('version-badge').textContent = 'v' + cfg.version;

  // ── Notification permission ──────────────────────────────────────────────────
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  // ── SSE ──────────────────────────────────────────────────────────────────────
  let prevStatuses = {};

  // Live card elements keyed by worktree name, reconciled across SSE ticks so
  // in-flight UI state (confirm prompt, loading spinner, errors) and enter/exit
  // transitions survive re-renders instead of being wiped by a full rebuild.
  const cardEls = new Map();          // name → card element currently in the grid
  const exiting = new Set();          // names animating out (orphan nodes)
  const confirmingRemoval = new Set(); // names showing the "Remove?" confirm prompt
  const pendingRemoval = new Set();    // names with a remove request in flight
  const removeErrors = new Map();      // name → last remove error message
  let lastData = [];                   // most recent worktree payload (for refreshCard)

  function connect() {
    const es = new EventSource('/events');
    es.addEventListener('worktrees', (e) => {
      const data = JSON.parse(e.data);
      renderDashboard(data);
    });
    es.onerror = () => {
      setDisconnected();
      es.close();
      setTimeout(connect, 5000);
    };
    es.onopen = setConnected;
  }

  function setConnected() {
    document.getElementById('pulse-dot').classList.remove('disconnected');
    document.getElementById('pulse-label').textContent = 'Live';
  }

  function setDisconnected() {
    document.getElementById('pulse-dot').classList.add('disconnected');
    document.getElementById('pulse-label').textContent = 'Disconnected';
  }

  connect();

  // ── Render ───────────────────────────────────────────────────────────────────

  const statusLabels = {
    working: 'Working',
    thinking: 'Thinking',
    waiting: 'Waiting',
    done: 'Done',
    idle: 'Idle',
    'no session': 'No session',
  };

  function renderDashboard(worktrees) {
    lastData = worktrees;

    // Check for newly waiting worktrees and send notifications
    for (const wt of worktrees) {
      if (wt.status === 'waiting' && prevStatuses[wt.name] && prevStatuses[wt.name] !== 'waiting') {
        notify(wt.name);
      }
    }
    prevStatuses = Object.fromEntries(worktrees.map(wt => [wt.name, wt.status]));

    // Summary
    const counts = { working: 0, thinking: 0, waiting: 0, idle: 0 };
    for (const wt of worktrees) { if (counts[wt.status] !== undefined) counts[wt.status]++; }
    document.getElementById('s-total').textContent = worktrees.length;
    document.getElementById('s-working').textContent = counts.working;
    document.getElementById('s-thinking').textContent = counts.thinking;
    document.getElementById('s-waiting').textContent = counts.waiting;
    document.getElementById('s-idle').textContent = counts.idle;

    // Cards — reconcile by name instead of tearing the grid down each tick.
    const grid = document.getElementById('grid');
    const newNames = new Set(worktrees.map(w => w.name));

    // A worktree we were removing has dropped out of the data → the remove
    // succeeded (or it vanished): animate the card out gracefully.
    for (const name of [...pendingRemoval]) {
      if (!newNames.has(name)) { pendingRemoval.delete(name); animateOut(name); }
    }
    // Cards gone for any other reason (removed from another tab / the CLI).
    for (const [name, el] of [...cardEls]) {
      if (!newNames.has(name)) { cardEls.delete(name); el.remove(); }
    }

    const empty = grid.querySelector('.empty-state');
    if (worktrees.length === 0) {
      if (exiting.size === 0 && !grid.querySelector('.card') && !empty) {
        grid.innerHTML = '<div class="empty-state"><h2>No worktrees found</h2><p>Create a worktree with the button above.</p></div>';
      }
      return;
    }
    if (empty) empty.remove();

    // Upsert each card, then place it in the right order with minimal DOM
    // moves so untouched cards don't flicker or lose focus/hover.
    const ordered = worktrees.map(wt => {
      let el = cardEls.get(wt.name);
      if (el) updateCard(el, wt);
      else { el = buildCard(wt); cardEls.set(wt.name, el); }
      return el;
    });
    let node = grid.firstElementChild;
    for (const want of ordered) {
      while (node && node !== want && node.classList.contains('card-exiting')) {
        node = node.nextElementSibling;
      }
      if (node === want) node = node.nextElementSibling;
      else grid.insertBefore(want, node);
    }
  }

  function esc(str) {
    return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function buildRunRow(wt) {
    if (!wt.scripts || wt.scripts.length === 0) return '';
    const run = wt.running;

    if (run && run.status === 'running') {
      return `
        <div class="run-row">
          <span class="run-dot"></span>
          <span class="run-script">${esc(run.script)}</span>
          <a class="run-port" href="${esc(run.url)}" target="_blank" rel="noopener" title="Open ${esc(run.url)}">localhost:${run.port} ↗</a>
          <button class="btn btn-sm btn-danger" onclick="stopScript('${esc(wt.name)}')">Stop</button>
        </div>
      `;
    }

    const exited = run && run.status === 'exited';
    const picker = wt.scripts.length > 1
      ? `<select class="run-select" id="run-sel-${esc(wt.name)}">${wt.scripts.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select>`
      : `<input type="hidden" id="run-sel-${esc(wt.name)}" value="${esc(wt.scripts[0])}" />`;
    const label = wt.scripts.length === 1 ? `▶ Start (${esc(wt.scripts[0])})` : '▶ Start';

    return `
      <div class="run-row">
        ${exited ? `<span class="run-exited" title="exited with code ${esc(run.exitCode)}">stopped</span>` : ''}
        ${picker}
        <button class="btn btn-sm" onclick="startScript('${esc(wt.name)}')">${label}</button>
        ${wt.defaultPort != null ? `<span class="run-hint">:${wt.defaultPort}</span>` : ''}
      </div>
    `;
  }

  // Footer contents depend on the remove state machine (default → confirm →
  // removing → error). Driving it from persistent sets means an SSE re-render
  // can't wipe an in-progress interaction.
  function buildFooter(wt) {
    const name = wt.name;

    if (pendingRemoval.has(name)) {
      return `
        <div class="confirm-remove removing" role="status" aria-live="polite">
          <span class="spinner" aria-hidden="true"></span>
          <span>Removing <strong>${esc(name)}</strong>…</span>
        </div>`;
    }

    if (removeErrors.has(name)) {
      return `
        <div class="confirm-remove error-state">
          <span class="remove-error">⚠ ${esc(removeErrors.get(name))}</span>
          <button class="btn btn-sm" onclick="dismissRemoveError('${esc(name)}')">Dismiss</button>
          <button class="btn btn-sm btn-danger" onclick="doRemove('${esc(name)}')">Retry</button>
        </div>`;
    }

    if (confirmingRemoval.has(name)) {
      return `
        <div class="confirm-remove">
          <span>Remove <strong>${esc(name)}</strong>?</span>
          <button class="btn btn-sm" onclick="cancelRemove('${esc(name)}')">Cancel</button>
          <button class="btn btn-sm btn-danger" onclick="doRemove('${esc(name)}')">Remove</button>
        </div>`;
    }

    return `
      <button class="btn btn-sm" onclick="openWorktree('${esc(wt.path)}')">Open in VS Code</button>
      ${wt.isMain ? '' : `<button class="btn btn-sm btn-danger" onclick="confirmRemove('${esc(name)}')">Remove</button>`}
    `;
  }

  function cardClass(wt) {
    const statusKey = (wt.status || 'no session').replace(/\s+/g, '-');
    return `card status-${statusKey}` + (pendingRemoval.has(wt.name) ? ' card-removing' : '');
  }

  // Signature of everything that affects a card's rendering — lets updateCard
  // skip the innerHTML rewrite (and the flicker/focus loss it causes) when
  // nothing has actually changed between ticks.
  function cardSig(wt) {
    return JSON.stringify(wt)
      + (confirmingRemoval.has(wt.name) ? '|c' : '')
      + (pendingRemoval.has(wt.name) ? '|r' : '')
      + (removeErrors.has(wt.name) ? '|e' + removeErrors.get(wt.name) : '');
  }

  function updateCard(el, wt, force) {
    const sig = cardSig(wt);
    if (!force && el._sig === sig) return;
    el._sig = sig;
    el.className = cardClass(wt);
    el.innerHTML = cardInner(wt);
  }

  function buildCard(wt) {
    const el = document.createElement('div');
    el.dataset.name = wt.name;
    updateCard(el, wt, true);
    // Play the entrance transition once: mount hidden, then release next frame.
    el.classList.add('card-entering');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('card-entering')));
    return el;
  }

  // Slide a card out, then drop it from the DOM once the transition ends.
  function animateOut(name) {
    const el = cardEls.get(name);
    if (!el) return;
    cardEls.delete(name);
    exiting.add(name);
    el.classList.add('card-exiting');
    const done = () => {
      if (!exiting.has(name)) return;
      exiting.delete(name);
      el.remove();
      if (lastData.length === 0) renderDashboard(lastData); // may reveal empty state
    };
    el.addEventListener('transitionend', done, { once: true });
    setTimeout(done, 450); // fallback if transitionend doesn't fire
  }

  // Re-render a single card in place (after a local state change).
  function refreshCard(name) {
    const el = cardEls.get(name);
    const wt = lastData.find(w => w.name === name);
    if (el && wt) updateCard(el, wt, true);
  }

  const AZURE_ICON = { pullrequest: '🔀', workitem: '🐛', link: '🔗' };

  // A clickable pill showing the attached Azure work item / PR, so worktrees are
  // easy to tell apart at a glance. Opens the ADO link in a new tab.
  function azurePill(a) {
    const icon = AZURE_ICON[a.type] || AZURE_ICON.link;
    const kind = a.type === 'pullrequest' ? 'PR' : a.type === 'workitem' ? 'WI' : '';
    const parts = [];
    if (kind && a.id) parts.push(`${kind} #${a.id}`);
    if (a.title) parts.push(a.title);
    const text = parts.join(' · ') || 'Azure link';
    return `<div><a class="azure-pill" href="${esc(a.url)}" target="_blank" rel="noopener" title="${esc(a.url)}">${icon} ${esc(text)}</a></div>`;
  }

  function cardInner(wt) {
    const badgeKey = wt.status === 'no session' ? 'no-session' : (wt.status || 'idle');
    const label = statusLabels[wt.status] || wt.status;

    const changedPills = (wt.changedFiles || [])
      .map(f => `<span class="file-pill" title="${esc(f)}">${esc(f.split('/').pop())}</span>`)
      .join('');

    const commitRows = (wt.commits || [])
      .map(c => `<div class="commit-row" title="${esc(c.subject)} — ${esc(c.author || '')}">
          <span class="commit-hash">${esc(c.hash)}</span>
          <span class="commit-subject">${esc(c.subject)}</span>
          <span class="commit-date">${esc(c.relativeDate || '')}</span>
        </div>`)
      .join('');

    const lp = wt.lastPrompt;
    const lpFiles = lp && Array.isArray(lp.files) && lp.files.length
      ? lp.files.map(f => `<span class="file-pill" title="${esc(f)}">${esc(f.split('/').pop())}</span>`).join('')
      : '';
    const lastPromptHtml = lp && lp.text
      ? `<div class="last-prompt${lp.working ? ' last-prompt-active' : ''}">
          <div class="last-prompt-head">
            <span class="section-label last-prompt-label">${lp.working ? 'Working on' : 'Last prompt'}</span>
            ${lp.at ? `<span class="last-prompt-at">${esc(lp.at)}</span>` : ''}
          </div>
          <div class="last-prompt-summary">${esc(lp.text)}</div>
          ${lpFiles ? `<div class="changed-files">${lpFiles}</div>` : ''}
        </div>`
      : '';

    const fileHtml = wt.lastFile
      ? `<a class="file-link" href="#" onclick="openFile(event,'${esc(wt.lastFile)}',${wt.lastLine||'null'})" title="${esc(wt.lastFile)}">${esc(wt.lastFile.split('/').pop())}${wt.lastLine ? ':' + wt.lastLine : ''}</a>`
      : '<span style="color:var(--muted)">—</span>';

    return `
      <div class="card-top-border"></div>
      <div class="card-body">
        <div class="card-header">
          <span class="card-name">${esc(wt.name)}${wt.isMain ? ' <span class="main-badge">main</span>' : ''}</span>
          <span class="status-badge badge-${badgeKey}">${esc(label)}</span>
        </div>
        ${wt.branch ? `<div><span class="branch-pill">${esc(wt.branch)}</span></div>` : ''}
        ${wt.azure ? azurePill(wt.azure) : ''}
        ${lastPromptHtml}
        <div class="card-path">${esc(wt.path)}</div>
        <div class="card-meta">
          ${wt.lastActivity ? `<div class="card-meta-item">⏱ ${esc(wt.lastActivity)}</div>` : ''}
          ${wt.lastTool ? `<div class="card-meta-item">🔧 ${esc(wt.lastTool)}</div>` : ''}
          ${wt.sessionDuration ? `<div class="card-meta-item">⌚ ${esc(wt.sessionDuration)}</div>` : ''}
          ${wt.tokenCount ? `<div class="card-meta-item">~${(wt.tokenCount/1000).toFixed(1)}k tokens</div>` : ''}
        </div>
        <div class="card-meta-item" style="gap:6px">
          <span class="section-label">File</span>
          ${fileHtml}
        </div>
        ${wt.lastMessage ? `<div class="card-message">"${esc(wt.lastMessage)}"</div>` : ''}
        ${changedPills ? `<div class="changed-files">${changedPills}</div>` : ''}
        ${commitRows ? `<div class="card-meta-item" style="gap:6px"><span class="section-label">Commits</span></div><div class="commits">${commitRows}</div>` : ''}
      </div>
      ${buildRunRow(wt)}
      <div class="card-footer" id="footer-${esc(wt.name)}">${buildFooter(wt)}</div>
    `;
  }

  // ── Actions ──────────────────────────────────────────────────────────────────

  window.openWorktree = function(path) {
    post('/api/open', { path }).catch(console.error);
  };

  window.openFile = function(e, filePath, line) {
    e.preventDefault();
    post('/api/open-file', { path: filePath, line }).catch(console.error);
  };

  window.startScript = function(name) {
    const el = document.getElementById('run-sel-' + name);
    const script = el ? el.value : null;
    if (!script) return;
    post('/api/worktree/start', { name, script }).catch(e => alert('Start failed: ' + e.message));
  };

  window.stopScript = function(name) {
    post('/api/worktree/stop', { name }).catch(e => alert('Stop failed: ' + e.message));
  };

  // Remove flow: confirm → (loading) → success (slide out) or error (inline retry).
  // Each step just mutates the persistent state sets and re-renders the one card,
  // so background SSE ticks never clobber an interaction that's underway.

  window.confirmRemove = function(name) {
    removeErrors.delete(name);
    confirmingRemoval.add(name);
    refreshCard(name);
  };

  window.cancelRemove = function(name) {
    confirmingRemoval.delete(name);
    refreshCard(name);
  };

  window.dismissRemoveError = function(name) {
    removeErrors.delete(name);
    refreshCard(name);
  };

  window.doRemove = async function(name) {
    if (pendingRemoval.has(name)) return; // guard against double-clicks
    confirmingRemoval.delete(name);
    removeErrors.delete(name);
    pendingRemoval.add(name);
    refreshCard(name); // show the spinner immediately

    try {
      await post('/api/worktree/remove', { name });
      // The worktree is gone server-side — slide the card out now rather than
      // waiting up to 3s for the next SSE tick to notice.
      pendingRemoval.delete(name);
      animateOut(name);
    } catch (e) {
      pendingRemoval.delete(name);
      removeErrors.set(name, e.message || 'Remove failed');
      refreshCard(name);
    }
  };

  // ── Modal ─────────────────────────────────────────────────────────────────────

  const templates = Array.isArray(cfg.templates) ? cfg.templates : [];

  function populateTypeSelect() {
    const typeField = document.getElementById('wt-type-field');
    const select = document.getElementById('wt-type');
    if (!templates.length) { typeField.style.display = 'none'; return; }
    typeField.style.display = '';
    select.innerHTML = '<option value="">Blank</option>' +
      templates.map(t => `<option value="${esc(t.id)}">${esc(t.label || t.id)}</option>`).join('');
  }

  function renderTemplateFields() {
    const select = document.getElementById('wt-type');
    const tplFields = document.getElementById('wt-template-fields');
    const defaultFields = document.getElementById('wt-default-fields');
    const tpl = templates.find(t => t.id === select.value);

    if (!tpl) {
      tplFields.innerHTML = '';
      defaultFields.style.display = '';
      return;
    }
    defaultFields.style.display = 'none';
    tplFields.innerHTML = (tpl.fields || []).map(f => `
      <div class="field">
        <label for="tpl-${esc(f.key)}">${esc(f.label || f.key)}</label>
        <input id="tpl-${esc(f.key)}" data-key="${esc(f.key)}" type="text"
               placeholder="${esc(f.placeholder || '')}" autocomplete="off" />
      </div>
    `).join('');
    const first = tplFields.querySelector('input');
    if (first) first.focus();
  }

  // Attached Azure link for the create modal: { url, title, type, id, recognized }.
  // `recognized` mirrors the server's acceptance rule (https + an ADO host); only
  // recognized links are sent on submit.
  let azureLink = null;

  // Client-side mirror of the server's parseAzureLink — just enough to drive the
  // preview and name auto-fill. The server re-validates authoritatively.
  function parseAzure(url) {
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

  function setAzure(url, title) {
    if (!url) { azureLink = null; renderAzurePreview(); return; }
    const parsed = parseAzure(url);
    azureLink = {
      url,
      title: title || null,
      type: parsed ? parsed.type : null,
      id: parsed ? parsed.id : null,
      recognized: !!parsed,
    };
    renderAzurePreview();
    // Prefer the pasted title (a link copied from ADO/Teams carries the PR/work
    // item title) as the worktree name; fall back to pr-/wi-<id> when there's no
    // usable title (e.g. a URL typed by hand).
    if (parsed) {
      const slug = slugifyName(azureLink.title);
      if (slug) {
        autofillName(slug);
      } else if (parsed.id) {
        const prefix = parsed.type === 'pullrequest' ? 'pr-' : parsed.type === 'workitem' ? 'wi-' : '';
        if (prefix) autofillName(prefix + parsed.id);
      }
    }
  }

  // Slugify a free-form title into a filesystem/git-safe worktree name.
  function slugifyName(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 60)
      .replace(/^-+|-+$/g, '');
  }

  // Fill the (untouched) name field and derive the branch from it, mirroring the
  // name→branch auto-fill used when typing a name.
  function autofillName(value) {
    const nameInput = document.getElementById('wt-name');
    if (nameInput.dataset.touched) return;
    nameInput.value = value;
    const branchInput = document.getElementById('wt-branch');
    if (!document.getElementById('wt-remote').checked && !branchInput.dataset.touched) {
      branchInput.value = 'feat/' + value.toLowerCase().replace(/\s+/g, '-');
    }
  }

  function renderAzurePreview() {
    const el = document.getElementById('wt-azure-preview');
    if (!azureLink) { el.style.display = 'none'; el.innerHTML = ''; el.classList.remove('azure-preview-warn'); return; }
    el.style.display = '';
    if (!azureLink.recognized) {
      el.classList.add('azure-preview-warn');
      el.textContent = '⚠ Not an Azure DevOps link — it won’t be attached.';
      return;
    }
    el.classList.remove('azure-preview-warn');
    const icon = AZURE_ICON[azureLink.type] || AZURE_ICON.link;
    const label = azureLink.id
      ? `${azureLink.type === 'pullrequest' ? 'PR' : 'Work item'} #${azureLink.id}`
      : 'Azure link';
    const title = azureLink.title ? ` — ${azureLink.title}` : '';
    el.textContent = `${icon} ${label}${title}`;
  }

  // Smart paste: a link copied from ADO/Teams carries both the display title and
  // the URL in the HTML clipboard flavor. Pull the first anchor's text + href;
  // fall back to the plain-text URL.
  const azureInputEl = document.getElementById('wt-azure');
  azureInputEl.addEventListener('paste', (e) => {
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    let url = null, title = null;
    if (html) {
      try {
        const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a[href]');
        if (a) { url = a.getAttribute('href'); title = a.textContent.trim() || null; }
      } catch {}
    }
    if (!url && text) url = text.trim();
    if (!url) return;
    e.preventDefault();
    azureInputEl.value = url;
    setAzure(url, title);
  });
  azureInputEl.addEventListener('input', () => setAzure(azureInputEl.value.trim(), null));

  function updateRemoteMode() {
    const remote = document.getElementById('wt-remote').checked;
    document.getElementById('wt-remote-hint').style.display = remote ? '' : 'none';
    document.getElementById('wt-branch-label').textContent = remote ? 'Origin branch name' : 'Branch name';
    document.getElementById('wt-branch').placeholder = remote ? 'review/12345' : 'feat/hotel-page';
  }

  window.openCreateModal = function() {
    document.getElementById('wt-name').value = '';
    document.getElementById('wt-branch').value = '';
    document.getElementById('wt-branch').dataset.touched = '';
    document.getElementById('wt-remote').checked = false;
    updateRemoteMode();
    document.getElementById('wt-azure').value = '';
    azureLink = null;
    renderAzurePreview();
    document.getElementById('modal-error').textContent = '';
    populateTypeSelect();
    document.getElementById('wt-type').value = '';
    renderTemplateFields();
    setCreateBusy(false);
    document.getElementById('modal-backdrop').classList.remove('hidden');
    document.getElementById('wt-name').focus();
  };

  document.getElementById('wt-type').addEventListener('change', renderTemplateFields);
  document.getElementById('wt-remote').addEventListener('change', updateRemoteMode);

  // True while a create request is in flight — locks the modal (buttons, Enter,
  // Escape, backdrop) so a slow `git worktree add` can't be double-submitted.
  let creating = false;

  function setCreateBusy(busy) {
    creating = busy;
    const submit = document.getElementById('modal-submit');
    const cancel = document.getElementById('modal-cancel');
    submit.disabled = busy;
    cancel.disabled = busy;
    submit.innerHTML = busy
      ? '<span class="spinner" aria-hidden="true"></span>Creating…'
      : 'Create →';
  }

  window.closeModal = function() {
    if (creating) return;
    document.getElementById('modal-backdrop').classList.add('hidden');
  };

  window.closeModalIfBackdrop = function(e) {
    if (e.target === document.getElementById('modal-backdrop')) closeModal();
  };

  window.submitCreate = async function() {
    if (creating) return;
    const errEl = document.getElementById('modal-error');
    errEl.textContent = '';

    const templateId = document.getElementById('wt-type').value;
    let payload;

    if (templateId) {
      const vars = {};
      for (const input of document.querySelectorAll('#wt-template-fields input')) {
        const value = input.value.trim();
        if (!value) { errEl.textContent = (input.previousElementSibling?.textContent || 'Field') + ' is required.'; return; }
        vars[input.dataset.key] = value;
      }
      payload = { template: templateId, vars };
    } else {
      const name = document.getElementById('wt-name').value.trim();
      const branch = document.getElementById('wt-branch').value.trim();
      const remote = document.getElementById('wt-remote').checked;
      if (!name) { errEl.textContent = 'Worktree name is required.'; return; }
      if (!branch) { errEl.textContent = (remote ? 'Origin branch name' : 'Branch name') + ' is required.'; return; }
      payload = { name, branch };
      if (remote) payload.remote = 'origin';
    }

    // Attach the Azure link (if a recognized one was pasted) to either flow.
    if (azureLink && azureLink.recognized) {
      payload.azure = { url: azureLink.url, title: azureLink.title || null };
    }

    setCreateBusy(true);
    try {
      const result = await post('/api/worktree/create', payload);
      setCreateBusy(false);
      closeModal();
      if (result.path) {
        post('/api/open', { path: result.path }).catch(console.error);
      }
    } catch (e) {
      setCreateBusy(false);
      errEl.textContent = e.message;
    }
  };

  // Enter to submit in modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Enter' && !document.getElementById('modal-backdrop').classList.contains('hidden')) {
      submitCreate();
    }
  });

  // Auto-fill branch from name (blank mode only — in remote mode the branch is
  // a real ref the user must type, and the name is derived from it instead).
  document.getElementById('wt-name').addEventListener('input', (e) => {
    e.target.dataset.touched = e.target.value ? '1' : '';
    if (document.getElementById('wt-remote').checked) return;
    const branchInput = document.getElementById('wt-branch');
    if (!branchInput.dataset.touched) {
      branchInput.value = 'feat/' + e.target.value.toLowerCase().replace(/\s+/g, '-');
    }
  });

  document.getElementById('wt-branch').addEventListener('input', (e) => {
    e.target.dataset.touched = e.target.value ? '1' : '';
    if (!document.getElementById('wt-remote').checked) return;
    const nameInput = document.getElementById('wt-name');
    if (!nameInput.dataset.touched) {
      // Derive a worktree name from the branch's last path segment.
      const seg = e.target.value.split('/').pop() || '';
      nameInput.value = seg.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
  });

  // ── Notifications ─────────────────────────────────────────────────────────────

  function notify(name) {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(name + ' is waiting', {
        body: 'The Claude agent has a question for you.',
      });
    }
  }

  // ── Fetch helper ──────────────────────────────────────────────────────────────

  async function post(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Request failed');
    return data;
  }

})();
