'use strict';

const $ = (id) => document.getElementById(id);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const LS = {
  files: 'ariyan-hosting-files',
  env: 'ariyan-hosting-env',
  domains: 'ariyan-hosting-domains',
  backups: 'ariyan-hosting-backups',
  settings: 'ariyan-hosting-settings',
  log: 'ariyan-hosting-log',
};

const DEMO_MAIN = `# Guild_glory_bot - demo (browser Pyodide)
print("Guild Glory Bot starting...")
name = input("Bot name [Guild_glory_bot]: ") or "Guild_glory_bot"
region = input("Region [BD]: ") or "BD"
print(f"[+] {name} ready | region={region}")
while True:
    cmd = input("guild> ").strip().lower()
    if cmd in ("quit", "exit", "stop"):
        print("[*] Stopped. Press START BOT again.")
        break
    if cmd == "ping":
        print("[+] pong")
    elif cmd == "status":
        print("[*] ONLINE | region=" + region)
    elif cmd == "help":
        print("ping | status | quit")
    elif cmd:
        print("[?] Unknown: " + cmd)
`;

const state = {
  ready: false,
  loading: false,
  running: false,
  startedAt: 0,
  pendingPrompt: null,
  shellMode: 'shell',
  activeFile: 'main.py',
  planMB: 256,
  uptimeBaseSec: 37 * 3600 + 13 * 3600,
  bootAt: Date.now(),
  matches: null,
};

let pyodide = null;

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function toast(message, isError = false) {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('error', Boolean(isError));
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

/* ------------------------- auth / gmail verify ------------------------- */
/* NOTE: GitHub Pages is static — no real email can be sent from here.
   The 6-digit code is shown on-screen in DEMO mode. Real email OTP needs
   the Oracle VM backend + SMTP (see deploy-oracle.sh). */

const ADMIN_EMAIL = 'orpon6697@gmail.com';
const ADMIN_PASSWORD_HASH = 'bf6de69d08fdfb16ee1490ada5279c016d98292c3538616d64a52fa675e4d123'; // hash only — password is never stored or shown in plain text
const LS_AUTH_USERS = 'ariyan-hosting-gmail-users';
const LS_AUTH_SESSION = 'ariyan-hosting-session';
const LS_AUTH_PENDING = 'ariyan-hosting-pending-code';

let authMode = 'login';
let verifiedEmail = '';

async function sha256Hex(text) {
  const str = String(text || '');
  try {
    if (crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {}
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'fx' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function loadGmailUsers() {
  const users = readJSON(LS_AUTH_USERS, {});
  return users && typeof users === 'object' ? users : {};
}
function saveGmailUsers(users) { writeJSON(LS_AUTH_USERS, users); }
function getSession() { return readJSON(LS_AUTH_SESSION, null); }
function setSession(session) {
  if (session) writeJSON(LS_AUTH_SESSION, session);
  else { try { localStorage.removeItem(LS_AUTH_SESSION); } catch {} }
}
function authMsg(message, ok = false) {
  const el = $('authMsg');
  if (!el) return;
  el.textContent = message || '';
  el.classList.toggle('ok', Boolean(ok));
}
function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim()); }

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === 'register';
  $('registerFields').classList.toggle('hidden', !isRegister);
  $('sendCodeBtn').classList.toggle('hidden', !isRegister);
  $('authSubmit').textContent = isRegister ? 'Create account' : 'Sign In';
  $('authSwitchBtn').textContent = isRegister ? 'Back to Sign In' : 'Create account — Verify Gmail by code';
  $('authTitle').textContent = isRegister ? 'Create account' : 'Sign in';
  $('authSub').textContent = isRegister ? 'Gmail-এ code পাঠান → Verify করুন → account তৈরি হবে' : 'আপনার Gmail দিয়ে সাইন ইন করুন';
  authMsg('');
}

async function sendVerificationCode() {
  const email = $('authEmail').value.trim().toLowerCase();
  if (!validEmail(email)) { authMsg('সঠিক Gmail দিন (যেমন name@gmail.com)'); return; }
  if (email === ADMIN_EMAIL.toLowerCase()) { authMsg('Admin Gmail শুধু Sign In-এর জন্য।'); return; }
  /* Real OTP backend (Oracle VM, see otp-backend/): code goes to the real inbox. */
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch('/api/auth/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.ok) {
        writeJSON(LS_AUTH_PENDING, { email, backend: true, expiresAt: Date.now() + 10 * 60 * 1000 });
        verifiedEmail = '';
        $('verifyCodeBtn').textContent = 'Verify';
        $('demoCodeBox').classList.add('hidden');
        authMsg('Code আপনার Gmail inbox-এ পাঠানো হয়েছে ✓ — চেক করুন।', true);
        toast('Verification code sent to ' + email);
        return;
      }
    }
  } catch {}
  /* Static GitHub Pages fallback: demo code on screen (no real email possible here). */
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const pending = { email, code, expiresAt: Date.now() + 10 * 60 * 1000 };
  writeJSON(LS_AUTH_PENDING, pending);
  verifiedEmail = '';
  $('verifyCodeBtn').textContent = 'Verify';
  $('demoCodeValue').textContent = code;
  $('demoCodeBox').classList.remove('hidden');
  authMsg('Demo mode: GitHub Pages থেকে আসল ইমেইল পাঠানো যায় না — code উপরে দেখানো হলো।', true);
  toast('Demo verification code shown on screen');
}

