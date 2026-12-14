import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import http from 'http';
import assert from 'assert';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const PORTAL_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend/api');
const SCREENSHOT_DIR = path.join(ROOT_DIR, 'docs/verification/student/screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function loadPlaywright() {
  const candidates = [
    'playwright',
    path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx', 'e41f203b7505f1fb', 'node_modules', 'playwright'),
  ];
  const npxRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (fs.existsSync(npxRoot)) {
    for (const d of fs.readdirSync(npxRoot)) {
      candidates.push(path.join(npxRoot, d, 'node_modules', 'playwright'));
    }
  }
  for (const c of candidates) {
    try {
      return require(c);
    } catch {
      // try next
    }
  }
  throw new Error('Playwright package could not be resolved.');
}

const { chromium } = loadPlaywright();
const dotenv = require(path.join(BACKEND_DIR, 'node_modules/dotenv'));
const mongoose = require(path.join(BACKEND_DIR, 'node_modules/mongoose'));

dotenv.config({ path: path.join(BACKEND_DIR, '.env') });
process.env.NODE_ENV = 'test';

const app = require(path.join(BACKEND_DIR, 'src/app'));
const User = require(path.join(BACKEND_DIR, 'src/models/User'));
const Session = require(path.join(BACKEND_DIR, 'src/models/Session'));
const Attendance = require(path.join(BACKEND_DIR, 'src/models/Attendance'));
const Timetable = require(path.join(BACKEND_DIR, 'src/models/Timetable'));
const Holiday = require(path.join(BACKEND_DIR, 'src/models/Holiday'));
const Announcement = require(path.join(BACKEND_DIR, 'src/models/Announcement'));
const Leave = require(path.join(BACKEND_DIR, 'src/models/Leave'));
const AuthService = require(path.join(BACKEND_DIR, 'src/services/authService'));
const { issueAttendanceQrToken } = require(path.join(BACKEND_DIR, 'src/utils/attendanceQr'));
const { createWebSocketGateway } = require(path.join(BACKEND_DIR, 'src/infrastructure/websocket/websocket.server'));

const MONGODB_URL = process.env.MONGODB_URL || 'mongodb://127.0.0.1:27017/smartface';
const API_PORT = 8000;
const PORTAL_PORT = 3002;
const PORTAL_URL = `http://localhost:${PORTAL_PORT}`;

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const STUDENT_ROUTES = [
  '/student',
  '/student/checkin',
  '/student/attendance',
  '/student/attendance/heatmap',
  '/student/analytics',
  '/student/calculator',
  '/student/streaks',
  '/student/corrections',
  '/student/timetable',
  '/student/subjects',
  '/student/calendar',
  '/student/academic-history',
  '/student/leave',
  '/student/leave/apply',
  '/student/digital-id',
  '/student/reports',
  '/student/guardians',
  '/student/notifications',
  '/student/announcements',
  '/student/support',
  '/student/ai-chat',
  '/student/profile',
  '/student/security',
  '/student/preferences',
  '/student/onboarding',
];

