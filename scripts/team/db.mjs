// Shared SQLite layer for the team task lists (CLI + web server).
// Data lives in tasks/team.db (gitignored); override with TEAM_DB.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.removeAllListeners('warning'); // node:sqlite prints an ExperimentalWarning
const { DatabaseSync } = await import('node:sqlite');

export const STATUSES = ['open', 'wip', 'done', 'dismissed'];
const here = path.dirname(fileURLToPath(import.meta.url));
// Run from tasks/ the db sits beside the scripts; run from scripts/team/ it goes to <repo>/tasks/.
const dataDir = path.basename(here) === 'tasks' ? here : path.resolve(here, '../../tasks');
export const DB_PATH = process.env.TEAM_DB || path.join(dataDir, 'team.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA busy_timeout = 5000'); // first: later statements (even WAL setup) then wait instead of failing
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS lists(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    position INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','wip','done','dismissed')),
    comment TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
`);

const now = () => new Date().toISOString();
const fail = (msg) => { throw new Error(msg); };

// BEGIN IMMEDIATE takes the write lock up front, so concurrent claimers queue instead of racing.
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

const cleanName = (n) => {
  n = String(n ?? '').trim();
  if (!n) fail('list name is empty');
  return n;
};

export function findList(ref) {
  const s = String(ref ?? '').trim();
  const row = /^\d+$/.test(s) && db.prepare('SELECT * FROM lists WHERE id = ?').get(Number(s))
    || db.prepare('SELECT * FROM lists WHERE name = ?').get(s);
  return row || fail(`no such list: ${s}`);
}

export function getState() {
  const lists = db.prepare('SELECT * FROM lists ORDER BY position, id').all();
  const tasks = db.prepare('SELECT * FROM tasks ORDER BY id').all();
  return lists.map((l) => ({ ...l, tasks: tasks.filter((t) => t.list_id === l.id) }));
}

export const getTask = (id) =>
  db.prepare('SELECT t.*, l.name AS list FROM tasks t JOIN lists l ON l.id = t.list_id WHERE t.id = ?').get(Number(id))
  || fail(`no such task: ${id}`);

export function addList(name) {
  name = cleanName(name);
  return tx(() => {
    if (db.prepare('SELECT 1 FROM lists WHERE name = ?').get(name)) fail(`list already exists: ${name}`);
    const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM lists').get().p;
    const r = db.prepare('INSERT INTO lists(name, position) VALUES (?, ?)').run(name, pos);
    return findList(r.lastInsertRowid);
  });
}

export function renameList(ref, name) {
  const l = findList(ref); name = cleanName(name);
  const dup = db.prepare('SELECT id FROM lists WHERE name = ?').get(name);
  if (dup && dup.id !== l.id) fail(`list already exists: ${name}`);
  db.prepare('UPDATE lists SET name = ? WHERE id = ?').run(name, l.id);
  return findList(l.id);
}

export function moveList(ref, dir) {
  const l = findList(ref);
  tx(() => {
    const ids = db.prepare('SELECT id FROM lists ORDER BY position, id').all().map((r) => r.id);
    const i = ids.indexOf(l.id), j = i + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    ids.forEach((id, k) => db.prepare('UPDATE lists SET position = ? WHERE id = ?').run(k + 1, id));
  });
}

export const deleteList = (ref) => { db.prepare('DELETE FROM lists WHERE id = ?').run(findList(ref).id); };

export function addTask(listRef, body) {
  const l = findList(listRef); body = String(body ?? '').trim();
  if (!body) fail('task text is empty');
  const r = db.prepare('INSERT INTO tasks(list_id, body, updated_at) VALUES (?, ?, ?)').run(l.id, body, now());
  return getTask(r.lastInsertRowid);
}

export function updateTask(id, patch) {
  const t = getTask(id);
  const body = patch.body !== undefined ? String(patch.body).trim() : t.body;
  const status = patch.status !== undefined ? patch.status : t.status;
  const comment = patch.comment !== undefined ? String(patch.comment).trim() : t.comment;
  if (!body) fail('task text is empty');
  if (!STATUSES.includes(status)) fail(`status must be one of: ${STATUSES.join(', ')}`);
  if (body === t.body && status === t.status && comment === t.comment) return t;
  db.prepare('UPDATE tasks SET body = ?, status = ?, comment = ?, updated_at = ? WHERE id = ?')
    .run(body, status, comment, now(), t.id);
  return getTask(t.id);
}

export const deleteTask = (id) => { db.prepare('DELETE FROM tasks WHERE id = ?').run(getTask(id).id); };

// Atomically claim the oldest open task of a list: open -> wip. Returns null when nothing is open.
export function nextTask(listRef) {
  const l = findList(listRef);
  return tx(() => {
    const t = db.prepare("SELECT id FROM tasks WHERE list_id = ? AND status = 'open' ORDER BY id LIMIT 1").get(l.id);
    if (!t) return null;
    db.prepare("UPDATE tasks SET status = 'wip', updated_at = ? WHERE id = ?").run(now(), t.id);
    return getTask(t.id);
  });
}
