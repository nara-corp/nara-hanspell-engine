// 맞춤법 엔진 내부망 서버 (의존성 없음, 외부 인터넷 연결 없음)
//   POST /check   { "text": "…" }  →  { "errors": [{ start, end, original, suggestions, message, category, level, rule }], "took": ms }
//   GET  /health  →  상태·버전
//   GET  /        →  시험용 화면
// 환경변수: PORT(기본 8090), HOST(기본 0.0.0.0), ALLOW_ORIGINS(기본 *), MAX_CHARS(기본 200000)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine, VERSION } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 8090);
const HOST = process.env.HOST || '0.0.0.0';
const ALLOW = (process.env.ALLOW_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_CHARS = +(process.env.MAX_CHARS || 200000);

let engine = null;
let loadError = null;
const started = Date.now();
let served = 0;

function cors(req, res) {
  const origin = req.headers.origin;
  if (ALLOW.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin && ALLOW.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_CHARS * 4 + 1024) throw Object.assign(new Error('글이 너무 깁니다.'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.method === 'GET' && url.pathname === '/health') {
      return json(res, engine ? 200 : 503, { ok: !!engine, version: VERSION, error: loadError?.message, uptimeSec: Math.round((Date.now() - started) / 1000), served, ...(engine ? engine.info() : {}) });
    }
    if (req.method === 'GET' && url.pathname === '/reports') {
      const f = path.join(here, '..', 'reports', 'index.json');
      return json(res, 200, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : []);
    }
    if (req.method === 'GET' && /^\/reports\/[0-9-]+$/.test(url.pathname)) {
      const f = path.join(here, '..', 'reports', `${url.pathname.split('/')[2]}.json`);
      if (!fs.existsSync(f)) return json(res, 404, { error: '리포트가 없습니다.' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      fs.createReadStream(f).pipe(res);
      return;
    }
    if (req.method === 'GET' && (url.pathname === '/guide' || url.pathname === '/guide.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(path.join(here, 'guide.html')).pipe(res);
      return;
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(path.join(here, 'demo.html')).pipe(res);
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/check' || url.pathname === '/api/check')) {
      if (!engine) return json(res, 503, { error: loadError ? `엔진을 불러오지 못했습니다: ${loadError.message}` : '엔진을 준비하는 중입니다. 잠시 후 다시 시도하세요.' });
      const raw = await body(req);
      let text = raw, options = {};
      if ((req.headers['content-type'] || '').includes('json')) {
        const j = JSON.parse(raw || '{}');
        text = j.text ?? '';
        options = j.options || {};
      }
      text = String(text);
      if (text.length > MAX_CHARS) return json(res, 413, { error: `한 번에 ${MAX_CHARS.toLocaleString()}자까지 검사할 수 있습니다.` });
      const r = engine.check(text, options);
      served++;
      return json(res, 200, r);
    }
    json(res, 404, { error: '없는 주소입니다.' });
  } catch (e) {
    json(res, e.status || (e instanceof SyntaxError ? 400 : 500), { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`맞춤법 엔진 서버: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/  (외부 인터넷 연결 없음)`);
  console.log('엔진을 불러오는 중…');
});

createEngine()
  .then((e) => { engine = e; console.log(`엔진 준비 완료 (${e.info().loadMs}ms) — 사용자 사전 ${e.info().userWords}개, 오류 사전 ${e.info().replaceEntries}개`); })
  .catch((e) => { loadError = e; console.error(`엔진을 불러오지 못했습니다:\n${e.message}`); });
