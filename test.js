// test.js — spins up the server and exercises the full flow, then exits.
const { spawn } = require('child_process');
const PORT = 4321;
const B = `http://localhost:${PORT}`;

const srv = spawn('node', ['server.js'], {
  env: { ...process.env, PORT, JWT_SECRET: 'testsecret', DB_PATH: '/tmp/test-lms.db' },
  stdio: 'inherit',
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const j = async (path, opts = {}) => {
  const r = await fetch(B + path, opts);
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
};
const ok = (cond, msg) => console.log((cond ? '  PASS ' : '  FAIL ') + msg);

(async () => {
  try {
    // wait for health
    for (let i = 0; i < 30; i++) {
      try { const h = await fetch(B + '/api/health'); if (h.ok) break; } catch {}
      await sleep(200);
    }

    const email = 'test' + Date.now() + '@x.com';
    const reg = await j('/api/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: '1234' }),
    });
    ok(reg.status === 200 && reg.body.token, 'register returns token');
    const token = reg.body.token;
    const AH = { Authorization: 'Bearer ' + token };

    console.log('\n-- BEFORE PURCHASE --');
    let c = await j('/api/courses/1', { headers: AH });
    ok(c.body.purchased === false, 'course not purchased yet');
    const v = Object.fromEntries(c.body.videos.map(x => [x.position, x.access]));
    ok(v[1] === 'full', 'lesson 1 (free) = full access');
    ok(v[2] === 'preview', 'lesson 2 (locked) = preview access');

    // free video should stream the FULL file
    let st = (await j('/api/stream-token/1', { headers: AH })).body.streamToken;
    let r = await fetch(`${B}/api/stream/1?st=${st}`);
    let freeBytes = (await r.arrayBuffer()).byteLength;
    ok(r.headers.get('x-access') === 'full', 'free video served as full');

    // locked video should stream the SHORT preview file
    st = (await j('/api/stream-token/2', { headers: AH })).body.streamToken;
    r = await fetch(`${B}/api/stream/2?st=${st}`);
    let prevBytes = (await r.arrayBuffer()).byteLength;
    ok(r.headers.get('x-access') === 'preview', 'locked video served as preview');
    ok(prevBytes < freeBytes, `preview file smaller than full (${prevBytes} < ${freeBytes})`);

    // unauthorized stream (no token) blocked
    r = await fetch(`${B}/api/stream/2`);
    ok(r.status === 401, 'stream without token blocked (401)');

    console.log('\n-- PURCHASE --');
    let p = await j('/api/courses/1/purchase', { method: 'POST', headers: AH });
    ok(p.status === 200 && p.body.ok, 'purchase succeeds');

    console.log('\n-- AFTER PURCHASE --');
    c = await j('/api/courses/1', { headers: AH });
    ok(c.body.purchased === true, 'course now purchased');
    const v2 = Object.fromEntries(c.body.videos.map(x => [x.position, x.access]));
    ok(v2[2] === 'full', 'lesson 2 now = full access');

    st = (await j('/api/stream-token/2', { headers: AH })).body.streamToken;
    r = await fetch(`${B}/api/stream/2?st=${st}`);
    let fullBytes = (await r.arrayBuffer()).byteLength;
    ok(r.headers.get('x-access') === 'full', 'locked video now served full');
    ok(fullBytes > prevBytes, `full file bigger than preview (${fullBytes} > ${prevBytes})`);

    // range request support (seek)
    r = await fetch(`${B}/api/stream/2?st=${st}`, { headers: { Range: 'bytes=0-99' } });
    ok(r.status === 206 && r.headers.get('content-range'), 'range/seek supported (206)');

    console.log('\n-- LOGIN --');
    let l = await j('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: '1234' }),
    });
    ok(l.status === 200 && l.body.token, 'login works');
    let bad = await j('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'wrong' }),
    });
    ok(bad.status === 401, 'wrong password rejected');

    console.log('\nAll done.');
  } catch (e) {
    console.error('TEST ERROR', e);
  } finally {
    srv.kill('SIGKILL');
    process.exit(0);
  }
})();
