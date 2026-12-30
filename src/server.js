import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { getConfig } from './config.js';
import { replyFor } from './bot.js';
import { verifySignature, safeEqual, extractMessages, MemoryControl, createSender, createAI } from './whatsapp.js';

const ASSETS = {
  '/': { file: '../public/index.html', type: 'text/html; charset=utf-8' },
  '/assets/logo.svg': { file: '../assets/logo.svg', type: 'image/svg+xml' },
  '/assets/icon.svg': { file: '../assets/icon.svg', type: 'image/svg+xml' },
  '/assets/nexus.css': { file: '../public/nexus.css', type: 'text/css; charset=utf-8' },
  '/assets/nexus.js': { file: '../public/nexus.js', type: 'text/javascript; charset=utf-8' }
};
const MAX_BODY = 256 * 1024;
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body, contentType = 'application/json; charset=utf-8') {
  const data = contentType.startsWith('application/json') ? JSON.stringify(body) : body;
  res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
  });
  res.end(data);
}
async function readBody(req) {
  if (Number(req.headers['content-length']) > MAX_BODY) throw new HttpError(413, 'Payload too large');
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Payload too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function parseJson(raw) {
  try { return JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
}
function jsonRequired(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'JSON required');
}
function logSafe(log, data) {
  if (typeof log === 'function') log(data);
}

export function createServer(config, { sender = createSender(config), askAI = createAI(config), now = Date.now, log = console.log } = {}) {
  const control = new MemoryControl({ now, privacyKey: config.appSecret });
  const metrics = { received: 0, accepted: 0, duplicate: 0, ignored: 0, delivered: 0, failed: 0 };
  const replyContext = { supportUrl: config.supportUrl, aiEnabled: config.aiEnabled, askAI };
  const queue = [];
  let active = 0;
  function pump() {
    while (active < 4 && queue.length) {
      const message = queue.shift();
      active++;
      void (async () => {
        try {
          const reply = await replyFor(message.text, replyContext);
          if (reply) { await sender(message.from, reply); metrics.delivered++; }
          else metrics.ignored++;
        } catch { metrics.failed++; logSafe(log, { event: 'reply_failed', count: metrics.failed }); }
        finally { active--; pump(); }
      })();
    }
  }
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return send(res, 200, { ok: true, service: 'GOBLIN NEXUS', mode: config.mode, providerConfigured: config.mode === 'live', aiConfigured: Boolean(config.aiEnabled), version: '1.0.0' });
      }
      if (req.method === 'GET' && url.pathname === '/api/demo/status' && config.mode === 'demo') {
        return send(res, 200, { mode: 'demo', outbound: false, ai: false, metrics });
      }
      if (req.method === 'GET' && Object.hasOwn(ASSETS, url.pathname)) {
        if (url.pathname === '/' && config.mode === 'live') return send(res, 200, { ok: true, service: 'GOBLIN NEXUS', mode: 'live', webhook: '/webhook' });
        const asset = ASSETS[url.pathname];
        try { return send(res, 200, await readFile(new URL(asset.file, import.meta.url)), asset.type); }
        catch { return send(res, 404, { error: 'Asset unavailable' }); }
      }
      if (url.pathname === '/api/demo/reply' && req.method === 'POST' && config.mode === 'demo') {
        jsonRequired(req);
        // A demo is always isolated: no live AI, messaging, sender ID, or real contacts.
        const body = parseJson(await readBody(req));
        if (typeof body?.text !== 'string' || !body.text.trim() || body.text.length > 4000) throw new HttpError(400, 'Provide a message from 1 to 4000 characters');
        return send(res, 200, { reply: await replyFor(body.text, { supportUrl: '', aiEnabled: false, now: new Date(now()) }), mode: 'demo' });
      }
      if (url.pathname === '/webhook' && config.mode === 'live' && req.method === 'GET') {
        if (url.searchParams.get('hub.mode') === 'subscribe' && safeEqual(url.searchParams.get('hub.verify_token'), config.verifyToken)) {
          return send(res, 200, url.searchParams.get('hub.challenge') || '', 'text/plain; charset=utf-8');
        }
        return send(res, 403, { error: 'Verification failed' });
      }
      if (url.pathname === '/webhook' && config.mode === 'live' && req.method === 'POST') {
        jsonRequired(req);
        const raw = await readBody(req);
        if (!verifySignature(raw, req.headers['x-hub-signature-256'], config.appSecret)) return send(res, 401, { error: 'Unauthorized webhook' });
        const batch = extractMessages(parseJson(raw), config.phoneNumberId);
        // Do not process old or future/replayed conversation events outside this reply window.
        // Cap queued work per webhook; overloaded events are acknowledged rather than sending bursts.
        const nowSeconds = Math.floor(now()/1000);
        for (const message of batch.slice(0, 25)) {
          metrics.received++;
          if (message.timestamp < nowSeconds - 23*60*60 || message.timestamp > nowSeconds + 300) { metrics.ignored++; continue; }
          const claim = control.claim(message.id, message.from);
          if (claim === 'duplicate') { metrics.duplicate++; continue; }
          if (claim !== 'accepted') { metrics.ignored++; continue; }
          if (queue.length + active >= 100) { metrics.ignored++; continue; }
          metrics.accepted++; queue.push(message);
        }
        // Return promptly to Meta, then respond in bounded batches. For a durable production
        // queue use a database/outbox, never replay a request with uncertain provider acceptance.
        send(res, 200, { received: true });
        pump();
        return;
      }
      return send(res, 404, { error: 'Not found' });
    } catch(err) {
      if (res.headersSent || res.destroyed) return;
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      logSafe(log, { event: 'request_failed' });
      return send(res, 500, { error: 'Internal server error' });
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = getConfig();
    const server = createServer(config);
    server.listen(config.port, config.host, () => console.log('GOBLIN NEXUS listening in ' + config.mode + ' mode at http://' + config.host + ':' + config.port));
    const stop = () => server.close(() => process.exit(0));
    process.once('SIGTERM', stop); process.once('SIGINT', stop);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
