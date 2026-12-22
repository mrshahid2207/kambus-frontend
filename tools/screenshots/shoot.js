// Capture every rider and ops screen with demo data.
//
//   node shoot.js [rider] [parent] [driver] [admin]   (default: all four)
//
// Env: OUT (output folder, default out/shots), SCALE (device pixel ratio,
// default 2), WIDTH/HEIGHT (phone viewport, default 390x844).
// Start the demo backend first: ./start-backend.sh
// Each group prints the page errors and failed requests it saw.
const fs = require('fs');
const path = require('path');
const { open, login } = require('./harness');

const OUT = path.resolve(process.env.OUT || path.join(__dirname, 'out', 'shots'));
const SCALE = Number(process.env.SCALE || 2);
const PHONE = { width: Number(process.env.WIDTH || 390), height: Number(process.env.HEIGHT || 844), scale: SCALE };

function shooter(page, group) {
  const dir = path.join(OUT, group);
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  return async (name, { full = false, wait = 900 } = {}) => {
    await page.waitForTimeout(wait);
    await page.evaluate(() => document.querySelectorAll('.kambus-toast').forEach(t => t.remove())).catch(() => {});
    const file = path.join(dir, `${String(++n).padStart(2, '0')}_${name}.png`);
    await page.screenshot({ path: file, fullPage: full });
    console.log('  ', path.relative(OUT, file));
  };
}

const step = (page, js) => page.evaluate(js).catch(e => console.log('   step failed:', js.slice(0, 60), '-', e.message.split('\n')[0]));

function report(group, log) {
  const failed = [...new Set(log.failed)].filter(f => !/banner/.test(f));
  if (log.errors.length || failed.length) console.log(JSON.stringify({ group, pageErrors: log.errors, failedRequests: failed }, null, 1));
}

async function loginForm(page, base, user, { role } = {}) {
  await page.goto(base + '/index.html'); await page.waitForTimeout(900);
  if (role) await page.evaluate(r => setRole(r), role);
  await page.fill('#username', user);
  await page.fill('input[type=password]', 'pass123');
  await page.evaluate(() => document.querySelector('form').requestSubmit());
}

