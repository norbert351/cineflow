/* CINEFLOW Studio client. The editor owns drafts only. Provider calls and credentials stay server-side. */
let token = localStorage.getItem('cf_token') || '';
let selectedSceneId = null;
let scenes = JSON.parse(localStorage.getItem('cf_scenes') || '[]');
let timelineOrder = JSON.parse(localStorage.getItem('cf_timeline_order') || '[]');
let characters = JSON.parse(localStorage.getItem('cf_characters') || '[]');
let environments = JSON.parse(localStorage.getItem('cf_environments') || '[]');
let jobs = JSON.parse(localStorage.getItem('cf_image_jobs') || '[]');
let currentProjectId = localStorage.getItem('cf_project_id') || 'default';
const $ = (id) => document.getElementById(id);

function persist() {
  localStorage.setItem('cf_scenes', JSON.stringify(scenes));
  localStorage.setItem('cf_timeline_order', JSON.stringify(timelineOrder));
  localStorage.setItem('cf_characters', JSON.stringify(characters));
  localStorage.setItem('cf_environments', JSON.stringify(environments));
  localStorage.setItem('cf_image_jobs', JSON.stringify(jobs));
}
function toast(message, error = false) {
  const node = $('toast'); node.textContent = message; node.classList.toggle('error', error); node.classList.add('show');
  setTimeout(() => node.classList.remove('show'), 3200);
}
function show(view) {
  document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === 'view-' + view));
  document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.view === view));
  $('current-section').textContent = ({overview:'Overview','image-lab':'Image generation',characters:'Characters',environments:'Environments',storyboard:'Storyboard',timeline:'Timeline editor',assets:'Assets',jobs:'Generation jobs'})[view] || view;
  if (view === 'characters') { renderProfiles('character'); void loadProfiles('character'); }
  if (view === 'environments') { renderProfiles('environment'); void loadProfiles('environment'); }
  if (view === 'storyboard') renderScenes();
  if (view === 'timeline') renderTimeline();
  if (view === 'jobs') { renderJobs(); void loadJobs(); }
  if (view === 'assets') renderAssets();
  if (view === 'channel-intelligence') { $('ci-strategy').textContent = 'Enter a channel ID to view its approved strategy.'; $('ci-report').textContent = 'Enter a research run ID to load candidates.'; }
}
async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(path, { ...options, headers });
  const raw = await response.text();
  const data = raw ? JSON.parse(raw) : null;
  if (!response.ok) throw new Error(data?.message || data?.error || 'Request failed');
  return data;
}
async function ensureLogin() {
  if (token) return;
  const login = await api('/api/login', { method: 'POST', body: JSON.stringify({ userId: 'demo-user' }) });
  token = login.token; localStorage.setItem('cf_token', token);
}
function updateOverview() {
  $('stat-projects').textContent = '1';
  $('stat-jobs').textContent = jobs.length;
  $('stat-characters').textContent = characters.length;
  $('stat-environments').textContent = environments.length;
  const recent = jobs.slice(0, 4);
  $('recent-jobs').innerHTML = recent.length ? recent.map(jobRow).join('') : 'No generation jobs yet. Create your first frame in Image generation.';
}
function jobRow(job) {
  return '<div class="job-row"><div><strong>' + escapeHtml(job.model || 'Image generation') + '</strong><small>' + escapeHtml(job.prompt || job.jobId) + '</small></div><span class="job-status status-' + job.status + '">' + job.status + '</span>' + (['pending','running'].includes(job.status) ? '<button class="text-button cancel-image" data-id="' + job.jobId + '">Cancel</button>' : '') + '</div>';
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function estimateImage() {
  $('image-estimate').textContent = '$0.045';
}
function parseTraits(text) {
  const result = {};
  for (const line of text.split('\n')) {
    const split = line.indexOf(':');
    if (split > 0) result[line.slice(0, split).trim()] = line.slice(split + 1).trim();
  }
  return result;
}
async function loadProfiles(kind) {
  try {
    await ensureLogin();
    const route = kind === 'character' ? 'characters' : 'environments';
    const data = await api('/api/studio/' + route + '?projectId=' + encodeURIComponent(currentProjectId));
    const received = data.profiles || [];
    if (kind === 'character') characters = received;
    else environments = received;
    persist(); renderProfiles(kind); renderSceneSelectors(); updateOverview();
  } catch {
    // Keep local drafts usable when the API is not configured.
  }
}
function renderProfiles(kind) {
  const list = kind === 'character' ? characters : environments;
  const target = kind === 'character' ? 'character-list' : 'environment-list';
  const count = kind === 'character' ? 'character-count' : 'environment-count';
  $(count).textContent = list.length + ' PROFILES';
  $(target).classList.toggle('empty-state', list.length === 0);
  $(target).innerHTML = list.length ? list.map(item => '<article class="profile-card"><div class="profile-top"><strong>' + escapeHtml(item.name) + '</strong><span class="tag">V' + item.version + '</span></div><p>' + escapeHtml(item.description || 'No description') + '</p><div class="trait-list">' + Object.entries(item.canonicalTraits || {}).map(([k,v]) => '<span><b>' + escapeHtml(k) + '</b> ' + escapeHtml(v) + '</span>').join('') + '</div><small>' + (item.referenceAssetIds.length ? item.referenceAssetIds.length + ' reference assets' : 'No reference assets') + '</small><button class="text-button archive-profile" data-id="' + item.id + '" data-kind="' + kind + '">Archive</button></article>').join('') : (kind === 'character' ? 'No characters added yet.' : 'No environments added yet.');
  document.querySelectorAll('.archive-profile').forEach(btn => btn.addEventListener('click', async () => {
    const profileKind = btn.dataset.kind;
    try {
      await ensureLogin();
      await api('/api/studio/' + (profileKind === 'character' ? 'characters' : 'environments') + '/archive', {
        method: 'POST', body: JSON.stringify({ id: btn.dataset.id }),
      });
    } catch(error) { toast('Archive was kept in this browser only. ' + error.message, true); }
    const arr = profileKind === 'character' ? characters : environments;
    const i = arr.findIndex(x => x.id === btn.dataset.id); if (i >= 0) arr.splice(i, 1);
    persist(); renderProfiles(kind); renderSceneSelectors(); updateOverview();
  }));
}
function saveProfile(kind, event) {
  event.preventDefault();
  const form = event.target, data = new FormData(form);
  const profile = {
    id: kind + '_' + crypto.randomUUID().replace(/-/g, ''),
    name: String(data.get('name')).trim(), description: String(data.get('description') || ''),
    canonicalTraits: parseTraits(String(data.get('traits') || '')),
    referenceAssetIds: String(data.get('referenceAssetIds') || '').split(',').map(x => x.trim()).filter(Boolean),
    version: 1, createdAt: new Date().toISOString(),
  };
  if (!profile.name) return;
  (kind === 'character' ? characters : environments).push(profile);
  persist(); form.reset(); renderProfiles(kind); renderSceneSelectors(); updateOverview();
  toast(kind === 'character' ? 'Character profile saved to this browser draft.' : 'Environment profile saved to this browser draft.');
}
function renderSceneSelectors() {
  const char = $('scene-character'), env = $('scene-environment');
  if (!char || !env) return;
  char.innerHTML = '<option value="">No linked character</option>' + characters.map(x => '<option value="' + x.id + '">' + escapeHtml(x.name) + '</option>').join('');
  env.innerHTML = '<option value="">No linked environment</option>' + environments.map(x => '<option value="' + x.id + '">' + escapeHtml(x.name) + '</option>').join('');
}
async function loadDocument(type) {
  try {
    await ensureLogin();
    const data = await api('/api/studio/documents/' + type + '?projectId=' + encodeURIComponent(currentProjectId));
    const content = data.document?.content;
    if (type === 'storyboard' && Array.isArray(content)) {
      scenes = content; timelineOrder = scenes.map(x => x.id);
      selectedSceneId = scenes[0]?.id || null; persist(); renderScenes();
    }
    if (type === 'timeline' && content && Array.isArray(content.order)) {
      scenes = Array.isArray(content.scenes) ? content.scenes : scenes;
      timelineOrder = content.order; persist(); renderTimeline();
    }
  } catch { /* retain browser draft */ }
}
function renderScenes() {
  const list = $('scene-list');
  list.innerHTML = scenes.length ? scenes.map((scene, i) => '<button class="scene-card ' + (scene.id === selectedSceneId ? 'selected' : '') + '" data-id="' + scene.id + '"><span class="scene-number">SCENE ' + String(i+1).padStart(2,'0') + '</span><strong>' + escapeHtml(scene.title || 'Untitled scene') + '</strong><small>' + escapeHtml(scene.shot || 'Wide') + ' · ' + Number(scene.duration || 8) + ' sec</small><span class="scene-thumb">' + escapeHtml((scene.description || 'No visual description').slice(0,100)) + '</span></button>').join('') : '<div class="empty-state">Your storyboard is empty. Add the first scene to start building your sequence.</div>';
  list.querySelectorAll('.scene-card').forEach(btn => btn.addEventListener('click', () => selectScene(btn.dataset.id)));
  renderSceneSelectors();
  if (selectedSceneId && scenes.some(x => x.id === selectedSceneId)) fillSceneForm();
  else $('scene-form').reset();
}
function addScene() {
  const id = 'scene_' + crypto.randomUUID().replace(/-/g, '');
  scenes.push({ id, title: 'New scene', description: '', shot: 'Wide', movement: 'Static', duration: 8, transition: 'Cut', characterId: '', environmentId: '' });
  timelineOrder = scenes.map(x => x.id); selectedSceneId = id; persist(); renderScenes(); renderTimeline();
}
function selectScene(id) { selectedSceneId = id; renderScenes(); }
function fillSceneForm() {
  const scene = scenes.find(x => x.id === selectedSceneId); if (!scene) return;
  const form = $('scene-form');
  for (const key of ['title','description','shot','movement','duration','transition','characterId','environmentId']) if (form.elements[key]) form.elements[key].value = scene[key] ?? '';
  $('scene-index').textContent = 'SCENE ' + (scenes.findIndex(x => x.id === selectedSceneId) + 1);
}
function saveScene(event) {
  event.preventDefault();
  const scene = scenes.find(x => x.id === selectedSceneId); if (!scene) return;
  const form = new FormData(event.target);
  for (const key of ['title','description','shot','movement','transition','characterId','environmentId']) scene[key] = String(form.get(key) || '');
  scene.duration = Math.max(1, Number(form.get('duration') || 8));
  persist(); renderScenes(); renderTimeline();
  void api('/api/studio/documents/storyboard', { method: 'POST', body: JSON.stringify({ projectId: currentProjectId, content: scenes }) }).catch(() => {});
  toast('Scene draft saved.');
}
function deleteScene() {
  if (!selectedSceneId) return;
  scenes = scenes.filter(x => x.id !== selectedSceneId);
  timelineOrder = timelineOrder.filter(x => x !== selectedSceneId);
  selectedSceneId = scenes[0]?.id || null; persist(); renderScenes(); renderTimeline();
}
function renderTimeline() {
  const order = timelineOrder.filter(id => scenes.some(x => x.id === id));
  for (const scene of scenes) if (!order.includes(scene.id)) order.push(scene.id);
  timelineOrder = order;
  const total = order.reduce((sum,id) => sum + Number(scenes.find(x => x.id === id)?.duration || 0), 0);
  $('timeline-duration').textContent = formatTime(total);
  $('timeline-track').innerHTML = order.length ? order.map((id,i) => {
    const scene = scenes.find(x => x.id === id), width = Math.max(90, Number(scene.duration || 8) * 18);
    return '<div class="timeline-block ' + (selectedSceneId === id ? 'selected' : '') + '" style="width:' + width + 'px" data-id="' + id + '"><span>SCENE ' + (i+1) + '</span><strong>' + escapeHtml(scene.title || 'Untitled') + '</strong><small>' + scene.duration + 's</small><div class="block-controls"><button data-move="-1" data-id="' + id + '" aria-label="Move left">←</button><button data-move="1" data-id="' + id + '" aria-label="Move right">→</button></div></div>';
  }).join('') : '<div class="empty-state">Add scenes in Storyboard to build your timeline.</div>';
  $('timeline-track').querySelectorAll('.timeline-block').forEach(block => block.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    selectedSceneId = block.dataset.id; renderTimeline(); $('timeline-inspector').textContent = scenes.find(x => x.id === selectedSceneId)?.title || '';
  }));
  $('timeline-track').querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', (event) => {
    event.stopPropagation(); const index = timelineOrder.indexOf(button.dataset.id), next = index + Number(button.dataset.move);
    if (next < 0 || next >= timelineOrder.length) return;
    [timelineOrder[index], timelineOrder[next]] = [timelineOrder[next], timelineOrder[index]];
    persist(); renderTimeline();
  }));
  persist();
}
function formatTime(seconds) { return String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(Math.floor(seconds%60)).padStart(2,'0'); }
function renderAssets() {
  const ready = jobs.filter(job => job.url);
  $('asset-list').classList.toggle('empty-state', ready.length === 0);
  $('asset-list').innerHTML = ready.length
    ? '<div class="asset-grid">' + ready.map(job => '<article class="asset-card"><img src="' + escapeHtml(job.url) + '" alt="Generated image"><div><strong>' + escapeHtml(job.model || 'Generated image') + '</strong><small>' + escapeHtml(job.prompt || '') + '</small></div></article>').join('') + '</div>'
    : 'Generated images will appear here when their requests complete.';
}
async function loadJobs() {
  try {
    await ensureLogin();
    const data = await api('/api/studio/images?projectId=' + encodeURIComponent(currentProjectId));
    jobs = (data.jobs || []).map(job => ({
      jobId: job.jobId,
      status: job.status?.startsWith('q') ? 'pending' : job.status,
      model: job.model,
      prompt: job.request?.prompt || '',
      createdAt: job.createdAt,
      url: job.output?.url,
    }));
    persist(); updateOverview(); renderJobs(); renderAssets();
  } catch { /* local drafts remain available */ }
}
function renderJobs() {
  $('all-jobs').classList.toggle('empty-state', jobs.length === 0);
  $('all-jobs').innerHTML = jobs.length ? jobs.map(jobRow).join('') : 'No generation jobs yet.';
  document.querySelectorAll('.cancel-image').forEach(button => button.addEventListener('click', async () => {
    try {
      await ensureLogin();
      await api('/api/studio/images/' + encodeURIComponent(button.dataset.id) + '/cancel', { method: 'POST', body: '{}' });
      const job = jobs.find(item => item.jobId === button.dataset.id);
      if (job) job.status = 'cancelled';
      persist(); renderJobs(); updateOverview();
    } catch(error) { toast(error.message, true); }
  }));
}
async function createImage(event) {
  event.preventDefault();
  try {
    await ensureLogin();
    const form = new FormData(event.target);
    const prompt = String(form.get('prompt') || '').trim();
    const resolution = String(form.get('resolution') || '1k');
    const request = {
      prompt, negativePrompt: String(form.get('negativePrompt') || ''),
      aspectRatio: String(form.get('aspectRatio') || 'landscape'),
      resolution,
      referenceImageUrls: String(form.get('referenceImageUrls') || '').split('\n').map(x => x.trim()).filter(Boolean),
    };
    $('image-message').textContent = 'Submitting image request...';
    $('image-status').textContent = 'PENDING';
    const result = await api('/api/studio/images', { method: 'POST', body: JSON.stringify({
      projectId: currentProjectId, idempotencyKey: 'studio-' + crypto.randomUUID(),
      provider: 'byteplus',
      request, maxCostUsd: 0.07,
    })});
    const job = result.job || result;
    jobs.unshift({ jobId: job.jobId, status: job.status?.startsWith('q') ? 'pending' : (job.status || 'pending'), model: job.model || 'Seedream 5.0 Pro', prompt, createdAt: new Date().toISOString() });
    persist(); updateOverview(); renderJobs(); $('image-message').textContent = 'Image request submitted. You can leave this page while it runs.';
    pollImageJob(job.jobId);
  } catch(error) {
    $('image-message').textContent = error.message;
    $('image-status').textContent = 'ERROR';
    toast(error.message, true);
  }
}
async function pollImageJob(jobId) {
  for (let i=0; i<150; i++) {
    await new Promise(resolve => setTimeout(resolve, 2500));
    try {
      const data = await api('/api/studio/images/' + encodeURIComponent(jobId));
      const job = data.job || data;
      const local = jobs.find(x => x.jobId === jobId);
      if (local) local.status = job.status?.startsWith('q') ? 'pending' : job.status;
      $('image-status').textContent = String(job.status || 'running').toUpperCase();
      if (job.output?.url || job.outputUrl) {
        const url = job.output?.url || job.outputUrl;
        $('image-preview').innerHTML = '<img src="' + escapeHtml(url) + '" alt="Generated cinematic frame">';
        $('image-job-details').textContent = 'Completed · ' + (job.actualCostUsd ?? job.estimatedCostUsd ?? 'Cost pending') + ' USD';
        if (local) local.url = url;
        persist(); updateOverview(); renderJobs(); renderAssets(); return;
      }
      if (['failed','cancelled'].includes(job.status)) {
        $('image-job-details').textContent = job.error?.message || 'Generation did not complete.';
        persist(); renderJobs(); return;
      }
    } catch(error) { $('image-message').textContent = error.message; return; }
  }
  $('image-job-details').textContent = 'Still processing. Check Generation jobs for the latest status.';
}
function bind() {
  document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => show(btn.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(btn => btn.addEventListener('click', () => show(btn.dataset.go)));
  $('image-form').addEventListener('submit', createImage);
  $('image-form').elements.resolution.addEventListener('change', estimateImage);
  $('character-form').addEventListener('submit', e => saveProfile('character',e));
  $('environment-form').addEventListener('submit', e => saveProfile('environment',e));
  $('add-scene').addEventListener('click', addScene);
  $('scene-form').addEventListener('submit', saveScene);
  $('delete-scene').addEventListener('click', deleteScene);
  $('save-timeline').addEventListener('click', async () => { persist(); try { await ensureLogin(); await api('/api/studio/documents/timeline', { method: 'POST', body: JSON.stringify({ projectId: currentProjectId, content: { order: timelineOrder, scenes } }) }); toast('Timeline draft saved.'); } catch(error) { toast('Saved locally. API: ' + error.message, true); } });
  $('reset-timeline').addEventListener('click', () => { timelineOrder = scenes.map(x => x.id); persist(); renderTimeline(); });
  $('ci-start-research').addEventListener('click', async () => {
    try {
      await ensureLogin();
      const channelId = $('ci-channel-id').value.trim(), mode = $('ci-mode').value;
      const queries = $('ci-queries').value.split('\\n').map(value => value.trim()).filter(Boolean);
      if (!channelId) throw new Error('Enter a channel ID first.');
      if (!queries.length || queries.length > 5) throw new Error('Enter between one and five search queries.');
      const result = await api('/api/channel-intelligence/research', { method: 'POST', body: JSON.stringify({ channelId, mode, queries }) });
      $('ci-run-id').value = result.run.id;
      if (result.workflowTriggered) { toast('Research completed. Loading candidate report.'); $('ci-load-run').click(); }
      else toast('Research run created. ' + result.nextStep);
    } catch(error) { toast(error.message, true); }
  });
  $('ci-load-strategy').addEventListener('click', async () => {
    try {
      await ensureLogin();
      const channelId = $('ci-channel-id').value.trim();
      if (!channelId) throw new Error('Enter a channel ID first.');
      const data = await api('/api/channel-intelligence/strategies?channelId=' + encodeURIComponent(channelId));
      const active = data.active;
      $('ci-strategy').classList.toggle('empty-state', !active);
      $('ci-strategy').innerHTML = active
        ? '<article class="ci-card"><span class="tag">ACTIVE · V' + active.version + '</span><h3>' + escapeHtml(active.niche) + '</h3><p>' + escapeHtml(active.subNiche) + '</p><small>Audience: ' + escapeHtml(active.audience) + '</small><small>Approved: ' + escapeHtml(active.approvedAt) + '</small></article><h3>Strategy history</h3>' + data.strategies.map(item => '<div class="ci-history"><strong>V' + item.version + ' · ' + escapeHtml(item.niche) + '</strong><span>' + escapeHtml(item.status) + '</span></div>').join('')
        : 'No approved niche strategy exists for this channel yet. Complete channel research and approve a candidate before creating productions.';
    } catch(error) { toast(error.message, true); }
  });
  $('ci-load-run').addEventListener('click', async () => {
    try {
      await ensureLogin();
      const runId = $('ci-run-id').value.trim();
      if (!runId) throw new Error('Enter a research run ID first.');
      const data = await api('/api/channel-intelligence/run?runId=' + encodeURIComponent(runId)), run = data.run;
      $('ci-report').classList.toggle('empty-state', !run.candidates?.length);
      $('ci-report').innerHTML = '<p><strong>' + escapeHtml(run.status) + '</strong> · ' + escapeHtml(run.mode) + '</p>' + (run.candidates || []).map(candidate => '<article class="ci-card"><span class="tag">SCORE ' + Number(candidate.score ?? 0) + ' · ' + (candidate.evidenceReady ? 'EVIDENCE READY' : 'MORE EVIDENCE NEEDED') + '</span><h3>' + escapeHtml(candidate.niche) + '</h3><p>' + escapeHtml(candidate.subNiche) + '</p><p>' + escapeHtml(candidate.rationale) + '</p><small>Audience: ' + escapeHtml(candidate.audience) + '</small><small>Evidence records: ' + candidate.evidence.length + '</small>' + (run.status === 'awaiting_approval' && candidate.evidenceReady ? '<button class="button button-primary ci-approve" data-candidate="' + escapeHtml(candidate.id) + '">Approve this niche</button>' : '') + '</article>').join('');
      document.querySelectorAll('.ci-approve').forEach(button => button.addEventListener('click', async () => {
        if (!confirm('Approve this niche as the active channel strategy? This changes the channel strategy version.')) return;
        try {
          await api('/api/channel-intelligence/approve', { method: 'POST', body: JSON.stringify({ researchRunId: run.id, candidateId: button.dataset.candidate }) });
          toast('Channel niche approved.');
          $('ci-load-strategy').click(); $('ci-load-run').click();
        } catch(error) { toast(error.message, true); }
      }));
    } catch(error) { toast(error.message, true); }
  });
  $('new-project').addEventListener('click', () => toast('Project creation will be enabled when the project API is connected.'));
  renderSceneSelectors(); updateOverview(); estimateImage(); show('overview');
}
document.addEventListener('DOMContentLoaded', () => {
  bind();
  ensureLogin().then(() => {
    void loadJobs();
    void loadDocument('storyboard');
    void loadDocument('timeline');
    $('connection-state').textContent = 'API connected';
    $('connection-state').classList.add('connected');
  }).catch(() => {
    $('connection-state').textContent = 'API unavailable';
    $('connection-state').classList.add('disconnected');
  });
});
