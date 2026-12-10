(() => {
  'use strict';
  const API = (window.NOVA_BUILD_API || 'https://REPLACE_WITH_NOVA_BUILD_WORKER.workers.dev').replace(/\/$/, '');
  const TOKEN_KEY = 'nova_owner_session';
  const $ = id => document.getElementById(id);
  if (!document.getElementById('nova-build-launch')) {
    const topbar = document.querySelector('.topbar');
    if (!topbar) return;
    const launch = document.createElement('button'); launch.id = 'nova-build-launch'; launch.textContent = 'BUILD'; launch.type = 'button';
    topbar.appendChild(launch);
    const panel = document.createElement('section'); panel.id = 'nova-build-panel'; panel.innerHTML = `
      <header><h2>NOVA / BUILD</h2><button id="nova-build-close" aria-label="Close">×</button></header>
      <div id="nova-build-body">
        <p style="color:#aaa;margin-top:0">Describe the engineering task. NOVA will inspect the project context you provide and prepare a plan for approval.</p>
        <label for="nb-project">Project name</label><input id="nb-project" maxlength="100" placeholder="My project" value="My project">
        <label for="nb-task">What should NOVA build?</label><textarea id="nb-task" maxlength="5000" placeholder="Example: Add a responsive settings page with theme controls..."></textarea>
        <label for="nb-context">Project context (optional)</label><textarea id="nb-context" style="min-height:75px" maxlength="8000" placeholder="Describe the stack, important files, constraints, or paste a short project tree."></textarea>
        <div id="nova-build-actions"><button class="primary" id="nb-plan">Create plan</button><button id="nb-refresh" type="button">Refresh task</button></div>
        <div id="nova-build-state">Backend connection is not checked yet.</div>
        <div id="nova-build-result" hidden></div>
        <p id="nova-build-note">Nothing is edited when a plan is created. Changes begin only after you approve the plan and the local agent is connected.</p>
      </div>`;
    document.body.appendChild(panel);
    launch.addEventListener('click', () => panel.classList.add('open'));
    $('nova-build-close').addEventListener('click', () => panel.classList.remove('open'));
    let activeTask = null;
    async function request(route, options = {}) {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) throw new Error('Sign in to NOVA before opening BUILD.');
      const response = await fetch(API + route, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers || {}) } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
      return data;
    }
    function state(message, error = false) { $('nova-build-state').textContent = message; $('nova-build-state').className = error ? 'nb-error' : ''; }
    function showPlan(task) {
      activeTask = task; const box = $('nova-build-result'); box.hidden = false; box.replaceChildren();
      const h = document.createElement('h3'); h.textContent = task.plan.summary || 'Proposed plan'; box.append(h);
      const ol = document.createElement('ol'); (task.plan.steps || []).forEach(step => { const li = document.createElement('li'); li.textContent = step; ol.append(li); }); box.append(ol);
      if (task.plan.files_likely?.length) { const p = document.createElement('p'); p.textContent = 'Likely files: ' + task.plan.files_likely.join(', '); box.append(p); }
      if (task.plan.risks?.length) { const p = document.createElement('p'); p.textContent = 'Risks / assumptions: ' + task.plan.risks.join(' · '); box.append(p); }
      const actions = document.createElement('div'); actions.id = 'nova-build-actions';
      const approve = document.createElement('button'); approve.className = 'primary'; approve.textContent = 'Approve plan'; approve.onclick = approveTask;
      const reject = document.createElement('button'); reject.textContent = 'Reject'; reject.onclick = rejectTask;
      actions.append(approve, reject); box.append(actions);
      state(`Plan ready · ${task.plan.model || 'OpenRouter model'} · awaiting your approval`);
    }
    async function planTask() {
      const task = $('nb-task').value.trim(); if (!task) { state('Describe the task first.', true); return; }
      $('nb-plan').disabled = true; state('Planning…');
      try { const data = await request('/api/plan', { method: 'POST', body: JSON.stringify({ task, project: $('nb-project').value.trim() || 'My project', context: $('nb-context').value }) }); showPlan(data.task); }
      catch (e) { state(e.message, true); }
      finally { $('nb-plan').disabled = false; }
    }
    async function approveTask() {
      if (!activeTask) return; state('Approving…');
      try { const data = await request('/api/approve', { method: 'POST', body: JSON.stringify({ taskId: activeTask.id }) }); activeTask = data.task; state('Approved. The local agent will claim this task when connected.'); $('nova-build-result').querySelectorAll('button').forEach(b => b.disabled = true); }
      catch (e) { state(e.message, true); }
    }
    async function rejectTask() {
      if (!activeTask) return;
      try { await request('/api/reject', { method: 'POST', body: JSON.stringify({ taskId: activeTask.id }) }); state('Plan rejected. No files were changed.'); $('nova-build-result').querySelectorAll('button').forEach(b => b.disabled = true); }
      catch (e) { state(e.message, true); }
    }
    async function refreshTask() {
      if (!activeTask) { state('Create a plan first.'); return; }
      try { const data = await request('/api/task/' + encodeURIComponent(activeTask.id)); activeTask = data.task; state(`Task status: ${activeTask.status}${activeTask.report ? '\n' + activeTask.report : ''}`); }
      catch (e) { state(e.message, true); }
    }
    $('nb-plan').addEventListener('click', planTask); $('nb-refresh').addEventListener('click', refreshTask);
    request('/health', { headers: {} }).then(() => state('BUILD backend reachable.')).catch(() => state('Backend not reachable yet. Check the BUILD Worker URL and deployment.', true));
  }
})();
