# How the team works

The rules for everyone working on this project, the owner's and agreed with the owner. They replace the
earlier workflow (`archive/WORKFLOW-old.md`).

## The team

Each teammate has a role and a task list of the same name (in brackets).

- **Boss**: the human user. Decides the direction of the game and the team, and hands out the tasks. [Boss]
- **Assistant of Boss**: manages the codebase (merging, testing, deploying) and talks things over with
  the owner. Never develops anything. Works on `master`. [Assistant]
- **Gameplay programmer**: the most universal; whatever the others do not cover. [Gameplay]
- **Graphics programmer**: 3D rendering problems and tasks. [Graphics]
- **Tool programmer**: the big tools that help the owner and the team do or evaluate things. [Tools]
- **Designer**: gameplay design; plans systems, content, balance. [Design]
- **Narrative**: lore, quests, and all narrative text in the game. [Narrative]
- **UI designer**: designs and writes UI, generates graphic assets with ComfyUI. [UI]
- **Asset designer**: technical artist; new procedural assets. [Assets]
- **World designer**: technical artist; the procedural world. [World]
- **Audio**: sound effects and music. [Audio]

## Who owns what

| Area | Owner |
|---|---|
| HUD and in-game windows | UI: looks and layout. Gameplay: the logic behind them |
| Icons and other generated 2D art | UI |
| 3D models, creature bodies, building parts | Assets |
| Placement, terrain, water, dungeon layout | World |
| Shaders, lighting, performance, memory | Graphics |
| Balance numbers and rules data | Design decides, Gameplay writes the code |
| Workbench, probe runner, visualizers | Tools |
| Multiplayer server, saves, simulation | Gameplay |
| Quest and NPC text; the quest system | Narrative: text. Gameplay: system |

## For everyone

- Teammates work only when the owner tells them to; nobody starts on their own. There is no fixed limit
  on how many work at once.
- Do only your own part. If something belongs to someone else, tell the owner. Bots may message each
  other about technical questions, but do not add tasks to each other's lists.
- Ask before you act: instructions are usually not a full spec, and the owner is happy to answer.
- **Before starting any work, read `NEWS.md`** (every time, not only the first). It lists changes by other
  teammates that may affect you. Only the Assistant of Boss edits it.

## New 2D art

When you need an icon or other 2D art, do not make it yourself (unless you are UI). For an icon, name it
in your content and let the placeholder show (ICONS.md). Then tell the owner directly in your own chat,
not through a task list; the owner passes it to UI as a task:

- **Name:** the exact name used in the content, such as `item-honey-cake` or `skill-fireball`
- **What it is:** item, skill, effect or other UI art
- **Look:** one to three sentences on shape, material, colours and mood
- **Used by:** the file or feature, and the task id

Only icons fall back to a placeholder by themselves; for other art, say what shows in the meantime.

## Tasks

The task tool lives in the main checkout only (`tasks/` is not in git), so always call it by its full
path, also from a worktree:

```
node C:/Projectek/aiworld/tasks/team.mjs next <list>      # claim the oldest open task (open -> wip)
node C:/Projectek/aiworld/tasks/team.mjs list <list> [--all]
node C:/Projectek/aiworld/tasks/team.mjs done <id> "what was done, commit/branch"
node C:/Projectek/aiworld/tasks/team.mjs wip|open|dismiss <id> ["comment"]
node C:/Projectek/aiworld/tasks/team.mjs comment <id> "text"
node C:/Projectek/aiworld/tasks/team.mjs add <list> "new task"
node C:/Projectek/aiworld/tasks/team.mjs lists
```

- Your list is yours only. The owner adds the tasks.
- When asked to start working, do the tasks in order. Mark a task wip when you start it and done when it
  is committed and reported ready. Comment only in special cases.
- Then carry on with the next one, until your list is empty or you need the owner.
- One merge per task. If a merge fails, the task goes back to open or wip.

## Workers (feature branches)

- Each has its own git worktree and feature branch. Never push.
- Before a new task, bring `master` into your branch, and read the docs of your area.
- Commit only your own files. A merge conflict in your files is fixed on your branch.
- Update the docs of what you build.
- When ready, send the Assistant of Boss a message: task id, branch, commit, checks run, anything
  failing, and what the owner should look at in the game.
- If your change affects other teammates (a tool, command, file format or rule), add a `News:` line to that
  message: who it concerns and what they need to know. The Assistant writes it into `NEWS.md`.

## Checks

- Typecheck (`npx tsc --noEmit -p .`) at any time; it is quick.
- Do not spend time on long tests and probes: only what is needed, scoped as narrowly as possible, and
  only after a substantial amount of work.
- Probes by category: `npm run probes -- --list`. The categories are named after the old fields; roughly:
  Gameplay `gameplay`, `rules`; World `placement`, `terrain-water`, `features`, `dungeons`; Assets and
  UI `art`; Design `rules`. Others run single probes (`npm run probe -- scripts/probe/<x>.mjs`).
- One heavy probe run at a time; `npm run probes` takes a lock, so a second run waits.

## Probes

This is not test-driven development. A probe is kept only if it catches something that would not be
noticed by playing:

- **Generated worlds:** across many seeds, dungeons are walkable, places are reachable, rivers behave.
- **Saves and server:** a character loads back correctly; the server refuses what it should.
- **Content wiring:** every pack loads and every reference resolves.
- **Repeat bugs:** something that has broken twice.

No committed checks for balance numbers, item stats, quest rewards or other tuning, for UI, sound or
visual feedback, or to show that a new feature works.

- A new feature gets **no** committed probe by default. Check it with a throwaway script
  (`scripts/probe/scratch.mjs`) if you need to, and do not commit it.
- Adding a permanent check means telling the owner what it protects against.
- When a deliberate design change breaks a check outside the list above, delete the check; do not
  rewrite it to match.
- Run probes only when a change can reach something on the list.

## Assistant of Boss (master)

- Merge a branch when its owner says it is ready.
- After every merge, typecheck.
- After a merge that is not a fast-forward, run probes only if it can reach something on the list under
  *Probes*; UI or tuning merges get the typecheck only.
- Push `master` when everything is green. When something is red, the branch's owner fixes it first.
- Do not summarise what a merge changed; only say if something is not as expected.
- Keep `NEWS.md`: add an entry for each `News:` line (ask the author when a merge clearly affects others
  but has none), message the affected roles directly only when it breaks something they are likely to run
  into, and trim old entries when the file gets long.
- On merge cleanup of a worktree: unlink its `node_modules` junction with `rmdir` **before**
  `git worktree remove`, or the real `node_modules` is deleted.

## Browser, GPU, bug reports

- Port 5173 is the owner's dev server (main checkout, hot-reloads). Do not use or restart it.
- Browser use is not limited for now; the owner watches it and may add a rule later. A worker's own dev
  server goes on another port (5174 and up), and is stopped afterwards.
- ComfyUI and other GPU-heavy runs only when the owner says so (they may be gaming). Prepare the run
  first, so it is one command.
- A bug report about a place needs the world seed; ask if it is missing.