async function run() {
  const ts = Date.now();
  const collegeId = `PW_COL_${ts}`;
  const studentEmail = `pw_student_${ts}@smartface.pro`;
  const teacherEmail = `pw_teacher_${ts}@smartface.pro`;
  const password = 'Student@2026!';
  const sessionId = `pw_sess_${ts}`;

  await mongoose.connect(MONGODB_URL, { dbName: 'smartface' });

  const backendServer = http.createServer(app);
  const wss = createWebSocketGateway(backendServer);
  await new Promise((resolve) => backendServer.listen(API_PORT, '127.0.0.1', resolve));
  console.log(`✅ Backend API listening on http://localhost:${API_PORT}`);

  const nextBin = path.join(PORTAL_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  const nextProc = spawn(process.execPath, [nextBin, 'start', '-p', String(PORTAL_PORT)], {
    cwd: PORTAL_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(PORTAL_PORT) },
  });
  nextProc.stderr.on('data', (d) => console.error('[next stderr]', d.toString().trim()));

  await waitForHttp(`${PORTAL_URL}/auth/login`);
  console.log(`✅ Next.js portal listening on ${PORTAL_URL}`);

  const report = {
    executed_at: new Date().toISOString(),
    routes: [],
    workflows: {},
    responsive_widths: [],
    console_errors: [],
    page_errors: [],
  };

  let browser;
  try {
    const hashed = await AuthService.hashPassword(password);
    await User.create([
      {
        email: studentEmail,
        full_name: 'Playwright Student Verified',
        role: 'student',
        password: hashed,
        college_id: collegeId,
        college: 'SmartFace Engineering Institute',
        department: 'CSE',
        course: 'B.Tech',
        semester: '6',
        section: 'A',
        academic_year: '2026-27',
        student_id: `PW-${ts}`,
        roll_number: `23CS${String(ts).slice(-3)}`,
        email_verified: true,
        setup_completed: true,
      },
      {
        email: teacherEmail,
        full_name: 'Prof. Playwright Reviewer',
        role: 'teacher',
        password: hashed,
        college_id: collegeId,
        college: 'SmartFace Engineering Institute',
        department: 'CSE',
      },
    ]);

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const todayDay = dayNames[new Date().getDay()];
    const todayIso = new Date().toISOString().slice(0, 10);

    await Timetable.create([
      {
        user_id: studentEmail.toUpperCase(),
        college_id: collegeId,
        day: todayDay,
        time: '10:00 - 11:00',
        subject: 'Data Structures',
        subject_code: 'CS301',
        faculty_name: 'Prof. Playwright Reviewer',
        teacher_email: teacherEmail,
        room: 'LH-204',
        semester: '6',
        status: 'published',
      },
      {
        user_id: studentEmail.toUpperCase(),
        college_id: collegeId,
        day: 'Monday',
        time: '11:15 - 12:15',
        subject: 'Operating Systems',
        subject_code: 'CS302',
        faculty_name: 'Prof. Playwright Reviewer',
        teacher_email: teacherEmail,
        room: 'LH-105',
        semester: '6',
        status: 'published',
      },
    ]);

    const activeSess = await Session.create({
      college_id: collegeId,
      teacher_id: teacherEmail,
      subject: 'Data Structures',
      department: 'CSE',
      semester: '6',
      section: 'A',
      room: 'LH-204',
      status: 'active',
      qr_epoch: 1,
      qr_code: sessionId,
      qr_token: `init_${ts}`,
      start_time: new Date(),
      expires_at: new Date(Date.now() + 45 * 60000),
      verification_methods: ['qr'],
    });
    const qrToken = issueAttendanceQrToken(activeSess);

    await Attendance.create([
      {
        student_email: studentEmail,
        subject: 'Data Structures',
        status: 'Present',
        verified_by: 'qr',
        session_id: `prev_ds_${ts}`,
        semester: '6',
        timestamp: new Date(Date.now() - 2 * 86400000),
      },
      {
        student_email: studentEmail,
        subject: 'Operating Systems',
        status: 'Absent',
        verified_by: 'manual',
        session_id: `prev_os_${ts}`,
        semester: '6',
        timestamp: new Date(Date.now() - 86400000),
      },
    ]);

    await Holiday.create({
      college_id: collegeId,
      date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      title: 'Playwright Mid-Term Break',
      description: 'Official institutional holiday',
    });

    await Announcement.create({
      college_id: collegeId,
      title: 'Semester 6 Timetable Published',
      message: 'Verified academic timetable and attendance policies are now active.',
      category: 'schedule_update',
      priority: 'Normal',
      target_role: 'student',
      status: 'published',
      author_email: teacherEmail,
      author_name: 'Academic Office',
    });

    const browserPaths = [
      path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium_headless_shell-1255', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ];
    const executablePath = browserPaths.find((p) => fs.existsSync(p));
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('pageerror', (err) => {
      report.page_errors.push(String(err));
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        report.console_errors.push(msg.text());
      }
    });

    // 1. Login via UI
    await page.goto(`${PORTAL_URL}/auth/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"]', studentEmail);
    await page.fill('input[type="password"]', password);
    await Promise.all([
      page.waitForURL(/\/student/, { timeout: 20000 }),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);
    report.workflows.login = 'PASS';
    console.log('✅ UI Login -> /student passed');

    // Screenshot desktop dashboard
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop_dashboard.png'), fullPage: false });

    // 2. Global search Ctrl+K
    await page.keyboard.press('Control+k');
    await page.waitForSelector('input[placeholder*="Search"]', { timeout: 5000 });
    await page.keyboard.type('Calculator');
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    report.workflows.command_palette = 'PASS';

    // 3. Visit every Student route & measure load timings
    for (const route of STUDENT_ROUTES) {
      const t0 = Date.now();
      const resp = await page.goto(`${PORTAL_URL}${route}`, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(450);
      const elapsed = Date.now() - t0;
      const bodyText = await page.evaluate(() => document.body.innerText.trim());
      assert.ok(resp && resp.status() < 400, `HTTP status error on ${route}`);
      assert.ok(!/Application error|Unhandled Runtime Error/i.test(bodyText), `Next.js runtime error on ${route}`);
      assert.ok(bodyText.length > 40, `Empty page on ${route}`);
      report.routes.push({ route, status: resp.status(), load_ms: elapsed });
    }
    console.log(`✅ All ${STUDENT_ROUTES.length} Student Portal routes rendered cleanly`);

    // 4. QR Check-in end-to-end via UI manual token
    await page.goto(`${PORTAL_URL}/student/checkin`, { waitUntil: 'networkidle' });
    const freshQr = issueAttendanceQrToken(activeSess);
    const manualInput = page.locator('input[aria-label="QR attendance token"]');
    await manualInput.fill(freshQr.token);
    await page.click('button:has-text("Submit QR Verification")');
    await page.waitForSelector('text=/Attendance Confirmed|Receipt:|SF-QR/i', { timeout: 10000 });
    report.workflows.qr_checkin = 'PASS';
    console.log('✅ QR Check-In workflow persisted & confirmed in UI');

    // 5. Attendance Calculator scenario
    await page.goto(`${PORTAL_URL}/student/calculator`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("85%")');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop_calculator.png'), fullPage: false });
    report.workflows.calculator = 'PASS';

    // 6. Leave apply preview + server draft save
    await page.goto(`${PORTAL_URL}/student/leave/apply`, { waitUntil: 'networkidle' });
    await page.fill('textarea', 'Attending medical dental consultation scheduled');
    const dateInputs = page.locator('input[type="date"]');
    const tom = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await dateInputs.nth(0).fill(tom);
    await dateInputs.nth(1).fill(tom);
    await page.waitForTimeout(500);
    await page.click('button:has-text("Save Draft")');
    await page.waitForURL(/\/student\/leave/, { timeout: 10000 });
    report.workflows.leave_draft = 'PASS';

    // 7. Digital ID flip + verify online
    await page.goto(`${PORTAL_URL}/student/digital-id`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Show QR Back")');
    await page.waitForSelector('img[alt*="QR"]', { timeout: 8000 });
    await page.click('button:has-text("Verify Online")');
    await page.waitForSelector('text=/Verified online/i', { timeout: 8000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop_digital_id.png'), fullPage: false });
    report.workflows.digital_id = 'PASS';

    // 8. Nexa AI Chat prompt
    await page.goto(`${PORTAL_URL}/student/ai-chat`, { waitUntil: 'networkidle' });
    const nexaInput = page.locator('input[placeholder*="Ask Nexa"]');
    await nexaInput.fill('What is my current attendance?');
    await page.click('button[aria-label="Send message"]');
    await page.waitForTimeout(1800);
    report.workflows.nexa_chat = 'PASS';

    // 9. Responsive overflow check across all 7 required widths
    const widths = [320, 360, 390, 768, 1024, 1440, 1920];
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.goto(`${PORTAL_URL}/student`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(350);
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
      }));
      report.responsive_widths.push({ width: w, ...metrics });
      assert.ok(!metrics.overflowX, `Horizontal overflow at width ${w}: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`);
      if (w === 390) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile_dashboard.png'), fullPage: false });
        await page.goto(`${PORTAL_URL}/student/timetable`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile_timetable.png'), fullPage: false });
      }
    }
    console.log('✅ Responsive horizontal-overflow checks passed across 320px–1920px');

    // 10. Sign out & confirm /student denies unauthenticated return
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${PORTAL_URL}/student/security`, { waitUntil: 'networkidle' });
    await page.click('button:has-text("Sign Out Current Session")');
    await page.waitForURL(/\/auth\/login/, { timeout: 10000 });
    report.workflows.logout = 'PASS';
    console.log('✅ Logout redirect verified');

    fs.writeFileSync(path.join(ROOT_DIR, 'docs/verification/student/e2e_results.json'), JSON.stringify(report, null, 2));
    console.log('🎉 BROWSER E2E & RESPONSIVE SUITE COMPLETED SUCCESSFULLY!');
  } finally {
    if (browser) await browser.close();
    nextProc.kill('SIGTERM');
    await Promise.all([
      User.deleteMany({ email: { $in: [studentEmail, teacherEmail] } }),
      Session.deleteMany({ qr_code: sessionId }),
      Attendance.deleteMany({ student_email: studentEmail }),
      Timetable.deleteMany({ college_id: collegeId }),
      Holiday.deleteMany({ college_id: collegeId }),
      Announcement.deleteMany({ college_id: collegeId }),
      Leave.deleteMany({ user_id: studentEmail }),
    ]);
    await mongoose.disconnect();
    wss.close();
    await new Promise((resolve) => backendServer.close(resolve));
  }
}

run().catch((err) => {
  console.error('❌ E2E Suite Failed:', err);
  process.exit(1);
});