async function verifyCode() {
  const pending = readJSON(LS_AUTH_PENDING, null);
  const entered = $('authCode').value.trim();
  if (!pending) { authMsg('আগে "Send code to Gmail" চাপুন।'); return; }
  if (pending.backend) {
    if (Date.now() > pending.expiresAt) { authMsg('Code-এর মেয়াদ শেষ (10 min)। Resend করুন।'); return; }
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: pending.email, code: entered }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok) {
        verifiedEmail = pending.email;
        $('verifyCodeBtn').textContent = '✓ Verified';
        authMsg('Gmail verified ✓ — এখন password দিয়ে "Create account" চাপুন।', true);
      } else {
        authMsg((data && data.error) || 'ভুল code। আবার চেষ্টা করুন।');
      }
    } catch {
      authMsg('Backend পাওয়া যায়নি। আবার চেষ্টা করুন।');
    }
    return;
  }
  if (Date.now() > pending.expiresAt) { authMsg('Code-এর মেয়াদ শেষ (10 min)। Resend করুন।'); return; }
  if ($('authEmail').value.trim().toLowerCase() !== pending.email) { authMsg('Gmail প্রথমে যেটায় code পাঠানো হয়েছে সেটাই দিন।'); return; }
  if (entered !== pending.code) { authMsg('ভুল code। আবার চেষ্টা করুন।'); return; }
  verifiedEmail = pending.email;
  $('verifyCodeBtn').textContent = '✓ Verified';
  authMsg('Gmail verified ✓ — এখন password দিয়ে "Create account" চাপুন।', true);
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const email = $('authEmail').value.trim().toLowerCase();
  const password = $('authPassword').value || '';
  if (!validEmail(email)) { authMsg('সঠিক Gmail দিন।'); return; }
  if (authMode === 'register') {
    if (verifiedEmail !== email) { authMsg('আগে Gmail code Verify করুন।'); return; }
    if (password.length < 4) { authMsg('Password অন্তত 4 অক্ষরের দিন।'); return; }
    const users = loadGmailUsers();
    if (users[email]) { authMsg('এই Gmail দিয়ে account আগেই আছে — Sign In করুন।'); return; }
    users[email] = { passHash: await sha256Hex(password), verified: true, createdAt: Date.now() };
    saveGmailUsers(users);
    enterApp({ email, role: 'user' });
    return;
  }
  if (email === ADMIN_EMAIL.toLowerCase() && (await sha256Hex(password)) === ADMIN_PASSWORD_HASH) {
    enterApp({ email: ADMIN_EMAIL, role: 'admin' });
    return;
  }
  const user = loadGmailUsers()[email];
  if (!user || !user.verified) { authMsg('Account পাওয়া যায়নি — আগে "Create account" দিয়ে Gmail verify করুন।'); return; }
  if ((await sha256Hex(password)) !== user.passHash) { authMsg('ভুল password।'); return; }
  enterApp({ email, role: 'user' });
}

