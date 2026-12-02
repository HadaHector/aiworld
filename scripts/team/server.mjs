// Web UI + JSON API over the same database. Local only (127.0.0.1).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as db from './db.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));

const routes = [
  ['GET', /^\/api\/state$/, () => db.getState()],
  ['POST', /^\/api\/lists$/, (_, b) => db.addList(b.name)],
  ['PATCH', /^\/api\/lists\/(\d+)$/, ([id], b) => {
    if (b.name !== undefined) db.renameList(id, b.name);
    if (b.move) db.moveList(id, b.move);
    return { ok: true };
  }],
  ['DELETE', /^\/api\/lists\/(\d+)$/, ([id]) => { db.deleteList(id); return { ok: true }; }],
  ['POST', /^\/api\/lists\/(\d+)\/tasks$/, ([id], b) => db.addTask(id, b.body)],
  ['PATCH', /^\/api\/tasks\/(\d+)$/, ([id], b) => db.updateTask(id, b)],
  ['DELETE', /^\/api\/tasks\/(\d+)$/, ([id]) => { db.deleteTask(id); return { ok: true }; }],
];

export function serve(port = 4747) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    if (req.method === 'GET' && url.pathname === '/') {
      return send(200, fs.readFileSync(path.join(dir, 'ui.html')), 'text/html; charset=utf-8');
    }
    for (const [method, re, fn] of routes) {
      const m = req.method === method && url.pathname.match(re);
      if (!m) continue;
      try {
        let body = {};
        if (method !== 'GET' && method !== 'DELETE') {
          const chunks = []; for await (const c of req) chunks.push(c);
          body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        }
        return send(200, fn(m.slice(1), body));
      } catch (e) { return send(400, { error: e.message }); }
    }
    send(404, { error: 'not found' });
  });
  server.listen(port, '127.0.0.1', () => console.log(`team tasks: http://localhost:${port}   (db: ${db.DB_PATH})`));
}
