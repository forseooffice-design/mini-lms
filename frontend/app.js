// app.js — Simple LMS frontend
const API = ''; // same origin. If hosting frontend separately, set e.g. 'https://your-api.onrender.com'
const COURSE_ID = 1;

const state = {
  token: localStorage.getItem('token') || null,
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  course: null,
  current: null,        // current video object
  pendingAction: null,  // run after successful login
};

// ---------- tiny helpers ----------
const $ = sel => document.querySelector(sel);
const money = paise => '₹' + (paise / 100).toFixed(2);

async function api(path, { method = 'GET', body, authed } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (authed && state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(API + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

// ---------- auth UI ----------
let authMode = 'login';
function openAuth(mode = 'login') {
  authMode = mode;
  $('#authTitle').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('#authSwitchText').textContent = mode === 'login' ? 'No account?' : 'Already have one?';
  $('#authSwitch').textContent = mode === 'login' ? 'Create one' : 'Log in';
  $('#authError').classList.add('hidden');
  $('#authModal').classList.remove('hidden');
}
function closeAuth() { $('#authModal').classList.add('hidden'); }

$('#authSwitch').onclick = e => { e.preventDefault(); openAuth(authMode === 'login' ? 'register' : 'login'); };
$('#authClose').onclick = e => { e.preventDefault(); closeAuth(); };
$('#authSubmit').onclick = async () => {
  const email = $('#authEmail').value.trim();
  const password = $('#authPassword').value;
  try {
    const data = await api('/api/' + authMode, { method: 'POST', body: { email, password } });
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('token', state.token);
    localStorage.setItem('user', JSON.stringify(state.user));
    closeAuth();
    renderUser();
    await loadCourse();
    if (state.pendingAction) { const fn = state.pendingAction; state.pendingAction = null; fn(); }
  } catch (err) {
    const el = $('#authError');
    el.textContent = err.message;
    el.classList.remove('hidden');
  }
};

function logout() {
  state.token = null; state.user = null;
  localStorage.removeItem('token'); localStorage.removeItem('user');
  renderUser();
  loadCourse();
}

function renderUser() {
  const area = $('#userArea');
  if (state.user) {
    area.innerHTML = `<span class="email">${state.user.email}</span>
      <button class="btn ghost" id="logoutBtn">Log out</button>`;
    $('#logoutBtn').onclick = logout;
  } else {
    area.innerHTML = `<button class="btn ghost" id="loginBtn">Log in</button>`;
    $('#loginBtn').onclick = () => openAuth('login');
  }
}

// ---------- course + player ----------
async function loadCourse() {
  state.course = await api('/api/courses/' + COURSE_ID, { authed: true });
  // keep current selection if possible, else default to first video
  const keepId = state.current && state.current.id;
  state.current =
    state.course.videos.find(v => v.id === keepId) || state.course.videos[0];
  render();
}

function render() {
  const c = state.course;
  $('#app').innerHTML = `
    <div class="course-head">
      <h1>${c.title}</h1>
      <p>${c.description || ''}</p>
    </div>
    <div class="layout">
      <div>
        <div class="player-wrap" id="playerWrap"></div>
        <h3 class="now-title" id="nowTitle"></h3>
        <div id="buySlot"></div>
      </div>
      <div>
        <div class="lessons" id="lessons"></div>
      </div>
    </div>`;
  renderLessons();
  renderBuy();
  playCurrent();
}

function renderLessons() {
  const c = state.course;
  $('#lessons').innerHTML = c.videos
    .map(v => {
      const badge = v.is_free
        ? '<span class="badge free">FREE</span>'
        : v.access === 'full'
          ? '<span class="badge owned">OWNED</span>'
          : '<span class="badge locked">PREVIEW</span>';
      const active = state.current && v.id === state.current.id ? 'active' : '';
      return `<div class="lesson ${active}" data-id="${v.id}">
        <div class="num">${v.position}</div>
        <div class="meta"><div class="t">${v.title}</div></div>
        ${badge}
      </div>`;
    })
    .join('');
  $('#lessons').querySelectorAll('.lesson').forEach(el => {
    el.onclick = () => {
      state.current = state.course.videos.find(v => v.id == el.dataset.id);
      render();
    };
  });
}

function renderBuy() {
  const c = state.course;
  const slot = $('#buySlot');
  if (c.purchased) {
    slot.innerHTML = `<div class="buy-card owned">
      <div>✅ You own this course — full access to all lessons.</div></div>`;
    return;
  }
  slot.innerHTML = `<div class="buy-card">
      <div>Unlock all lessons</div>
      <div class="price">${money(c.price)}</div>
      <button class="btn primary" id="buyBtn">Buy now</button>
    </div>`;
  $('#buyBtn').onclick = purchase;
}

async function purchase() {
  if (!state.user) { state.pendingAction = purchase; return openAuth('login'); }
  const btn = $('#buyBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Processing…'; }
  try {
    // MOCK payment. Replace with Stripe/Razorpay flow (see README).
    await api(`/api/courses/${COURSE_ID}/purchase`, { method: 'POST', authed: true });
    toast('Payment successful — unlocked!');
    await loadCourse();
  } catch (err) {
    toast(err.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Buy now'; }
  }
}

// ---------- the gated player ----------
const PREVIEW_SECONDS = 20;

async function playCurrent() {
  const v = state.current;
  $('#nowTitle').textContent = v.title;
  const wrap = $('#playerWrap');

  if (!state.user) {
    wrap.innerHTML = `<div class="preview-banner full-block">
      <div class="tag">LOG IN TO WATCH</div>
      <button class="btn primary" style="max-width:200px" id="loginToWatch">Log in / Sign up</button>
    </div>`;
    $('#loginToWatch').onclick = () => { state.pendingAction = () => render(); openAuth('login'); };
    return;
  }

  // get a short-lived stream token, then build the video URL
  let streamToken;
  try {
    const r = await api('/api/stream-token/' + v.id, { authed: true });
    streamToken = r.streamToken;
  } catch (err) {
    wrap.innerHTML = `<div class="preview-banner full-block"><div>${err.message}</div></div>`;
    return;
  }

  const src = `${API}/api/stream/${v.id}?st=${encodeURIComponent(streamToken)}`;
  const isPreview = v.access === 'preview';

  wrap.innerHTML = `<video id="player" controls playsinline preload="metadata" src="${src}"></video>
    <div id="overlay"></div>`;
  const player = $('#player');

  if (!isPreview) return; // full access, nothing to enforce

  // ---- enforce the 20-second preview ----
  let blocked = false;
  const block = () => {
    if (blocked) return;
    blocked = true;
    player.pause();
    $('#overlay').className = 'preview-banner full-block';
    $('#overlay').innerHTML = `
      <div class="tag">PREVIEW ENDED</div>
      <div>Buy the course to keep watching.</div>
      <button class="btn primary" style="max-width:200px" id="overlayBuy">Unlock for ${money(state.course.price)}</button>`;
    $('#overlayBuy').onclick = purchase;
  };

  // small "preview" label while playing
  $('#overlay').className = 'preview-banner';
  $('#overlay').innerHTML = `<div class="tag">FREE ${PREVIEW_SECONDS}s PREVIEW</div>`;

  player.addEventListener('timeupdate', () => {
    if (player.currentTime >= PREVIEW_SECONDS) {
      player.currentTime = PREVIEW_SECONDS; // clamp
      block();
    }
  });
  // stop users from seeking past the preview window
  player.addEventListener('seeking', () => {
    if (player.currentTime > PREVIEW_SECONDS) {
      player.currentTime = PREVIEW_SECONDS;
      block();
    }
  });
}

// ---------- boot ----------
renderUser();
loadCourse().catch(err => {
  $('#app').innerHTML = `<p class="error">Could not load course: ${err.message}.
    Did you run <code>npm run seed</code> and start the server?</p>`;
});
