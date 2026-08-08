/* CineFlow web app. Pure UI: every action is a fetch to the CineFlow API.
   No pipeline knowledge, no business logic, no technical terms. */
let token = localStorage.getItem('cf_token') || '';
let currentProduction = null;

const $ = (id) => document.getElementById(id);

function show(view) {
  document.querySelectorAll('.view').forEach((el) => (el.hidden = true));
  $(view).hidden = false;
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(data?.message || 'Something went wrong');
  return data;
}

async function ensureLogin() {
  if (token) return;
  const login = await api('/api/login', { method: 'POST', body: JSON.stringify({ userId: 'demo-user' }) });
  token = login.token;
  localStorage.setItem('cf_token', token);
}

function friendlyStage(stage) {
  const names = {
    research: 'Researching your topic', script: 'Writing the story', creative: 'Planning the look',
    scenes: 'Planning scenes', assets: 'Gathering visuals', timeline: 'Building the timeline',
    editing: 'Editing', render: 'Rendering', qa: 'Checking quality', approval: 'Final review',
    publishing: 'Finalizing', analytics: 'Measuring', learning: 'Learning',
  };
  return names[stage] || stage;
}

async function loadDashboard() {
  await ensureLogin();
  show('view-dashboard');
  const data = await api('/api/productions');
  const stats = $('dashboard-stats');
  stats.innerHTML = `<div><strong>${data.recent?.length ?? 0}</strong> recent videos</div>
    <div><strong>${data.active ?? 0}</strong> in progress</div>
    <div><strong>${data.quota?.remaining ?? '—'}</strong> quota left</div>`;
}

async function createVideo(event) {
  event.preventDefault();
  await ensureLogin();
  const form = new FormData(event.target);
  const body = {
    topic: form.get('topic'),
    instructions: form.get('instructions') || undefined,
    duration: Number(form.get('duration')) * 60,
    language: form.get('language'),
    style: form.get('style') || undefined,
    llmProvider: form.get('llmProvider'),
  };
  $('create-status').textContent = 'Starting your video...';
  const created = await api('/api/videos', { method: 'POST', body: JSON.stringify(body) });
  currentProduction = created.productionId;
  $('create-status').textContent = '';
  $('create-form').reset();
  await api(`/api/productions/${created.productionId}/start`, { method: 'POST' });
  pollProduction();
}

const STAGES = ['research', 'script', 'creative', 'scenes', 'assets', 'timeline', 'editing', 'render', 'qa', 'approval', 'publishing'];

async function pollProduction() {
  show('view-production');
  const list = $('progress-list');
  list.innerHTML = STAGES.map((stage) => `<li data-stage="${stage}"><span class="dot"></span>${friendlyStage(stage)}</li>`).join('');
  const timer = setInterval(async () => {
    let done = false;
    try {
      const run = await api(`/api/productions/${currentProduction}`);
      const status = run?.run?.status;
      const current = run?.run?.currentStage;
      const currentIndex = STAGES.indexOf(current);
      document.querySelectorAll('#progress-list li').forEach((li, index) => {
        li.classList.toggle('done', index < currentIndex);
        li.classList.toggle('active', index === currentIndex);
      });
      if (status === 'PUBLISHED') {
        done = true;
        clearInterval(timer);
        await loadResult();
      }
    } catch {
      /* keep polling */
    }
    $('progress-note').textContent = done ? '' : 'Working on it. This can take a few minutes.';
  }, 2000);
}

async function loadResult() {
  const data = await api(`/api/productions/${currentProduction}/result`);
  const result = data.result;
  show('view-result');
  const player = $('video-player');
  player.src = result.videoUrl;
  $('download-btn').onclick = () => { window.location.href = `/api/artifacts/${currentProduction}/download`; };
  $('video-url').href = result.videoUrl;
  const meta = $('video-meta');
  meta.innerHTML = `
    <dt>Duration</dt><dd>${result.durationSeconds ? Math.round(result.durationSeconds / 60) + ' min' : '—'}</dd>
    <dt>Quality score</dt><dd>${result.qualityScore ?? '—'}</dd>
    <dt>Format</dt><dd>${result.format ?? 'mp4'}</dd>`;
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      if (link.dataset.nav === 'create') show('view-create');
      else loadDashboard();
    });
  });
  $('create-form').addEventListener('submit', createVideo);
  loadDashboard();
});