function enterApp(session) {
  setSession(session);
  $('loginScreen').classList.add('hidden');
  $('sessionChip').classList.remove('hidden');
  $('signOutBtn').classList.remove('hidden');
  $('sessionEmail').textContent = session.email + (session.role === 'admin' ? ' 👑' : '');
  const isAdmin = session.role === 'admin';
  $('adminTabBtn').classList.toggle('hidden', !isAdmin);
  if (isAdmin) renderAdminPanel();
  toast('Welcome' + (isAdmin ? ' Admin 👑' : ' ' + session.email));
}

function signOut() {
  setSession(null);
  verifiedEmail = '';
  $('sessionChip').classList.add('hidden');
  $('signOutBtn').classList.add('hidden');
  $('adminTabBtn').classList.add('hidden');
  switchTab('console');
  $('loginScreen').classList.remove('hidden');
  setAuthMode('login');
}

function renderAdminPanel() {
  const users = loadGmailUsers();
  const emails = Object.keys(users);
  const verified = emails.filter((e) => users[e] && users[e].verified).length;
  $('statUsers').textContent = String(emails.length + 1);
  $('statVerified').textContent = String(verified + 1);
  $('statRam').textContent = fmtRAM(state.planMB || 256);
  const box = $('adminUserList');
  box.innerHTML = '';
  const adminRow = document.createElement('div');
  adminRow.className = 'admin-row';
  adminRow.innerHTML = '<code>orpon6697@gmail.com</code><span class="pill pill-gold">ADMIN</span><span class="pill pill-cyan">✓ VERIFIED</span>';
  box.appendChild(adminRow);
  if (!emails.length) {
    const empty = document.createElement('p');
    empty.className = 'muted small';
    empty.textContent = 'এখনো কোনো normal user register করেনি (এই ব্রাউজারে)।';
    box.appendChild(empty);
  }
  emails.forEach((email) => {
    const u = users[email] || {};
    const row = document.createElement('div');
    row.className = 'admin-row';
    const code = document.createElement('code');
    code.textContent = email;
    const pill = document.createElement('span');
    pill.className = 'pill ' + (u.verified ? 'pill-cyan' : 'pill-gold');
    pill.textContent = u.verified ? '✓ VERIFIED' : 'PENDING';
    const date = document.createElement('span');
    date.className = 'muted small';
    date.textContent = u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chip';
    del.textContent = 'Delete';
    del.addEventListener('click', () => {
      const next = loadGmailUsers();
      delete next[email];
      saveGmailUsers(next);
      renderAdminPanel();
      toast('User deleted: ' + email);
    });
    const actions = document.createElement('span');
    actions.className = 'row-actions';
    actions.appendChild(del);
    row.append(code, pill, date, actions);
    box.appendChild(row);
  });
}

function bindAuth() {
  $('authForm').addEventListener('submit', handleAuthSubmit);
  $('authSwitchBtn').addEventListener('click', () => setAuthMode(authMode === 'register' ? 'login' : 'register'));
  $('sendCodeBtn').addEventListener('click', sendVerificationCode);
  $('resendCodeBtn').addEventListener('click', sendVerificationCode);
  $('verifyCodeBtn').addEventListener('click', verifyCode);
  $('signOutBtn').addEventListener('click', signOut);
  $('adminPlansBtn').addEventListener('click', () => $('plansModal').classList.remove('hidden'));
  $('adminConsoleBtn').addEventListener('click', () => switchTab('console'));
}

/* ------------------------------- tabs ------------------------------- */

function switchTab(name) {
  $$('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['console', 'files', 'environment', 'ai', 'domains', 'backups', 'settings', 'admin', 'more'].forEach((t) => {
    const panel = $('panel-' + t);
    if (panel) panel.classList.toggle('hidden', t !== name);
  });
  if (name === 'admin') renderAdminPanel();
}

/* ------------------------------ terminal ----------------------------- */

