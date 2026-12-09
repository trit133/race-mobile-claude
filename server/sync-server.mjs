// Minimal cloud-save server for Pixel Kart. Zero dependencies.
//   node server/sync-server.mjs            -> listens on :8787, stores saves in ./saves.json
//   PORT=9000 SAVE_FILE=/data/s.json node server/sync-server.mjs
// API: GET /save/:key  ·  PUT /save/:key (JSON body). The key is the shared secret.
import http from 'node:http';
import fs from 'node:fs';

const PORT = +process.env.PORT || 8787;
const FILE = process.env.SAVE_FILE || new URL('./saves.json', import.meta.url).pathname;
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
const persist = () => fs.writeFile(FILE, JSON.stringify(db), () => {});

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const m = /^\/save\/([\w-]{6,64})$/.exec(req.url || '');
  if (!m) { res.writeHead(404, cors); return res.end('not found'); }
  const key = m[1];
  if (req.method === 'GET') {
    if (!db[key]) { res.writeHead(404, cors); return res.end('{}'); }
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(db[key]));
  }
  if (req.method === 'PUT') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 512 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const obj = JSON.parse(body);
        if (obj.v !== 1) throw new Error('bad save');
        db[key] = obj; persist();
        res.writeHead(204, cors); res.end();
      } catch { res.writeHead(400, cors); res.end('bad request'); }
    });
    return;
  }
  res.writeHead(405, cors); res.end();
}).listen(PORT, () => console.log(`Pixel Kart sync server on :${PORT}`));
