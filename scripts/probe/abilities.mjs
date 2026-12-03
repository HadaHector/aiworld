// The abilities test (see ABILITIES.md, *The test*): skill rules, magics, stacking, flags,
// attributes, casting, rolls, threat, and a fight on the tiny world, fought twice.
//   npm run probe -- scripts/probe/abilities.mjs
import { ContentError } from "../../src/world/content/contentReader.ts";
import { resolveGameRules } from "../../src/sim/rules/gameRules.ts";
import { loadRulesFromDisk, packSourcesFromDisk } from "../diskContent.mjs";
import { readConfigFromDisk } from "../diskContent.mjs";
import { createEntity, stepResources } from "../../src/sim/entity.ts";
import { createSkillSystem } from "../../src/sim/skills/system.ts";
import { COMBAT_EVENT_KINDS, REASONS } from "../../src/sim/skills/events.ts";
import { statValue } from "../../src/sim/stats.ts";
import { restore } from "../../src/sim/resources.ts";

let failures = 0;
let checks = 0;
function check(what, ok, detail = "") {
  checks++;
  if (!ok) {
    failures++;
    console.log(`FAIL ${what}${detail ? `: ${detail}` : ""}`);
  }
}
function section(name, run) {
  try {
    run();
  } catch (error) {
    failures++;
    console.log(`FAIL ${name} threw:`, error);
  }
}

const rules = loadRulesFromDisk("tiny");
const skill = (id) => rules.skills[rules.skillIndex.get(id)];

// --- rules: core's skills load, and broken ones say what is wrong ---
section("rules", () => {
  check("core skills load", rules.skills.length >= 15, `${rules.skills.length}`);
  // Broken skills, one problem each.
  const { sources } = packSourcesFromDisk(readConfigFromDisk("tiny"));
  const broken = (id, text) => {
    const extra = { id: "zzbroken", files: [{ path: "pack.json5", text: `{ name: "Broken", priority: 10 }` }, { path: `skills/${id}.json5`, text }] };
    try {
      resolveGameRules([...sources, extra]);
      return [];
    } catch (error) {
      if (!(error instanceof ContentError)) throw error;
      return error.issues.filter((i) => i.file.startsWith("zzbroken"));
    }
  };
  const says = (what, issues, pattern) => check(what, issues.some((i) => pattern.test(`${i.path}: ${i.message}`)), JSON.stringify(issues));
  says("an unknown action", broken("a", `{ states: { s: { enter: [{ do: "explode" }] } } }`), /no action "explode"/);
  says("an unknown state", broken("b", `{ states: { s: { next: "nowhere" } } }`), /no state "nowhere"/);
  says("an unknown group", broken("c", `{ states: { s: { enter: [{ do: "damage", group: "them", amount: 1 }] } } }`), /no group "them"/);
  says("an unknown attribute", broken("d", `{ states: { s: { length: "caster.luck" } } }`), /no "caster.luck"/);
  says("an unknown skill cast", broken("e", `{ states: { s: { enter: [{ do: "cast", skill: "nope" }] } } }`), /no skill "nope"/);
  says("a var the cast skill does not have", broken("f", `{ states: { s: { enter: [{ do: "cast", skill: "burn", vars: { heat: 1 } }] } } }`), /no var "heat"/);
  says("a held kind outside hold", broken("g", `{ states: { s: { enter: [{ do: "flag", flags: ["stunned"] }] } } }`), /hold/);
  says("an instant kind in hold", broken("h", `{ states: { s: { hold: [{ do: "damage", amount: 1 }] } } }`), /cannot be held/);
  says("an unknown flag", broken("i", `{ states: { s: { hold: [{ do: "flag", flags: ["confused"] }] } } }`), /no flag "confused"/);
  says("tick without period", broken("j", `{ states: { s: { tick: [{ do: "end" }] } } }`), /no `period`/);
  says("an unknown event", broken("k", `{ states: { s: { on: { sneezed: "end" } } } }`), /no event "sneezed"/);
  says("a bar on a skill hosted on its target", broken("l", `{ hostOn: "target", states: { s: { bar: "cast" } } }`), /bar belongs/);
  says("an unknown roll set", broken("m", `{ states: { s: { enter: [{ do: "damage", amount: 1, roll: "lucky" }] } } }`), /no roll set "lucky"/);
  says("an unknown summon template", broken("n", `{ states: { s: { enter: [{ do: "summon", template: "dragon" }] } } }`), /no template "dragon"/);
  says("a typo in a field", broken("o", `{ states: { s: { lenght: 3 } } }`), /unknown field/);
});

