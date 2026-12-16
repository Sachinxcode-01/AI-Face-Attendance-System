import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const portalDir = path.resolve(import.meta.dirname, '..');

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(portalDir, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function(
    'exports',
    'require',
    'module',
    'window',
    'document',
    'localStorage',
    'process',
    'atob',
    'btoa',
    transpiled.outputText
  );
  const fakeRequire = (specifier) => {
    if (mocks[specifier]) return mocks[specifier];
    return {};
  };
  fn(
    mod.exports,
    fakeRequire,
    mod,
    mocks.window,
    mocks.document,
    mocks.localStorage,
    mocks.process || process,
    (s) => Buffer.from(s, 'base64').toString('utf8'),
    (s) => Buffer.from(s, 'utf8').toString('base64')
  );
  return mod.exports;
}

function makeFakeStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    _store: store,
  };
}

function makeFakeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.fakesig`;
}

// 1. Test lib/auth.ts functions directly
const fakeStorage = makeFakeStorage();
const cookiesWritten = [];
const fakeDoc = {
  get cookie() {
    return cookiesWritten.join('; ');
  },
  set cookie(val) {
    cookiesWritten.push(val);
  },
};
const authLib = loadTsModule('src/lib/auth.ts', {
  window: { location: { origin: 'https://portal.smartface.edu', protocol: 'https:' } },
  document: fakeDoc,
  localStorage: fakeStorage,
});

// Safe redirect validation against open redirects
assert.equal(authLib.getSafeRedirectPath('/student/attendance?tab=1', '/student'), '/student/attendance?tab=1');
assert.equal(authLib.getSafeRedirectPath('https://evil.com/phish', '/student'), '/student');
assert.equal(authLib.getSafeRedirectPath('//evil.com/phish', '/student'), '/student');
assert.equal(authLib.getSafeRedirectPath('/\\evil.com', '/student'), '/student');
assert.equal(authLib.getSafeRedirectPath('', '/auth/login'), '/auth/login');
assert.equal(authLib.getSafeRedirectPath(null, '/auth/login'), '/auth/login');

// Unified role redirect path mapping for all 5 core + extended institutional roles
assert.equal(authLib.getRoleRedirectPath('student'), '/student');
assert.equal(authLib.getRoleRedirectPath('teacher'), '/teacher');
assert.equal(authLib.getRoleRedirectPath('admin'), '/admin');
assert.equal(authLib.getRoleRedirectPath('parent'), '/parent');
assert.equal(authLib.getRoleRedirectPath('super_admin'), '/admin/super-admin');
assert.equal(authLib.getRoleRedirectPath('hod'), '/admin');
assert.equal(authLib.getRoleRedirectPath('principal'), '/admin');
assert.equal(authLib.getRoleRedirectPath('management'), '/admin');
assert.equal(authLib.getRoleRedirectPath('staff'), '/student');
assert.equal(authLib.getRoleRedirectPath('unknown_role'), '/auth/select-workspace');

// Workspace pending cookie/localStorage lifecycle
const jwtActive = makeFakeJwt({ role: 'teacher', exp: Math.floor(Date.now() / 1000) + 3600 });
authLib.setAuthCookies(
  jwtActive,
  null,
  { id: 'u1', name: 'Prof Rao', email: 'rao@inst.edu', role: null, avatar: '' },
  false,
  { workspacePending: true, accountState: 'active', workspaces: [{ id: 'inst1::teacher' }, { id: 'inst1::parent' }] }
);
assert.equal(fakeStorage.getItem('sf_workspace_pending'), '1');
assert.equal(fakeStorage.getItem('sf_role'), null);
assert.equal(authLib.getStoredWorkspaces().length, 2);

authLib.clearAuth();
assert.equal(fakeStorage.getItem('sf_token'), null);
assert.equal(fakeStorage.getItem('sf_workspace_id'), null);
assert.equal(fakeStorage.getItem('sf_workspace_pending'), null);
assert.equal(fakeStorage.getItem('sf_workspaces'), null);

// 2. Test middleware.ts route & workspace guards directly
const redirects = [];
const nextMock = {
  NextResponse: {
    redirect: (url) => ({ type: 'redirect', pathname: url.pathname, search: url.search, cookies: { delete: () => {} } }),
    next: () => ({ type: 'next' }),
  },
};
const mw = loadTsModule('src/middleware.ts', {
  'next/server': nextMock,
  process: { ...process, env: {} },
});

function makeRequest(pathname, cookiesMap = {}) {
  const url = new URL(`https://portal.smartface.edu${pathname}`);
  return {
    url: url.toString(),
    nextUrl: {
      pathname,
      searchParams: url.searchParams,
      clone() {
        return new URL(`https://portal.smartface.edu${pathname}`);
      },
    },
    cookies: {
      get: (k) => (k in cookiesMap ? { value: cookiesMap[k] } : undefined),
    },
  };
}

