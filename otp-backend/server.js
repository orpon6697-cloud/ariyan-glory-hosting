'use strict';
/**
 * ARIYAN HOSTING - real Gmail OTP backend (runs on Oracle VM, NOT on GitHub Pages).
 *
 * Setup (server-side secrets ONLY — never commit passwords to git):
 *   cd otp-backend && npm install
 *   SMTP_USER=your@gmail.com SMTP_PASS=your-16-char-gmail-app-password node server.js
 *
 * Gmail note: SMTP_PASS must be a Google "App Password"
 * (Google Account -> Security -> 2-Step Verification -> App passwords),
 * NOT your normal Gmail account password.
 *
 * Endpoints:
 *   POST /api/auth/send-otp    { email }        -> sends 6-digit code to the real inbox
 *   POST /api/auth/verify-otp  { email, code }  -> { ok:true } when correct
 *   GET  /health
 *
 * Frontend (GitHub Pages) calls same-origin /api/... first; when this backend
 * is behind the same domain (nginx proxy on the Oracle VM) real OTP works.
 * On plain GitHub Pages it falls back to the on-screen demo code.
 */

const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 20003);
const HOST = process.env.HOST || '127.0.0.1';
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const MAIL_FROM = process.env.MAIL_FROM || SMTP_USER;
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_GAP_MS = 60 * 1000;

const pending = new Map(); // email -> { hash, expiresAt, lastSentAt }

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) { reject(new Error('Request body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON body')); }
    });
  });
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

async function sendMail(email, code) {
  let nodemailer;
  try {
    nodemailer = require('nodemailer');
  } catch {
    throw new Error('nodemailer not installed — run: npm install (in otp-backend/)');
  }
  if (!SMTP_USER || !SMTP_PASS) {
    throw new Error('SMTP_USER / SMTP_PASS env vars are not set on the server');
  }
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  await transporter.sendMail({
    from: MAIL_FROM,
    to: email,
    subject: 'ARIYAN HOSTING - Your verification code',
    text: 'Your ARIYAN HOSTING verification code is: ' + code + '\n\nValid for 10 minutes. If you did not request this, ignore this email.',
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') return json(res, 204, { ok: true });
  if (req.method === 'GET' && (pathname === '/health' || pathname === '/api/health')) {
    return json(res, 200, { ok: true, service: 'ariyan-otp-backend' });
  }

  if (req.method === 'POST' && pathname === '/api/auth/send-otp') {
    let body;
    try { body = await readBody(req); } catch (err) { return json(res, 400, { ok: false, error: err.message }); }
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return json(res, 400, { ok: false, error: 'Invalid email' });
    const now = Date.now();
    const existing = pending.get(email);
    if (existing && now - existing.lastSentAt < RESEND_GAP_MS) {
      return json(res, 429, { ok: false, error: 'Please wait 60 seconds before resending.' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    try {
      await sendMail(email, code);
    } catch (err) {
      return json(res, 502, { ok: false, error: 'Mail send failed: ' + err.message });
    }
    pending.set(email, { hash: sha256(code), expiresAt: now + CODE_TTL_MS, lastSentAt: now });
    return json(res, 200, { ok: true, sent: true });
  }

  if (req.method === 'POST' && pathname === '/api/auth/verify-otp') {
    let body;
    try { body = await readBody(req); } catch (err) { return json(res, 400, { ok: false, error: err.message }); }
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const entry = pending.get(email);
    if (!entry) return json(res, 400, { ok: false, error: 'No code requested for this email. Send a code first.' });
    if (Date.now() > entry.expiresAt) {
      pending.delete(email);
      return json(res, 400, { ok: false, error: 'Code expired. Please resend.' });
    }
    if (sha256(code) !== entry.hash) return json(res, 401, { ok: false, error: 'Wrong code.' });
    pending.delete(email);
    return json(res, 200, { ok: true, verified: true });
  }

  return json(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log('ARIYAN OTP backend listening on http://%s:%d', HOST, PORT);
  console.log('SMTP: %s:%d user=%s', SMTP_HOST, SMTP_PORT, SMTP_USER ? '(set)' : '(NOT SET)');
});