// --- a stand-in world: entities in one dimension, a clock, sight that can be switched off ---
const PROBE_SKILLS = {
  tStack: `{ vars: { v: 1 }, stacking: { group: "g", per: "host", max: 3 }, states: { s: { length: 10, hold: [{ do: "modifier", stat: "strength", kind: "flat", value: "var.v", perStack: true }] } } }`,
  tExtend: `{ stacking: { duration: "extend", extendCap: 15 }, states: { s: { length: 10 } } }`,
  tLonger: `{ vars: { len: 10 }, stacking: { duration: "longer" }, states: { s: { length: "var.len" } } }`,
  tKeep: `{ vars: { v: 1 }, stacking: { add: "keep" }, states: { s: { length: 10 } } }`,
  tReplace: `{ stacking: { add: "replace" }, states: { s: { length: 10 } } }`,
  tSeparate: `{ stacking: { add: "separate", max: 2 }, states: { s: { length: 10 } } }`,
  tPerCaster: `{ stacking: { per: "caster", max: 1 }, states: { s: { length: 10 } } }`,
  tRankLow: `{ vars: { v: 1 }, stacking: { group: "rank", per: "host", value: "stronger" }, states: { s: { length: 10 } } }`,
  tRankHigh: `{ vars: { v: 5 }, stacking: { group: "rank", per: "host", value: "stronger" }, states: { s: { length: 10 } } }`,
  tStun: `{ states: { s: { length: 2, hold: [{ do: "flag", flags: ["stunned"] }] } } }`,
  tImmune: `{ states: { s: { length: 5, hold: [{ do: "flag", flags: ["immune.stunned"] }] } } }`,
  tHit: `{ vars: { amount: 100 }, states: { s: { enter: [{ do: "damage", amount: "var.amount", roll: "none" }] } } }`,
  tRoll: `{ states: { s: { enter: [{ do: "damage", amount: 10 }] } } }`,
  tTicks: `{ states: { s: { length: 6, period: 2, tick: [{ do: "damage", amount: 1, roll: "none" }] } } }`,
  tProc: `{ passive: true, states: { ready: { on: { hitTaken: "proc" } }, proc: { length: 3, enter: [{ do: "resource", resource: "rage", amount: 7 }], next: "ready" } } }`,
  tCone: `{ areas: { a: { shape: "cone", radius: 10, angle: 90 } }, groups: { g: { from: "area:a", filter: { self: false } } }, states: { s: { enter: [{ do: "damage", group: "g", amount: 1, roll: "none" }] } } }`,
  tRect: `{ areas: { a: { shape: "rect", length: 10, width: 4 } }, groups: { g: { from: "area:a", filter: { self: false } } }, states: { s: { enter: [{ do: "damage", group: "g", amount: 1, roll: "none" }] } } }`,
  tRing: `{ areas: { a: { shape: "ring", radius: 10, inner: 6 } }, groups: { g: { from: "area:a", filter: { self: false } } }, states: { s: { enter: [{ do: "damage", group: "g", amount: 1, roll: "none" }] } } }`,
  tChain: `{ groups: { g: { from: "target", chain: { jumps: 2, radius: 4, filter: { relation: "ally", self: false } } } }, states: { s: { enter: [{ do: "heal", group: "g", amount: 1, roll: "none" }] } } }`,
  tLowest: `{ areas: { a: { shape: "circle", radius: 30 } }, groups: { g: { from: "area:a", filter: { relation: "ally" }, sort: "lowestHealth", max: 1 } }, states: { s: { enter: [{ do: "heal", group: "g", amount: 1, roll: "none" }] } } }`,
  tKnock: `{ states: { s: { enter: [{ do: "move", kind: "knockback", distance: 5, speed: 10, height: 1 }] } } }`,
  tDispel: `{ states: { s: { enter: [{ do: "remove", dispel: "magic", count: 1 }] } } }`,
  tUnstack: `{ states: { s: { enter: [{ do: "stacks", skill: "sunder", amount: -2 }] } } }`,
  tWatch: `{ states: { s: { on: { hostDied: "mourn" } }, mourn: { enter: [{ do: "resource", group: "caster", resource: "rage", amount: 9 }] } } }`,
};
const { sources: tinySources } = packSourcesFromDisk(readConfigFromDisk("tiny"));
const probeRules = resolveGameRules([
  ...tinySources,
  { id: "zzprobe", files: [{ path: "pack.json5", text: `{ name: "Probe", priority: 10 }` }, ...Object.entries(PROBE_SKILLS).map(([id, text]) => ({ path: `skills/${id}.json5`, text }))] },
]);