// Unauthenticated -> /auth/login
const unauthRes = await mw.middleware(makeRequest('/teacher/classes'));
assert.equal(unauthRes.type, 'redirect');
assert.equal(unauthRes.pathname, '/auth/login');

// Pre-workspace token (workspace_pending) -> /auth/select-workspace (no infinite loop on /auth/select-workspace)
const pendingJwt = makeFakeJwt({ workspace_pending: true, exp: Math.floor(Date.now() / 1000) + 3600 });
const pendingDash = await mw.middleware(makeRequest('/teacher', { sf_token: pendingJwt, sf_workspace_pending: '1' }));
assert.equal(pendingDash.type, 'redirect');
assert.equal(pendingDash.pathname, '/auth/select-workspace');

const pendingSelPage = await mw.middleware(makeRequest('/auth/select-workspace', { sf_token: pendingJwt, sf_workspace_pending: '1' }));
assert.equal(pendingSelPage.type, 'next');

// 0-workspace pending state -> /auth/pending-access
const zeroWs = await mw.middleware(
  makeRequest('/student', { sf_token: pendingJwt, sf_workspace_pending: '1', sf_account_state: 'invitation_required' })
);
assert.equal(zeroWs.type, 'redirect');
assert.equal(zeroWs.pathname, '/auth/pending-access');

// Student blocked from Admin & Teacher routes -> redirected to /student
const studentJwt = makeFakeJwt({ role: 'student', exp: Math.floor(Date.now() / 1000) + 3600 });
const studentOnAdmin = await mw.middleware(makeRequest('/admin/users', { sf_token: studentJwt }));
assert.equal(studentOnAdmin.type, 'redirect');
assert.equal(studentOnAdmin.pathname, '/student');

// Admin & Super Admin allowed on /admin
const superAdminJwt = makeFakeJwt({ role: 'super_admin', exp: Math.floor(Date.now() / 1000) + 3600 });
const superOk = await mw.middleware(makeRequest('/admin/super-admin', { sf_token: superAdminJwt }));
assert.equal(superOk.type, 'next');

// Login page contains no pre-login role buttons/selectors
const loginPageSrc = fs.readFileSync(path.join(portalDir, 'src/app/auth/login/page.tsx'), 'utf8');
assert.ok(!loginPageSrc.includes('Select Your Role'), 'Unified login page must not render pre-login role selector');
assert.ok(loginPageSrc.includes('Welcome back to SmartFace'), 'Unified login page must include Welcome back to SmartFace');

// Register page removes unrestricted public role switcher and accepts invitation_code
const regPageSrc = fs.readFileSync(path.join(portalDir, 'src/app/auth/register/page.tsx'), 'utf8');
assert.ok(regPageSrc.includes('invitation_code'), 'Registration page must support invitation_code');
assert.ok(!regPageSrc.includes("setRole('admin')"), 'Registration page must not expose public admin assignment');

console.log('✅ All portal unified-auth unit assertions passed (' + redirects.length + ' extra traces).');
