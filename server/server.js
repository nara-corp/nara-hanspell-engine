// 맞춤법 엔진 내부망 서버 (의존성 없음, 외부 인터넷 연결 없음)
//   POST /check   { "text": "…" }  →  { "errors": [{ start, end, original, suggestions, message, category, level, rule }], "took": ms }
//   GET  /health  →  상태·버전
//   GET  /        →  시험용 화면,  GET /dict → 사용자 사전 관리 화면,  GET /guide → 엔진 설명
//   사용자 사전 API: GET /dict/words?q=&type=  ·  POST /dict/words {word,type,memo} 또는 {items:[…]}
//                   DELETE /dict/words?word=  ·  GET /dict/lookup?word=  ·  GET /dict/export
// 환경변수: PORT(기본 8090), HOST(기본 0.0.0.0), ALLOW_ORIGINS(기본 *), MAX_CHARS(기본 200000)
//           ADMIN_TOKEN: 정하면 사용자 사전 등록·삭제에 X-Admin-Token 헤더가 필요
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine, VERSION } from '../src/index.js';
import { UserDict, TYPES } from './userdict.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 8090);
const HOST = process.env.HOST || '0.0.0.0';
const ALLOW = (process.env.ALLOW_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_CHARS = +(process.env.MAX_CHARS || 200000);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const userDict = new UserDict(path.join(here, '..', 'dict', 'custom-words.tsv'), path.join(here, '..', 'dict', 'user-words.txt'));

let engine = null;
let loadError = null;
const started = Date.now();
let served = 0;

function cors(req, res) {
  const origin = req.headers.origin;
  if (ALLOW.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin && ALLOW.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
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
    // ── 사용자 사전 ──
    if (req.method === 'GET' && (url.pathname === '/dict' || url.pathname === '/dict.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(path.join(here, 'dict.html')).pipe(res);
      return;
    }
    if (url.pathname === '/dict/info' && req.method === 'GET') {
      return json(res, 200, { types: TYPES, needsToken: !!ADMIN_TOKEN, count: userDict.items.length, base: userDict.baseWords().length });
    }
    if (url.pathname === '/dict/words' && req.method === 'GET') {
      return json(res, 200, userDict.search({ q: url.searchParams.get('q') || '', type: url.searchParams.get('type') || '', includeBase: url.searchParams.get('base') !== '0', limit: Math.min(+(url.searchParams.get('limit') || 500), 5000) }));
    }
    if (url.pathname === '/dict/lookup' && req.method === 'GET') {
      if (!engine) return json(res, 503, { error: '엔진을 준비하는 중입니다.' });
      const w = (url.searchParams.get('word') || '').trim();
      if (!w) return json(res, 400, { error: '낱말을 입력하세요.' });
      const entry = userDict.items.find((x) => x.word === w) || userDict.baseWords().find((x) => x.word === w) || null;
      return json(res, 200, { ...engine.lookup(w), entry });
    }
    if (url.pathname === '/dict/export' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/tab-separated-values; charset=utf-8', 'Content-Disposition': "attachment; filename*=UTF-8''custom-words.tsv" });
      res.end(`﻿${userDict.exportTsv()}`);
      return;
    }
    if (url.pathname === '/dict/words' && (req.method === 'POST' || req.method === 'DELETE')) {
      if (ADMIN_TOKEN && req.headers['x-admin-token'] !== ADMIN_TOKEN) return json(res, 401, { error: '관리자 토큰이 필요합니다.' });
      if (!engine) return json(res, 503, { error: '엔진을 준비하는 중입니다.' });
      if (req.method === 'DELETE') {
        const w = (url.searchParams.get('word') || '').trim();
        if (!userDict.remove(w)) return json(res, 404, { error: `"${w}"은(는) 사용자 사전에 없습니다.` });
        engine.removeUserWord(w);
        return json(res, 200, { removed: w });
      }
      const j = JSON.parse((await body(req)) || '{}');
      const list = Array.isArray(j.items) ? j.items : [j];
      if (list.length > 2000) return json(res, 400, { error: '한 번에 2,000개까지 등록할 수 있습니다.' });
      const added = [], skipped = [];
      for (const it of list) {
        const r = userDict.add(it);
        if (r.error) skipped.push({ word: it.word, reason: r.error });
        else { added.push(r.item); engine.addUserWord(r.item.word); }
      }
      if (!Array.isArray(j.items) && skipped.length) return json(res, skipped[0].reason.includes('이미') ? 409 : 400, { error: skipped[0].reason });
      return json(res, 201, Array.isArray(j.items) ? { added, skipped } : { item: added[0] });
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