function makeWorld(rules, seed = 7) {
  const entities = new Map();
  let time = 0;
  let tick = 0;
  let nextId = 1;
  let sight = true;
  const world = {
    seed,
    time: () => time,
    tick: () => tick,
    entity: (id) => entities.get(id),
    entitiesIn: () => entities.values(),
    lineOfSight: () => sight,
    spawn: (dimension, template, x, z, facing) => make(template, x, z, facing),
    despawn: (e) => entities.delete(e.id),
    push: (e, m) => {
      if (m.to) {
        e.x = m.to.x;
        e.z = m.to.z;
      } else if (m.stopAt) {
        e.x = m.stopAt.x - Math.sign(m.vx) * Math.min(Math.abs(m.stopAt.x - e.x), m.stopAt.within);
        e.z = m.stopAt.z - Math.sign(m.vz) * Math.min(Math.abs(m.stopAt.z - e.z), m.stopAt.within);
      } else {
        e.x += m.vx * m.duration;
        e.z += m.vz * m.duration;
      }
    },
  };
  const system = createSkillSystem(rules, world);
  function make(template, x, z, facing = 0) {
    const e = createEntity(rules, rules.templates.get(template), nextId++, { dimension: "d", x, y: 0, z, facing });
    entities.set(e.id, e);
    system.adopt(e);
    return e;
  }
  const events = [];
  function run(seconds, dt = 1 / 30) {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      time += dt;
      tick++;
      system.step([{ id: "d", entities }]);
      stepResources(entities.values(), dt);
      events.push(...system.drainEvents().map((e) => e.event));
    }
  }
  const drain = () => {
    events.push(...system.drainEvents().map((e) => e.event));
    return events.splice(0, events.length);
  };
  return { world, system, make, run, drain, entities, setSight: (on) => (sight = on), now: () => time };
}

const kindOf = (e) => COMBAT_EVENT_KINDS[e.kind];
const reasonOf = (e) => REASONS[e.reason];
const S = (rules, id) => rules.skillIndex.get(id);
const statOf = (rules, e, id) => statValue(e.stats, rules.statIndex.get(id));
const res = (rules, e, id) => e.resources.current[rules.resourceIndex.get(id)];
const magicsOf = (e, rules, id) => e.combat.magics.filter((m) => m.skill.index === S(rules, id));

