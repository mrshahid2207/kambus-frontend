// Shared Playwright harness: serves an app's assets over http, sends its API
// calls to the local demo backend (start-backend.sh), and fakes the live socket
// and map tiles so screenshots need no internet.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const BACKEND = 'http://127.0.0.1:8765';
let queue = Promise.resolve();
const REPO = path.resolve(__dirname, '..', '..');
const ROOTS = {
  rider: path.resolve(process.env.RIDER_ASSETS || path.join(REPO, 'kambus-rider/app/src/main/assets')),
  ops: path.resolve(process.env.OPS_ASSETS || path.join(REPO, 'kambus-ops/app/src/main/assets')),
};
const DB = path.join(__dirname, 'out', 'kambus-demo.db');
const PYTHON = process.env.PYTHON || 'python3';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.json': 'application/json', '.webmanifest': 'application/json' };
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#EEF0EA"/>` +
  `<path d="M0 64H256M0 192H256M64 0V256M192 0V256" stroke="#FFFFFF" stroke-width="6"/>` +
  `<path d="M0 128H256M128 0V256" stroke="#F8E8B8" stroke-width="9"/><rect x="150" y="20" width="30" height="30" fill="#D9E8D2"/></svg>`;

function serve(app) {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(ROOTS[app], decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!p.startsWith(ROOTS[app]) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); return rsp.end('nf'); }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(rsp);
    }).listen(0, '127.0.0.1', () => res({ srv, base: `http://127.0.0.1:${srv.address().port}` }));
  });
}

function freshen() {
  require('child_process').execFileSync(PYTHON, [path.join(__dirname, 'freshen.py'), DB]);
}

async function open(app, { width = 390, height = 844, scale = 1, storage = null } = {}) {
  freshen();
  const { srv, base } = await serve(app);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: width < 800, isMobile: width < 800,
    permissions: ['geolocation'], geolocation: { latitude: 18.0180, longitude: 79.5522 } });
  const log = { errors: [], failed: [], console: [], api: [] };
  await ctx.route('https://kambus-backend.onrender.com/**', async route => {
    const req = route.request();
    const u = new URL(req.url());
    let release; const prev = queue; queue = new Promise(r => (release = r)); await prev;
    try {
      const r = await fetch(BACKEND + u.pathname + u.search, { method: req.method(), headers: { ...req.headers(), host: '127.0.0.1:8765' },
        body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postDataBuffer() });
      const body = Buffer.from(await r.arrayBuffer());
      if (r.status >= 400) log.failed.push(`${r.status} ${req.method()} ${u.pathname}`);
      log.api.push({ m: req.method(), p: u.pathname + u.search, s: r.status, req: (req.postData() || '').slice(0, 300), res: body.toString('utf8').slice(0, 400) });
      await route.fulfill({ status: r.status, body, headers: { 'content-type': r.headers.get('content-type') || 'application/json', 'access-control-allow-origin': '*' } });
    } catch (e) { log.failed.push(`ERR ${u.pathname} ${e.message}`); await route.abort().catch(() => {}); }
    finally { release(); }
  });
  await ctx.route(/tile\.openstreetmap\.org/, r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: TILE }));
  await ctx.route(/router\.project-osrm|kambus-orsm|nominatim/, r => r.abort());
  await ctx.routeWebSocket(/kambus-backend\.onrender\.com/, ws => { ws.onMessage(m => { if (m === 'ping') ws.send('pong'); }); });
  await ctx.addInitScript(() => { window.KAMBUS_API_BASE = 'https://kambus-backend.onrender.com'; });
  if (storage) await ctx.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  const page = await ctx.newPage();
  page.on('pageerror', e => log.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') log.console.push(m.text().slice(0, 160)); });
  page.on('requestfailed', r => { const u = r.url(); if (!/osrm|orsm/.test(u)) log.failed.push('FAIL ' + u.slice(0, 120)); });
  return { browser, ctx, page, base, log, close: async () => { await browser.close(); srv.close(); } };
}

async function login(apiPath, body) {
  const r = await fetch(BACKEND + apiPath, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

module.exports = { open, login, BACKEND, freshen };