const groups = {
  async rider() {
    const s = await open('rider', PHONE); const { page, base } = s; const shot = shooter(page, 'rider');
    await page.goto(base + '/splash.html'); await shot('splash', { wait: 150 });
    await page.waitForURL(/index\.html/, { timeout: 8000 }).catch(() => page.goto(base + '/index.html'));
    await shot('login', { wait: 1200 });
    await loginForm(page, base, 'B24CS071');
    await page.waitForURL(/student\.html/, { timeout: 15000 }); await page.waitForTimeout(4000);
    await shot('student_home');
    await shot('student_home_full', { full: true, wait: 200 });
    for (const [name, js] of [
      ['menu', 'openStudentMenuDrawer()'],
      ['profile', 'closeStudentMenuDrawer(); openStudentProfileModal()'],
      ['bus_pass', 'closeStudentProfileModal(); togglePassModal()'],
      ['wait_request', 'togglePassModal(); openWaitModal()'],
      ['not_travelling', 'closeWaitModal(); openNotTravellingModal()'],
      ['missed_bus', 'closeNotTravellingModal(); openMissedBusModal()'],
      ['stop_change', 'closeMissedBusModal(); openTemporaryStopModal()'],
      ['driver_complaint', 'window.StopSelector && window.StopSelector.close && window.StopSelector.close(); openDriverComplaintModal()'],
      ['message_admin', 'closeDriverComplaintModal(); openMessageAdminModal()'],
      ['driver_polls', 'closeMessageAdminModal(); openDriverPollsModal()'],
      ['logout_confirm', 'closeDriverPollsModal(); openLogoutConfirmModal()'],
    ]) { await step(page, js); await shot(name); }
    await step(page, 'closeLogoutConfirmModal()');
    await page.click('.btn-bell').catch(() => {}); await shot('notifications');
    report('rider', s.log); await s.close();

    // A student with no bus or stop yet.
    const s2 = await open('rider', PHONE); const shot2 = shooter(s2.page, 'rider-unassigned');
    await loginForm(s2.page, s2.base, 'B24CS200');
    await s2.page.waitForURL(/student\.html/, { timeout: 15000 }); await s2.page.waitForTimeout(4000);
    await shot2('no_bus_assigned');
    report('rider-unassigned', s2.log); await s2.close();
  },

  async parent() {
    const d = await login('/auth/login/rider', { identifier: 'p-kulkarni', password: 'pass123', campus_code: 'dps' });
    if (!d.access_token) throw new Error('parent login failed: ' + JSON.stringify(d));
    const s = await open('rider', { ...PHONE, storage: { kambus_token: d.access_token, kambus_role: 'parent', kambus_user_id: String(d.user_id) } });
    const { page, base } = s; const shot = shooter(page, 'parent');
    await page.goto(base + '/parent.html'); await page.waitForTimeout(4500);
    await shot('live');
    await shot('live_full', { full: true, wait: 200 });
    await step(page, "window.parentApp.switchTab('history')"); await shot('history', { wait: 1500 });
    report('parent', s.log); await s.close();
  },

  async driver() {
    const s = await open('ops', PHONE); const { page, base } = s; const shot = shooter(page, 'driver');
    await page.goto(base + '/index.html'); await shot('login_driver', { wait: 1200 });
    await step(page, "setRole('admin')"); await shot('login_admin');
    await loginForm(page, base, '9000000011', { role: 'driver' });
    await page.waitForURL(/driver\.html/, { timeout: 15000 }); await page.waitForTimeout(4000);
    await step(page, "document.getElementById('trustedDeviceModal')?.classList.add('hidden')");
    await shot('trip_screen');
    await shot('trip_screen_full', { full: true, wait: 200 });
    for (const [name, js] of [
      ['pass_scanner', 'openPassScannerModal()'],
      ['sos', "document.getElementById('passScannerModal')?.classList.add('hidden'); openSosModal()"],
      ['detour', "document.getElementById('sosModal')?.classList.add('hidden'); openDetourModal()"],
    ]) { await step(page, js); await shot(name); }
    report('driver', s.log); await s.close();
  },

  async admin() {
    const SECTIONS = ['dashboard', 'today-operations', 'live-map', 'buses', 'drivers', 'students', 'routes', 'stops',
      'complaints', 'messages', 'notifications', 'alerts', 'temp-stop-logs', 'permanent-stop-requests',
      'geofence-logs', 'sessions', 'admins', 'activity-logs', 'search'];
    for (const [tag, size] of [['admin-phone', PHONE], ['admin-desktop', { width: 1440, height: 900, scale: 1 }]]) {
      const s = await open('ops', size); const { page, base } = s; const shot = shooter(page, tag);
      await loginForm(page, base, 'kitsw-admin-1', { role: 'admin' });
      await page.waitForURL(/admin\.html/, { timeout: 15000 }); await page.waitForTimeout(3000);
      for (const sec of SECTIONS) { await step(page, `window.KambusAdmin.showSection(${JSON.stringify(sec)})`); await shot(sec, { wait: 1600 }); }
      if (size.width < 800) { await step(page, 'window.KambusAdmin.toggleMobileSidebar()'); await shot('sidebar'); }
      report(tag, s.log); await s.close();
    }
  },
};

(async () => {
  const wanted = process.argv.slice(2);
  const names = wanted.length ? wanted : Object.keys(groups);
  for (const g of names) {
    if (!groups[g]) { console.error(`Unknown group "${g}". Use: ${Object.keys(groups).join(', ')}`); process.exit(2); }
    console.log(g);
    await groups[g]();
  }
  console.log('Saved to', OUT);
})().catch(e => { console.error(e); process.exit(1); });
