# Team task lists

A small local task tracker for orchestrating agents. One list per teammate, a CLI for
agents, a web page for the owner. Data is one SQLite file, `tasks/team.db` (the `tasks/`
folder is gitignored). SQLite serialises writers, so concurrent agents are safe and
`next` can never hand the same task to two agents. Needs Node 22+ (no npm dependencies).

## Running it

Inside the repo (branch with the `team` npm script): `npm run team -- <command>`.
Copied into a `tasks/` folder (e.g. `C:\Projectek\aiworld\tasks`): `node tasks/team.mjs <command>`.
Every example below uses the npm form; swap in the node form where needed.
If it fails right away, check `node -v` (needs 22 or newer).

## Owner: web UI

```
npm run team -- serve        # http://localhost:4747  (port: serve 5000)
```

One tab per list; add, rename, reorder and delete tabs; add tasks; edit text, status and
comment inline. The page picks up agent changes within a few seconds.

## Task fields

`id` (global number), text, `status`, optional `comment`, last-edit time.
Statuses: `open`, `wip` (blue), `done` (green), `dismissed` (gray).

## Agent: CLI

```
npm run team -- next <list>              # claim the oldest open task (open -> wip), prints it
npm run team -- list <list> [--all]      # open + wip tasks (--all adds done and dismissed)
npm run team -- done <id> "what was done, commit/branch"
npm run team -- wip|open|dismiss <id> ["comment"]
npm run team -- comment <id> "text"      # replaces the comment
npm run team -- add <list> "new task"
npm run team -- lists                    # counts per list
```

Run `npm run team` with no arguments for the full list. Set `TEAM_DB=/path/x.db` to use
another database.

## Prompt for an agent

> You are `<list>`. Run `npm run team -- next <list>` to take your next task, do it, then
> `npm run team -- done <id> "<result>"` (or `dismiss` / `open` with a comment if you can't).
> Repeat until it prints `(no open tasks)`. Only touch tasks in your own list.