let logBuffer = '';
let saveTimer = null;
function append(text) {
  logBuffer += text;
  if (logBuffer.length > 300000) logBuffer = logBuffer.slice(-200000);
  const term = $('terminal');
  if (term) {
    const atBottom = term.scrollHeight - term.scrollTop - term.clientHeight < 80;
    term.textContent = logBuffer;
    if (atBottom) term.scrollTop = term.scrollHeight;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => writeJSON(LS.log, logBuffer.slice(-120000)), 400);
}

const BOT_CODE = String.raw`
_f = None
def _bot():
    global _f
    yield "Guild Glory Bot (demo)\n"
    name = yield "Bot name [Guild_glory_bot]: "
    name = (name or "Guild_glory_bot").strip() or "Guild_glory_bot"
    yield "[+] " + name + " ready | region=BD\n"
    while True:
        cmd = yield "guild> "
        cmd = (cmd or "").strip().lower()
        if cmd in ("quit", "exit", "stop"):
            yield "[*] Stopped. Press START BOT again.\n"
            return
        if cmd == "ping":
            yield "[+] pong\n"
        elif cmd == "status":
            yield "[*] ONLINE | region=BD\n"
        elif cmd == "help":
            yield "ping | status | quit\n"
        elif cmd:
            yield "[?] Unknown: " + cmd + "\n"
def new_bot():
    global _f
    _f = _bot()
    return _f
`;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

async function ensurePyodide() {
  if (state.ready) return pyodide;
  if (state.loading) {
    while (state.loading) await new Promise((r) => setTimeout(r, 120));
    return pyodide;
  }
  state.loading = true;
  append('[*] Loading Python runtime (Pyodide)...\n');
  try {
    if (typeof loadPyodide === 'undefined') {
      await loadScript('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');
    }
    pyodide = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/' });
    pyodide.setStdout({ batched: (t) => append(t + '\n') });
    pyodide.setStderr({ batched: (t) => append('[stderr] ' + t + '\n') });
    pyodide.runPython(BOT_CODE);
    state.ready = true;
    append('[+] Python runtime ready.\n');
  } catch (err) {
    append('[!] Runtime load failed: ' + (err && err.message ? err.message : err) + '\n');
    state.loading = false;
    throw err;
  }
  state.loading = false;
  return pyodide;
}

function setBotRunning(running) {
  state.running = Boolean(running);
  $('deployStatus').textContent = running ? 'Running' : 'Checking';
  $('consoleOnline').textContent = running ? 'ONLINE' : 'ONLINE';
}

async function startBot() {
  try {
    await ensurePyodide();
  } catch {
    return;
  }
  pyodide.runPython('new_bot()');
  state.pendingPrompt = null;
  setBotRunning(true);
  try {
    const prompt = pyodide.runPython('next(_f)');
    state.pendingPrompt = prompt == null ? null : String(prompt);
    if (state.pendingPrompt) append(state.pendingPrompt);
  } catch (err) {
    append('[!] ' + err.message + '\n');
    setBotRunning(false);
  }
}

function stopBot() {
  if (state.ready) {
    try { pyodide.runPython('_f = None'); } catch {}
  }
  state.pendingPrompt = null;
  setBotRunning(false);
  append('[*] Engine stopped.\n');
}

async function sendToBot(text) {
  append(text + '\n');
  state.pendingPrompt = null;
  try {
    const prompt = pyodide.runPython('_f.send(' + JSON.stringify(text) + ')');
    state.pendingPrompt = prompt == null ? null : String(prompt);
    if (state.pendingPrompt) append(state.pendingPrompt);
  } catch (err) {
    if (String(err && err.message).includes('StopIteration')) {
      setBotRunning(false);
    } else {
      append('[!] ' + err.message + '\n');
      setBotRunning(false);
    }
  }
}

function evalPython(text) {
  append('>>> ' + text + '\n');
  try {
    const result = pyodide.runPython(text);
    if (result !== undefined && result !== null) append(String(result) + '\n');
  } catch (err) {
    append('[stderr] ' + err.message + '\n');
  }
}

function listFilesText() {
  const files = loadFiles();
  return Object.keys(files).join('  ') + '\n';
}

