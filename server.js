// server.js — Simple LMS backend
// Rules: first video is FREE, locked videos play a 20s PREVIEW, full access after PAYMENT.
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const PREVIEW_SECONDS = 20;

const VIDEO_DIR = path.join(__dirname, 'videos');
const PREVIEW_DIR = path.join(__dirname, 'previews');

app.use(cors());
app.use(express.json());
// Serve the frontend (one service hosts both API + site)
app.use(express.static(path.join(__dirname, 'frontend')));

// ---------- helpers ----------
function sign(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

function hasPurchased(userId, courseId) {
  const row = db
    .prepare("SELECT 1 FROM purchases WHERE user_id=? AND course_id=? AND status='paid'")
    .get(userId, courseId);
  return !!row;
}

// access level for a given video and user: 'full' | 'preview'
function accessFor(video, userId) {
  if (video.is_free) return 'full';
  if (userId && hasPurchased(userId, video.course_id)) return 'full';
  return 'preview';
}

// ---------- auth routes ----------
app.post('/api/register', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  if (password.length < 4) return res.status(400).json({ error: 'Password too short' });
  const exists = db.prepare('SELECT 1 FROM users WHERE email=?').get(email);
  if (exists) return res.status(409).json({ error: 'Email already registered' });

  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (email, password_hash) VALUES (?,?)').run(email, hash);
  const user = { id: info.lastInsertRowid, email };
  res.json({ token: sign(user), user: { id: user.id, email } });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ token: sign(user), user: { id: user.id, email: user.email } });
});

// ---------- course routes ----------
app.get('/api/courses', (req, res) => {
  const courses = db.prepare('SELECT * FROM courses ORDER BY id').all();
  res.json(courses);
});

// Course detail + per-video access. Auth is optional (works logged-out too).
app.get('/api/courses/:id', (req, res) => {
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  // try to read user from token if present (optional)
  let userId = null;
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) {
    try { userId = jwt.verify(h.slice(7), JWT_SECRET).id; } catch {}
  }

  const purchased = userId ? hasPurchased(userId, course.id) : false;
  const videos = db
    .prepare('SELECT id, course_id, title, position, is_free FROM videos WHERE course_id=? ORDER BY position')
    .all(course.id)
    .map(v => ({
      id: v.id,
      title: v.title,
      position: v.position,
      is_free: !!v.is_free,
      access: accessFor(v, userId),       // 'full' or 'preview'
      previewSeconds: PREVIEW_SECONDS,
    }));

  res.json({ ...course, purchased, videos });
});

// ---------- payment (MOCK) ----------
// Swap the body of this route for Stripe/Razorpay verification (see README).
app.post('/api/courses/:id/purchase', auth, (req, res) => {
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found' });

  // --- In real life you'd verify a payment signature here BEFORE recording it ---
  db.prepare(
    "INSERT OR IGNORE INTO purchases (user_id, course_id, amount, status) VALUES (?,?,?,'paid')"
  ).run(req.user.id, course.id, course.price);

  res.json({ ok: true, message: 'Payment successful — full access unlocked.' });
});

// ---------- video streaming (gated) ----------
// A <video> tag can't send an Authorization header, so the client first asks
// for a SHORT-LIVED (2 min) stream token, then puts it in the stream URL.
// This avoids leaking the long-lived session token in URLs.
app.get('/api/stream-token/:videoId', auth, (req, res) => {
  const token = jwt.sign({ id: req.user.id, sid: req.params.videoId }, JWT_SECRET, {
    expiresIn: '2m',
  });
  res.json({ streamToken: token });
});

app.get('/api/stream/:videoId', (req, res) => {
  // accept either Authorization header or ?st=<short token>
  let userId = null;
  const h = req.headers.authorization || '';
  const raw = h.startsWith('Bearer ') ? h.slice(7) : req.query.st;
  try {
    userId = jwt.verify(raw, JWT_SECRET).id;
  } catch {
    return res.status(401).json({ error: 'Login required' });
  }

  const video = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.videoId);
  if (!video) return res.status(404).json({ error: 'Video not found' });

  const access = accessFor(video, userId);

  // Decide which file to serve.
  let filePath = path.join(VIDEO_DIR, video.filename);
  if (access === 'preview') {
    // If a real trimmed preview exists (npm run make-previews), serve that — true protection.
    const previewFile = path.join(PREVIEW_DIR, video.filename);
    if (fs.existsSync(previewFile)) {
      filePath = previewFile;
    }
    // else: fall back to full file; the frontend enforces the 20s limit.
    res.setHeader('X-Access', 'preview');
  } else {
    res.setHeader('X-Access', 'full');
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Video file missing on server' });
  }
  streamWithRange(req, res, filePath);
});

// HTTP range support so the <video> tag can seek/buffer properly.
function streamWithRange(req, res, filePath) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');

  if (!range) {
    res.setHeader('Content-Length', total);
    return fs.createReadStream(filePath).pipe(res);
  }
  const match = /bytes=(\d+)-(\d*)/.exec(range);
  const start = match ? parseInt(match[1], 10) : 0;
  const end = match && match[2] ? parseInt(match[2], 10) : total - 1;
  if (start >= total) {
    res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
    return;
  }
  res.status(206);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  res.setHeader('Content-Length', end - start + 1);
  fs.createReadStream(filePath, { start, end }).pipe(res);
}

// health check
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// SPA fallback (any non-API route returns the app)
app.get(/^(?!\/api).*/, (_req, res) =>
  res.sendFile(path.join(__dirname, 'frontend', 'index.html'))
);

app.listen(PORT, () => console.log(`LMS running on http://localhost:${PORT}`));
