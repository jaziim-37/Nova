(() => {
  'use strict';
  if (window.__NOVA_BUILD_V2__) return;
  window.__NOVA_BUILD_V2__ = true;

  const API = String(window.NOVA_BUILD_API || 'YOUR_BUILD_WORKER_URL').replace(/\/$/, '');
  const TOKEN_KEY = 'nova_owner_session';
  const STORE_KEY = 'nova_build_sessions_v2';
  const ACTIVE_KEY = 'nova_build_active_v2';
  const $ = (id, root = document) => root.getElementById(id);
  const esc = value => String(value ?? '');
  let sessions = readSessions();
  let activeId = localStorage.getItem(ACTIVE_KEY) || '';
  let activeTask = null;
  let busy = false;
  let pollTimer = null;

  function readSessions() {
    try { const value = JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); return Array.isArray(value) ? value : []; }
    catch { return []; }
  }
  function persist() {
    localStorage.setItem(STORE_KEY, JSON.stringify(sessions.slice(0, 40)));
    if (activeId) localStorage.setItem(ACTIVE_KEY, activeId);
  }
  function makeId() { return 'build_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9); }
  function current() { return sessions.find(s => s.id === activeId) || null; }
  function addSession() {
    const session = { id: makeId(), title: 'New task', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [], taskId: null, taskStatus: null, taskText: '' };
    sessions.unshift(session); activeId = session.id; activeTask = null; persist(); renderAll(); $('nb-message')?.focus(); return session;
  }
  function apiHeaders() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) throw new Error('Your NOVA session has expired. Sign in again.');
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  }
  async function request(route, options = {}) {
    if (!API || API === 'YOUR_BUILD_WORKER_URL') throw new Error('BUILD Worker URL is not configured in index.html.');
    const response = await fetch(API + route, { ...options, headers: { ...apiHeaders(), ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) throw new Error('Authentication failed. Sign out of NOVA and sign in again.');
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }
  function pushMessage(role, text, extra = {}) {
    const s = current(); if (!s) return null;
    const message = { id: makeId(), role, text: esc(text), time: new Date().toISOString(), ...extra };
    s.messages.push(message); s.updatedAt = message.time;
    if (role === 'user' && s.title === 'New task') s.title = esc(text).replace(/\s+/g, ' ').slice(0, 48);
    persist(); renderMessages(); renderSessions(); scrollBottom(); return message;
  }
  function node(tag, className, text) {
    const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el;
  }
  function addPlanCard(message, data) {
    const card = node('section', 'nb-plan-card');
    card.append(node('div', 'nb-card-kicker', 'PROPOSED PLAN'));
    card.append(node('h3', '', data.summary || 'Implementation plan'));
    const list = node('ol', 'nb-plan-steps');
    (data.steps || []).forEach(step => list.append(node('li', '', step)));
    card.append(list);
    if (data.files_likely?.length) {
      const files = node('div', 'nb-plan-meta'); files.append(node('strong', '', 'Likely files'));
      files.append(node('p', '', data.files_likely.join(' · '))); card.append(files);
    }
    if (data.risks?.length) {
      const risks = node('div', 'nb-plan-meta nb-plan-risks'); risks.append(node('strong', '', 'Assumptions & risks'));
      risks.append(node('p', '', data.risks.join(' · '))); card.append(risks);
    }
    const actions = node('div', 'nb-card-actions');
    if (message.status === 'awaiting_approval') {
      const approve = node('button', 'nb-primary', 'Approve plan'); approve.type = 'button'; approve.addEventListener('click', () => approvePlan(message));
      const revise = node('button', 'nb-secondary', 'Request changes'); revise.type = 'button'; revise.addEventListener('click', async () => { await rejectPlan(message); $('nb-message').value = 'Revise the proposed plan: '; $('nb-message').focus(); });
      actions.append(approve, revise);
    } else {
      actions.append(node('span', 'nb-status-chip', statusLabel(message.status || 'awaiting_approval')));
    }
    card.append(actions); return card;
  }
  function statusLabel(status) {
    return ({ awaiting_approval: 'Awaiting approval', approved: 'Approved · waiting for agent', running: 'Agent working', completed: 'Completed', paused: 'Paused · approval needed', rejected: 'Plan rejected' })[status] || status;
  }
  function renderMessages() {
    const box = $('nb-messages'); if (!box) return;
    box.replaceChildren(); const s = current();
    if (!s || !s.messages.length) {
      const welcome = node('div', 'nb-welcome');
      welcome.append(node('div', 'nb-eyebrow', 'NOVA / BUILD'));
      welcome.append(node('h1', '', 'What are we building?'));
      welcome.append(node('p', '', 'Describe the task. NOVA will inspect the context you provide, prepare a plan, and wait for your approval.'));
      const suggestions = node('div', 'nb-suggestions');
      ['Inspect this project and explain its architecture.','Find and fix the issue I describe.','Add a feature to the existing project.'].forEach(label => {
        const b = node('button', 'nb-suggestion', label); b.type = 'button'; b.addEventListener('click', () => { $('nb-message').value = label; $('nb-message').focus(); }); suggestions.append(b);
      });
      welcome.append(suggestions); box.append(welcome); return;
    }
    s.messages.forEach(message => {
      const article = node('article', `nb-message nb-${message.role}`);
      const avatar = node('div', 'nb-avatar', message.role === 'user' ? 'Y' : 'N');
      const body = node('div', 'nb-message-body');
      body.append(node('div', 'nb-message-author', message.role === 'user' ? 'You' : 'NOVA'));
      if (message.kind === 'plan') body.append(addPlanCard(message, message.plan || {}));
      else {
        const text = node('div', 'nb-message-text', message.text); body.append(text);
      }
      if (message.kind === 'activity') {
        const activity = node('div', 'nb-activity'); activity.append(node('span', 'nb-pulse')); activity.append(node('span', '', message.text)); body.append(activity);
      }
      article.append(avatar, body); box.append(article);
    });
    scrollBottom();
  }
  function renderSessions() {
    const list = $('nb-session-list'); if (!list) return; list.replaceChildren();
    sessions.forEach(s => {
      const b = node('button', 'nb-session' + (s.id === activeId ? ' active' : ''), s.title || 'New task'); b.type = 'button';
      b.addEventListener('click', () => { activeId = s.id; activeTask = null; persist(); renderAll(); closeDrawer(); if (s.taskId) refreshTask(false); }); list.append(b);
    });
  }
  function renderAll() { renderSessions(); renderMessages(); const s = current(); $('nb-project-label').textContent = s?.title && s.title !== 'New task' ? s.title : 'New session'; }
  function scrollBottom() { const box = $('nb-chat-scroll'); if (box) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; }); }
  function setBusy(value, label) { busy = value; $('nb-send').disabled = value; $('nb-message').disabled = value; $('nb-send').textContent = value ? 'Working…' : '↑'; $('nb-build-status').textContent = label || (value ? 'NOVA is thinking' : 'Ready'); }
  function setOpen(value) { $('nova-build-workspace').classList.toggle('open', value); document.body.classList.toggle('nb-build-open', value); if (value) { renderAll(); $('nb-message').focus({ preventScroll: true }); } else stopPolling(); }
  function closeDrawer() { $('nb-build-sidebar').classList.remove('drawer-open'); $('nb-drawer-backdrop').classList.remove('show'); }
  async function sendMessage() {
    if (busy) return;
    const text = $('nb-message').value.trim(); if (!text) return;
    if (!current()) addSession();
    const s = current(); $('nb-message').value = ''; resizeComposer();
    pushMessage('user', text);
    const pending = s.messages.some(m => m.kind === 'plan' && m.status === 'awaiting_approval');
    const active = s.taskStatus === 'approved' || s.taskStatus === 'running';
    if (pending) {
      setBusy(false, 'Plan awaiting approval');
      pushMessage('assistant', 'There is already a plan waiting for your approval. Approve it, reject it, or use “Request changes” before starting another plan.');
      return;
    }
    if (active) {
      setBusy(false, 'Agent is working');
      pushMessage('assistant', 'The agent is still working on the approved task. I have kept your message in this session. Wait for the current task to finish before starting another task.');
      return;
    }
    await createPlan(text, s);
  }
  async function createPlan(text, s) {
    setBusy(true, 'Preparing an implementation plan…');
    pushMessage('assistant', 'I’ll prepare a scoped plan first. No project files will be changed at this stage.');
    try {
      const data = await request('/api/plan', { method: 'POST', body: JSON.stringify({ task: text, project: s.title || 'NOVA project', context: 'The user is working in NOVA BUILD. No repository files have been inspected by this web interface. Do not assume a framework or file tree. Ask the connected local agent to inspect the selected workspace after approval. Mobile-first workflow.' }) });
      s.taskId = data.task.id; s.taskStatus = data.task.status; s.taskText = text;
      s.messages.push({ id: makeId(), role: 'assistant', kind: 'plan', plan: data.task.plan, status: data.task.status, taskId: data.task.id, time: new Date().toISOString() });
      persist(); renderAll(); setBusy(false, 'Plan ready · awaiting your approval');
    } catch (error) { setBusy(false, 'Could not prepare plan'); pushMessage('assistant', `I couldn't prepare the plan: ${error.message}`); }
  }
  async function approvePlan(message) {
    if (busy || !message.taskId) return;
    setBusy(true, 'Approving the plan…');
    try {
      const data = await request('/api/approve', { method: 'POST', body: JSON.stringify({ taskId: message.taskId }) });
      message.status = data.task.status; const s = current(); s.taskStatus = data.task.status; persist(); renderMessages();
      pushMessage('assistant', 'Plan approved. I’m waiting for your connected NOVA BUILD agent to claim the task. Once connected, it can inspect and modify files only within the approved scope.');
      setBusy(false, 'Approved · waiting for local agent'); startPolling();
    } catch (error) { setBusy(false, 'Approval failed'); pushMessage('assistant', `I couldn't approve this plan: ${error.message}`); }
  }
  async function rejectPlan(message) {
    try { await request('/api/reject', { method: 'POST', body: JSON.stringify({ taskId: message.taskId }) }); message.status = 'rejected'; const s = current(); s.taskStatus = 'rejected'; persist(); renderMessages(); }
    catch (error) { pushMessage('assistant', `I couldn't reject the plan: ${error.message}`); }
  }
  async function refreshTask(announce = true) {
    const s = current(); if (!s?.taskId) return;
    try {
      const data = await request('/api/task/' + encodeURIComponent(s.taskId)); const task = data.task; const previous = s.taskStatus; s.taskStatus = task.status;
      s.messages.forEach(m => { if (m.kind === 'plan' && m.taskId === task.id) m.status = task.status; });
      if (task.report && !s.messages.some(m => m.kind === 'report' && m.taskId === task.id)) s.messages.push({ id: makeId(), role: 'assistant', kind: 'report', text: task.report, taskId: task.id, time: new Date().toISOString() });
      if (task.status === 'running' && previous !== 'running') s.messages.push({ id: makeId(), role: 'assistant', kind: 'activity', text: 'Agent connected. Executing the approved task inside the selected workspace.' });
      if (['completed', 'paused'].includes(task.status) && previous !== task.status) s.messages.push({ id: makeId(), role: 'assistant', text: task.status === 'completed' ? 'The agent reports that the task is complete. Review its report and inspect the project changes.' : 'The agent paused because the next action needs a new approval or falls outside the approved scope.' });
      persist(); renderAll();
      if (announce) $('nb-build-status').textContent = statusLabel(task.status);
      if (['completed', 'paused', 'rejected'].includes(task.status)) stopPolling();
      return task.status;
    } catch (error) { if (announce) $('nb-build-status').textContent = error.message; }
  }
  function startPolling() { stopPolling(); refreshTask(); pollTimer = setInterval(() => refreshTask(), 5000); }
  function stopPolling() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }
  function resizeComposer() { const el = $('nb-message'); el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 150) + 'px'; }
  async function checkHealth() {
    try { const r = await fetch(API + '/health'); if (!r.ok) throw new Error(); $('nb-build-status').textContent = 'BUILD connected'; }
    catch { $('nb-build-status').textContent = API === 'YOUR_BUILD_WORKER_URL' ? 'Configure BUILD Worker URL' : 'BUILD backend unavailable'; }
  }
  function mount() {
    if ($('nova-build-launch')) return;
    const topbar = document.querySelector('.topbar'); if (!topbar) return;
    const launch = node('button', 'nb-launch', 'BUILD'); launch.id = 'nova-build-launch'; launch.type = 'button'; topbar.append(launch);
    const workspace = node('section', 'nb-workspace'); workspace.id = 'nova-build-workspace';
    workspace.innerHTML = `
      <aside class="nb-sidebar" id="nb-build-sidebar">
        <div class="nb-side-head"><div class="nb-brand"><span class="nb-brand-mark"></span><span>NOVA <i>/ BUILD</i></span></div><button class="nb-icon-btn" id="nb-side-close" aria-label="Close sidebar">×</button></div>
        <button class="nb-new-session" id="nb-new-session"><span>＋</span> New task</button>
        <div class="nb-side-label">SESSIONS</div><div class="nb-session-list" id="nb-session-list"></div>
        <div class="nb-side-foot">Personal coding workspace<br><span>Agent permissions enabled</span></div>
      </aside>
      <div class="nb-drawer-backdrop" id="nb-drawer-backdrop"></div>
      <main class="nb-main">
        <header class="nb-topbar"><div class="nb-top-left"><button class="nb-icon-btn nb-mobile-only" id="nb-menu" aria-label="Open sessions">☰</button><div><div class="nb-project-label" id="nb-project-label">New session</div><div class="nb-top-sub" id="nb-build-status">Ready</div></div></div><div class="nb-top-actions"><button class="nb-icon-btn" id="nb-copy-agent-token" type="button" title="Copy private local-agent token">Copy token</button><button class="nb-icon-btn" id="nb-new-top" aria-label="New task">＋</button><button class="nb-icon-btn" id="nb-build-close" aria-label="Close BUILD">×</button></div></header>
        <section class="nb-chat-scroll" id="nb-chat-scroll"><div class="nb-messages" id="nb-messages"></div></section>
        <footer class="nb-composer-wrap"><div class="nb-composer"><textarea id="nb-message" rows="1" maxlength="5000" placeholder="Describe what you want NOVA to build…"></textarea><div class="nb-composer-bottom"><div class="nb-composer-hint"><span class="nb-context-dot"></span> Plan first · Changes only after approval</div><button class="nb-send" id="nb-send" aria-label="Send message">↑</button></div></div><div class="nb-composer-foot">NOVA can make changes only within the approved task scope.</div></footer>
      </main>`;
    document.body.append(workspace);
    launch.addEventListener('click', () => { setOpen(true); checkHealth(); const s = current(); if (!s) addSession(); else if (s.taskId && ['approved','running'].includes(s.taskStatus)) startPolling(); });
    $('nb-build-close').addEventListener('click', () => setOpen(false));
    $('nb-copy-agent-token').addEventListener('click', async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) { $('nb-build-status').textContent = 'NOVA session missing. Sign in again.'; return; }
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
        await navigator.clipboard.writeText(token);
        $('nb-build-status').textContent = 'Private agent token copied. Keep it secret.';
      } catch (error) {
        $('nb-build-status').textContent = error.message || 'Could not copy the token.';
      }
    });
    $('nb-side-close').addEventListener('click', closeDrawer); $('nb-menu').addEventListener('click', () => { $('nb-build-sidebar').classList.add('drawer-open'); $('nb-drawer-backdrop').classList.add('show'); });
    $('nb-drawer-backdrop').addEventListener('click', closeDrawer);
    $('nb-new-session').addEventListener('click', addSession); $('nb-new-top').addEventListener('click', addSession);
    $('nb-send').addEventListener('click', sendMessage); $('nb-message').addEventListener('input', resizeComposer);
    $('nb-message').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
    if (!current()) addSession(); else renderAll();
  }
  mount();
})();