async function handleShell(raw) {
  const text = String(raw || '').trim();
  if (!text) return;
  if (state.shellMode === 'app' && state.pendingPrompt && state.ready) {
    await sendToBot(text);
    return;
  }
  append('$ ' + text + '\n');
  const lower = text.toLowerCase();
  if (lower === 'clear') {
    logBuffer = '';
    $('terminal').textContent = '';
    writeJSON(LS.log, '');
    return;
  }
  if (lower === 'ls' || lower === 'dir') { append(listFilesText()); return; }
  if (lower === 'help') {
    append('Commands: ls, cat main.py, pip install -r requirements.txt, python main.py, clear, help, date, whoami\n');
    append('Or type any Python expression (REPL), or switch to "App input" while bot is running.\n');
    return;
  }
  if (lower === 'date') { append(new Date().toString() + '\n'); return; }
  if (lower === 'whoami') { append('guild_glory_bot (demo sandbox)\n'); return; }
  if (lower === 'cat main.py') { append((loadFiles()['main.py'] || '') + '\n'); return; }
  if (lower.startsWith('pip install')) {
    append('[pip] Installing from requirements.txt ... (demo)\n');
    append('[pip] Done — demo only, nothing was installed.\n');
    return;
  }
  if (lower === 'python main.py' || lower === 'python3 main.py') {
    await startBot();
    return;
  }
  if (!state.ready) {
    append('[*] Loading Python runtime first...\n');
    try {
      await ensurePyodide();
    } catch {
      return;
    }
    if (lower === 'python main.py' || lower === 'python3 main.py') {
      await startBot();
      return;
    }
  }
  if (state.pendingPrompt) {
    await sendToBot(text);
    return;
  }
  evalPython(text);
}

/* ------------------------------- files ------------------------------- */

function loadFiles() {
  const stored = readJSON(LS.files, null);
  if (stored && typeof stored === 'object' && stored['main.py']) return stored;
  return {
    'main.py': DEMO_MAIN,
    'requirements.txt': '# no dependencies for the demo bot\n',
    '.env.example': 'BOT_TOKEN=your_token_here\nREGION=BD\n',
  };
}

function renderFiles() {
  const files = loadFiles();
  const box = $('fileList');
  box.innerHTML = '';
  Object.keys(files).forEach((name) => {
    const row = document.createElement('div');
    row.className = 'file-row';
    const size = new Blob([files[name] || '']).size;
    row.innerHTML = '<span aria-hidden="true">▱</span><code></code><span class="muted small"></span>' +
      '<span class="row-actions"><button type="button" class="chip">Open</button></span>';
    row.querySelector('code').textContent = name;
    row.children[2].textContent = size + ' B';
    row.querySelector('button').addEventListener('click', () => {
      state.activeFile = name;
      $('fileEditor').value = files[name] || '';
      toast('Opened ' + name);
    });
    box.appendChild(row);
  });
}

/* -------------------------------- env -------------------------------- */

function loadEnv() {
  const stored = readJSON(LS.env, null);
  if (Array.isArray(stored)) return stored;
  return [
    { key: 'REGION', value: 'BD' },
    { key: 'BOT_NAME', value: 'Guild_glory_bot' },
  ];
}
function renderEnv() {
  const env = loadEnv();
  const box = $('envList');
  box.innerHTML = '';
  if (!env.length) box.innerHTML = '<p class="muted small">No variables yet.</p>';
  env.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'env-row';
    const code = document.createElement('code');
    code.textContent = item.key;
    const val = document.createElement('span');
    val.textContent = '= ' + item.value;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chip';
    del.textContent = 'Delete';
    del.addEventListener('click', () => {
      const next = loadEnv();
      next.splice(idx, 1);
      writeJSON(LS.env, next);
      renderEnv();
      toast('Variable deleted');
    });
    const actions = document.createElement('span');
    actions.className = 'row-actions';
    actions.appendChild(del);
    row.append(code, val, actions);
    box.appendChild(row);
  });
}

/* ------------------------------ domains ------------------------------ */

