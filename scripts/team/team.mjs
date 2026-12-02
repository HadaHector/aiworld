#!/usr/bin/env node
// Team task lists. See scripts/team/README.md.
import * as db from './db.mjs';

const [cmd, ...args] = process.argv.slice(2);

const when = (iso) => new Date(iso).toLocaleString('sv').slice(0, 16);
const show = (t) => `#${t.id} [${t.status}] ${t.body}${t.comment ? `\n     comment: ${t.comment}` : ''}\n     ${t.list}, edited ${when(t.updated_at)}`;
const rest = (a) => a.join(' ');
const setStatus = (status) => (id, ...c) => {
  const patch = { status };
  if (c.length) patch.comment = rest(c);
  return console.log(show(db.updateTask(id, patch)));
};

const usage = `usage: team <command>
  lists                         all lists with counts
  list <list> [--all]           open + wip tasks (--all: done and dismissed too)
  next <list>                   claim the oldest open task (open -> wip) and print it
  add <list> <text>             add an open task
  wip|done|dismiss|open <id> [comment]   set status (comment replaces the old one)
  comment <id> <text>           set the comment
  edit <id> <text>              change the task text
  show <id>                     print one task
  delete <id>                   delete a task
  new-list <name> | rename-list <list> <new> | delete-list <list>
  serve [port]                  web UI on http://localhost:4747`;

const commands = {
  lists() {
    for (const l of db.getState()) {
      const c = Object.fromEntries(db.STATUSES.map((s) => [s, l.tasks.filter((t) => t.status === s).length]));
      console.log(`${l.name}: ${c.open} open, ${c.wip} wip, ${c.done} done, ${c.dismissed} dismissed`);
    }
  },
  list(name, flag) {
    const l = db.getState().find((x) => x.id === db.findList(name).id);
    const tasks = l.tasks.filter((t) => flag === '--all' || t.status === 'open' || t.status === 'wip');
    if (!tasks.length) return console.log('(none)');
    for (const t of tasks) console.log(show({ ...t, list: l.name }));
  },
  next(name) {
    const t = db.nextTask(name);
    console.log(t ? show(t) : '(no open tasks)');
  },
  add: (name, ...text) => console.log(show(db.addTask(name, rest(text)))),
  wip: setStatus('wip'),
  done: setStatus('done'),
  dismiss: setStatus('dismissed'),
  open: setStatus('open'),
  comment: (id, ...c) => console.log(show(db.updateTask(id, { comment: rest(c) }))),
  edit: (id, ...c) => console.log(show(db.updateTask(id, { body: rest(c) }))),
  show: (id) => console.log(show(db.getTask(id))),
  delete: (id) => { db.deleteTask(id); console.log(`deleted #${id}`); },
  'new-list': (...n) => console.log(`created list ${db.addList(rest(n)).name}`),
  'rename-list': (ref, ...n) => console.log(`renamed to ${db.renameList(ref, rest(n)).name}`),
  'delete-list': (ref) => { db.deleteList(ref); console.log('list deleted'); },
  async serve(port) { (await import('./server.mjs')).serve(Number(port) || 4747); },
};

if (!commands[cmd]) { console.log(usage); process.exit(cmd ? 1 : 0); }
try { await commands[cmd](...args); }
catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
