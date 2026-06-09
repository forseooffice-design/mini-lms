# Simple LMS (first video free · 20s preview · pay to unlock)

A small but complete Learning Management System.

- **Lesson 1 is free** for everyone (full video).
- **Other lessons play a 20-second preview**, then prompt to buy.
- **After payment, all lessons unlock** (full access).
- Email/password accounts (JWT), SQLite storage, gated video streaming.

Backend: Node.js + Express + SQLite. Frontend: plain HTML/CSS/JS (no build step).
The backend also serves the frontend, so **you can host the whole thing as one free service.**

---

## 1. Run it locally

```bash
npm install
npm run seed            # creates the demo course + 4 lessons
# put your videos in /videos as lesson1.mp4 ... lesson4.mp4
npm run make-previews   # OPTIONAL: real 20s preview clips (needs ffmpeg)
npm start               # http://localhost:4000
```

Open http://localhost:4000, sign up, and try it. Lesson 1 plays fully; lessons
2–4 stop at 20 seconds until you click **Buy** (payment is mocked, so it unlocks
instantly for testing).

> The repo ships with 4 short sample videos so it runs immediately. Replace the
> files in `/videos` with your own (keep the names, or edit `seed.js`).

---

## 2. How the 20-second rule works

There are two layers:

1. **Frontend cap** — for a locked lesson the player stops at 20s and blocks
   seeking past it. Works out of the box, no ffmpeg needed.
2. **Server-side preview file (recommended)** — `npm run make-previews` creates
   a real 20s clip in `/previews`. For unpaid users the server streams *that*
   file, so the full video never leaves the server. This is true protection.

If a preview file exists it's used automatically; otherwise it falls back to the
frontend cap.

---

## 3. Swap the mock payment for real money

The mock lives in `server.js` → `POST /api/courses/:id/purchase`. It just records
a paid purchase. To go live, verify a real payment **before** recording it.

**Razorpay (popular in India):** create an order on the server, open Razorpay
Checkout on the client, then in this route call `razorpay.payments.fetch()` /
verify the signature and only then `INSERT` the purchase.

**Stripe:** use Stripe Checkout; unlock from the `checkout.session.completed`
webhook (point the webhook at a new `/api/stripe-webhook` route) rather than
trusting the browser.

The frontend already calls the purchase endpoint after "payment", so you only
need to insert the provider's checkout step before that call.

---

## 4. Host it FREE

### Option A — Everything on Render (easiest, one service)

Render's free web service hosts backend **and** frontend together.

1. Push this folder to a **GitHub** repo.
2. Go to [render.com](https://render.com) → **New → Web Service** → pick the repo.
3. Settings:
   - **Build Command:** `npm install && npm run seed`
   - **Start Command:** `npm start`
   - **Environment variable:** `JWT_SECRET` = a long random string.
4. Deploy. Your app is live at `https://your-app.onrender.com`.

Notes:
- Render builds `better-sqlite3` automatically. If a host can't, the app falls
  back to Node's built-in SQLite, so it still runs.
- **Free tier sleeps** after inactivity (first request is slow) and has an
  **ephemeral disk** — the SQLite file resets on each deploy. For permanent data
  see "Persistence" below.
- ffmpeg isn't guaranteed on Render's Node runtime; if `make-previews` can't run
  there, the frontend 20s cap still protects previews. (Or commit the `/previews`
  files — they're included here.)

### Option B — Frontend on Netlify/Vercel + backend on Render

1. Deploy the backend on Render (as above) → note its URL.
2. In `frontend/app.js` set `const API = 'https://your-api.onrender.com';`
3. Deploy the `frontend/` folder to **Netlify** (drag-and-drop at
   app.netlify.com/drop) or **Vercel**. CORS is already enabled on the backend.

### Free alternatives to Render
- **Railway** / **Fly.io** / **Cyclic** for the backend (same start command).
- **GitHub Pages**, **Cloudflare Pages**, **Netlify**, **Vercel** for a separate frontend.

### Persistence (so data survives restarts)
Free containers wipe the disk on redeploy. To keep users/purchases:
- Attach a **Render persistent disk** and set `DB_PATH=/data/lms.db`, **or**
- Use a free hosted Postgres (**Neon**, **Supabase**) and replace the SQLite
  calls in `db.js` with a Postgres client.

### Hosting the video files
Sample clips are tiny and committed here. For real, larger courses, don't store
big videos in the app — upload them to free object storage (**Cloudflare R2**,
**Backblaze B2**, **Supabase Storage**) and stream/sign URLs from there. Keep the
same "free vs preview vs paid" decision in the backend before handing out a URL.

---

## 5. Project structure

```
server.js          Express API + gated streaming + serves frontend
db.js              SQLite (better-sqlite3, falls back to built-in node:sqlite)
seed.js            Creates the demo course + lessons
make-previews.js   Optional ffmpeg 20s preview generator
test.js            Integration test (node test.js)
frontend/          index.html, style.css, app.js  (no build step)
videos/            lesson1..4.mp4  (your course videos)
previews/          20s preview clips (auto-served to unpaid users)
```

## 6. API reference

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/register` | – | `{email,password}` → token |
| POST | `/api/login` | – | `{email,password}` → token |
| GET | `/api/courses` | – | list courses |
| GET | `/api/courses/:id` | optional | course + per-lesson `access` (`full`/`preview`) |
| POST | `/api/courses/:id/purchase` | yes | mock payment → unlock |
| GET | `/api/stream-token/:videoId` | yes | short-lived token for the player |
| GET | `/api/stream/:videoId?st=...` | token | streams full or preview file |

## 7. Security notes (read before going live)
- Set a strong `JWT_SECRET`.
- Put real payment verification in the purchase route (never trust the browser).
- Generate `/previews` so full videos are never sent to unpaid users.
- For high-value content, add expiring signed URLs / DRM — client-side caps alone
  can be bypassed by determined users.
```