function loadDomains() {
  const stored = readJSON(LS.domains, null);
  if (Array.isArray(stored)) return stored;
  return [{ domain: 'guild-glory-bot — demo dashboard (GitHub Pages)', status: 'demo active' }];
}
function renderDomains() {
  const domains = loadDomains();
  const box = $('domainList');
  box.innerHTML = '';
  domains.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'domain-row';
    const name = document.createElement('code');
    name.textContent = item.domain;
    const status = document.createElement('span');
    status.className = 'pill pill-cyan';
    status.textContent = item.status || 'pending';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chip';
    del.textContent = 'Remove';
    del.addEventListener('click', () => {
      const next = loadDomains();
      next.splice(idx, 1);
      writeJSON(LS.domains, next);
      renderDomains();
      toast('Domain removed (demo list)');
    });
    const actions = document.createElement('span');
    actions.className = 'row-actions';
    actions.appendChild(del);
    row.append(name, status, actions);
    box.appendChild(row);
  });
}

/* ------------------------------ backups ------------------------------ */

function loadBackups() {
  const stored = readJSON(LS.backups, null);
  if (Array.isArray(stored)) return stored;
  return ['2026-12-05 guild-glory-bot snapshot', '2026-12-06 pre-deploy snapshot'];
}
function renderBackups() {
  const items = loadBackups();
  const box = $('backupList');
  box.innerHTML = '';
  if (!items.length) box.innerHTML = '<p class="muted small">No backups yet.</p>';
  items.forEach((label) => {
    const row = document.createElement('div');
    row.className = 'backup-row';
    const text = document.createElement('span');
    text.textContent = label;
    const pill = document.createElement('span');
    pill.className = 'pill pill-gold';
    pill.textContent = 'demo';
    row.append(text, pill);
    box.appendChild(row);
  });
}

/* ------------------------------ settings ----------------------------- */

function fmtRAM(mb) {
  if (mb >= 1024) {
    const gb = mb / 1024;
    return (Number.isInteger(gb) ? gb : gb.toFixed(1)) + ' GB';
  }
  return mb + ' MB';
}

function applyPlanMB(mb, save = false) {
  state.planMB = mb;
  $('ramLabel').textContent = fmtRAM(mb);
  $('modalRamLabel').textContent = fmtRAM(mb);
  $('ramRange').value = String(mb);
  $('modalRamRange').value = String(mb);
  updateMemDisplay();
  if (save) {
    const s = readJSON(LS.settings, {});
    s.ramMB = mb;
    writeJSON(LS.settings, s);
  }
}

function updateMemDisplay(usedMB) {
  const used = typeof usedMB === 'number' ? usedMB : state.memUsed || 177.9;
  const plan = state.planMB || 256;
  $('memVal').textContent = used.toFixed(1) + ' MB of ' + fmtRAM(plan);
  $('memBar').style.width = Math.max(2, Math.min(100, (used / plan) * 100)) + '%';
  $('ramPlanLabel').textContent = 'Plan RAM: ' + fmtRAM(plan) + (plan >= 16384 ? ' (16GB free option)' : plan >= 1024 ? ' upgraded' : ' (256MB free) → 16GB');
}

/* --------------------------- resource ticker -------------------------- */

state.memUsed = 177.9;
state.diskUsed = 51.8;
state.netDown = 886.1;

function tickResources() {
  const cpuPct = 20 + Math.random() * 14;
  const cpuCap = state.planMB >= 4096 ? 100 : 25;
  $('cpuVal').textContent = cpuPct.toFixed(1) + '% of ' + cpuCap + '%';
  $('cpuBar').style.width = Math.min(100, (cpuPct / cpuCap) * 100) + '%';

  state.memUsed = Math.max(120, Math.min(240, state.memUsed + (Math.random() - 0.5) * 18));
  updateMemDisplay(state.memUsed);

  state.diskUsed = Math.max(40, Math.min(90, state.diskUsed + (Math.random() - 0.5) * 1.2));
  $('diskVal').textContent = state.diskUsed.toFixed(1) + ' MB of 512 MB';
  $('diskBar').style.width = Math.min(100, (state.diskUsed / 512) * 100) + '%';

  state.netDown = Math.max(500, Math.min(1400, state.netDown + (Math.random() - 0.5) * 80));
  const up = Math.max(400, state.netDown * (0.8 + Math.random() * 0.3));
  $('netVal').textContent = '↓ ' + state.netDown.toFixed(1) + ' KB  ↑ ' + up.toFixed(1) + ' KB';
  $('netBar').style.width = Math.min(100, state.netDown / 15) + '%';
}