// --- casting: GCD, queue, cooldowns, costs, range, facing, sight, moving, interrupts ---
section("casting", () => {
  const w = makeWorld(probeRules);
  const p = w.make("player", 0, 0);
  const dummy = w.make("trainingDummy", 0, 3, Math.PI);
  w.system.revoke(dummy, "template");
  const renew = S(probeRules, "renew");
  const mana0 = res(probeRules, p, "mana");
  check("renew: instant", w.system.cast(p, renew, 0).ok);
  check("its cost is paid", res(probeRules, p, "mana") === mana0 - 20);
  const second = w.system.cast(p, renew, 0);
  check("on the GCD: refused", !second.ok && second.reason === "gcd");
  w.run(1.2);
  const queued = w.system.cast(p, renew, 0, { queue: true });
  check("within the queue window: queued", !queued.ok && queued.queued && p.combat.queued);
  w.drain();
  w.run(0.4);
  check("the queued cast fires when the GCD ends", w.drain().some((e) => kindOf(e) === "castDone" && e.skill === renew));
  check("renew from the same caster restarts rather than stacks", magicsOf(p, probeRules, "renew").length === 1);

  // Rage, a cooldown, range and facing.
  restore(p.resources, probeRules.resourceIndex.get("rage"), 100);
  w.run(1.6);
  const hs = S(probeRules, "heroicStrike");
  check("heroic strike lands", w.system.cast(p, hs, dummy.id).ok);
  check("it sunders", magicsOf(dummy, probeRules, "sunder").length === 1);
  w.run(1.6);
  check("on its 3 s cooldown", w.system.cast(p, hs, dummy.id).reason === "cooldown");
  w.run(1.5);
  dummy.z = 30;
  check("out of reach", w.system.cast(p, hs, dummy.id).reason === "range");
  dummy.z = -3;
  check("behind: facing", w.system.cast(p, hs, dummy.id).reason === "facing");
  dummy.z = 20;
  w.setSight(false);
  check("no sight: refused", w.system.cast(p, S(probeRules, "fireball"), dummy.id).reason === "sight");
  w.setSight(true);
  const charge = S(probeRules, "charge");
  check("charge: from afar", w.system.cast(p, charge, dummy.id).ok);
  w.run(1);
  check("charge: arrived beside it", Math.abs(p.z - 20) < 2, `${p.z}`);
  check("charge: the dummy is stunned", (dummy.combat.flags.bits & 1) !== 0);

  // Moving breaks a cast; a channel or an instant would not.
  w.run(1.6);
  const fireball = S(probeRules, "fireball");
  const manaBefore = res(probeRules, p, "mana");
  check("fireball starts", w.system.cast(p, fireball, dummy.id).ok);
  p.combat.moved = true;
  w.drain();
  w.run(0.1);
  check("moving stops it", p.combat.casting === null && w.drain().some((e) => kindOf(e) === "castStopped" && reasonOf(e) === "moved"));
  check("and nothing was paid: it never committed", res(probeRules, p, "mana") >= manaBefore);

  // The dummy's bolt and a kick: interrupted, locked out of its school.
  const bolt = S(probeRules, "dummyBolt");
  p.x = 0;
  p.z = 0;
  dummy.z = 3;
  w.run(2);
  check("the dummy casts at the player", w.system.cast(dummy, bolt, p.id, { transient: { level: 1 } }).ok && dummy.combat.casting);
  restore(p.resources, probeRules.resourceIndex.get("rage"), 100);
  w.drain();
  check("kick", w.system.cast(p, S(probeRules, "kick"), dummy.id).ok);
  const ev = w.drain();
  check("the bolt is interrupted", dummy.combat.casting === null && ev.some((e) => kindOf(e) === "interrupted"));
  check("arcane is locked out", w.system.cast(dummy, bolt, p.id, { transient: { level: 1 } }).reason === "locked");
  w.run(4.1);
  check("and free again after 4 s", w.system.cast(dummy, bolt, p.id, { transient: { level: 1 } }).ok);
});

console.log(`${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exitCode = 1;