function tickUptime() {
  const sec = state.uptimeBaseSec + Math.floor((Date.now() - state.bootAt) / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  $('uptimeVal').textContent = d + 'd ' + String(h).padStart(2, '0') + 'h ' + String(m).padStart(2, '0') + 'm';
}

/* -------------------------------- bind ------------------------------- */

function bind() {
  $$('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.goto)));
  $$('[data-more]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.more)));

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('searchInput').focus();
    }
  });
  $('searchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const q = $('searchInput').value.trim().toLowerCase();
      switchTab('files');
      $$('.file-row').forEach((row) => {
        row.style.display = !q || row.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
      toast(q ? 'Filter: ' + q : 'Showing all files');
    }
  });

  $('askAiBtn').addEventListener('click', () => switchTab('ai'));
  $('shareBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied');
    } catch {
      toast('Copy this URL: ' + location.href);
    }
  });
  $('openStudioBtn').addEventListener('click', () => {
    window.open('https://orpon6697-cloud.github.io/ariyan-glory-landing/', '_blank', 'noopener');
  });
  $('deployMenuBtn').addEventListener('click', () => toast('Demo menu — use the tabs above'));

  const openResources = () => $('resourcesModal').classList.remove('hidden');
  const closeResources = () => $('resourcesModal').classList.add('hidden');
  $('adjustBtn').addEventListener('click', openResources);
  $('renewBtn').addEventListener('click', openResources);
  $('resourcesClose').addEventListener('click', closeResources);
  $('resourcesModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeResources(); });

  const openPlans = () => $('plansModal').classList.remove('hidden');
  const closePlans = () => $('plansModal').classList.add('hidden');
  $('plansClose').addEventListener('click', closePlans);
  $('plansModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closePlans(); });
  const morePlans = $('morePlansBtn');
  if (morePlans) morePlans.addEventListener('click', openPlans);

  $('startBtn').addEventListener('click', startBot);
  $('stopBtn').addEventListener('click', stopBot);
  $('restartBtn').addEventListener('click', async () => { stopBot(); await startBot(); });

  $$('.shell-tab').forEach((b) => b.addEventListener('click', () => {
    state.shellMode = b.dataset.shell;
    $$('.shell-tab').forEach((x) => x.classList.toggle('active', x === b));
    $('shellInput').focus();
  }));

  $('shellForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('shellInput');
    const value = input.value;
    input.value = '';
    handleShell(value);
    input.focus();
  });

  $('copyLogBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(logBuffer); toast('Log copied'); }
    catch { toast('Copy failed', true); }
  });
  $('clearLogBtn').addEventListener('click', () => {
    logBuffer = '';
    $('terminal').textContent = '';
    writeJSON(LS.log, '');
    toast('Console cleared');
  });
  $('downloadLogBtn').addEventListener('click', () => {
    const blob = new Blob([logBuffer || 'No log yet.\n'], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'guild-glory-bot.log';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const files = loadFiles();
    files['main.py'] = text;
    state.activeFile = 'main.py';
    writeJSON(LS.files, files);
    $('fileEditor').value = text;
    renderFiles();
    toast('Loaded ' + file.name + ' as main.py');
    e.target.value = '';
  });
  $('saveFileBtn').addEventListener('click', () => {
    const files = loadFiles();
    files[state.activeFile || 'main.py'] = $('fileEditor').value;
    writeJSON(LS.files, files);
    renderFiles();
    toast('Saved ' + (state.activeFile || 'main.py'));
  });
  $('clearFilesBtn').addEventListener('click', () => {
    if (!confirm('Clear all your demo files, env, domains, backups and console log?')) return;
    [LS.files, LS.env, LS.domains, LS.backups, LS.log].forEach((k) => {
      try { localStorage.removeItem(k); } catch {}
    });
    state.activeFile = 'main.py';
    logBuffer = '';
    $('terminal').textContent = '';
    $('fileEditor').value = DEMO_MAIN;
    renderFiles();
    renderEnv();
    renderDomains();
    renderBackups();
    append('Starting the console_\n[*] Workspace cleared. Fresh files loaded.\n');
    toast('My files cleared — workspace reset');
  });

  $('envAddBtn').addEventListener('click', () => {
    const key = $('envKey').value.trim();
    const value = $('envValue').value;
    if (!key) { toast('Enter a KEY', true); return; }
    const env = loadEnv();
    env.push({ key, value });
    writeJSON(LS.env, env);
    $('envKey').value = '';
    $('envValue').value = '';
    renderEnv();
    toast('Variable added (demo)');
  });

  $('domainAddBtn').addEventListener('click', () => {
    const domain = $('domainInput').value.trim();
    if (!domain) { toast('Enter a domain', true); return; }
    const domains = loadDomains();
    domains.push({ domain, status: 'pending DNS' });
    writeJSON(LS.domains, domains);
    $('domainInput').value = '';
    renderDomains();
    toast('Domain added to demo list — point DNS in real hosting');
  });

  $('backupBtn').addEventListener('click', () => {
    const items = loadBackups();
    const label = new Date().toISOString().slice(0, 10) + ' manual backup';
    items.unshift(label);
    writeJSON(LS.backups, items);
    renderBackups();
    toast('Backup created (demo)');
  });

  $('ramRange').addEventListener('input', (e) => applyPlanMB(Number(e.target.value)));
  $('modalRamRange').addEventListener('input', (e) => applyPlanMB(Number(e.target.value)));
  $('saveSettingsBtn').addEventListener('click', () => {
    const s = readJSON(LS.settings, {});
    s.name = $('deployNameInput').value.trim() || 'Guild_glory_bot';
    s.runtime = $('runtimeSelect').value;
    s.ramMB = state.planMB;
    writeJSON(LS.settings, s);
    $('deployName').textContent = s.name;
    $('sideProjectName').textContent = s.name;
    $('deployRuntimeLabel').textContent = s.runtime;
    toast('Settings saved — RAM plan: ' + fmtRAM(state.planMB));
  });
}

/* -------------------------------- boot ------------------------------- */

document.addEventListener('DOMContentLoaded', () => {
  const settings = readJSON(LS.settings, {});
  if (settings.name) {
    $('deployNameInput').value = settings.name;
    $('deployName').textContent = settings.name;
    $('sideProjectName').textContent = settings.name;
  }
  if (settings.runtime) {
    $('runtimeSelect').value = settings.runtime;
    $('deployRuntimeLabel').textContent = settings.runtime;
  }

  const files = loadFiles();
  $('fileEditor').value = files['main.py'] || DEMO_MAIN;

  const savedLog = readJSON(LS.log, '');
  if (typeof savedLog === 'string' && savedLog) logBuffer = savedLog;

  const renew = new Date(Date.now() + 4 * 86400000);
  $('renewDate').textContent = renew.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  $('consoleDate').textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  bind();
  bindAuth();
  setSession(null);
  $('loginScreen').classList.remove('hidden');
  setAuthMode('login');
  renderFiles();
  renderEnv();
  renderDomains();
  renderBackups();
  applyPlanMB(Number(settings.ramMB || 256));
  setBotRunning(false);
  tickResources();
  tickUptime();
  setInterval(tickResources, 2500);
  setInterval(tickUptime, 30000);

  if (!logBuffer) {
    append('Starting the console_\n');
    append('ARIYAN GLORY PRO hosting demo — bot-hosting style dashboard.\n');
    append('Commands: ls | cat main.py | python main.py | help\n');
    append('16GB free options: GitHub Codespaces 4-core/16GB (30h/mo) · HF Spaces CPU Basic 16GB · Oracle 24GB.\n');
  } else {
    $('terminal').textContent = logBuffer;
  }
});
