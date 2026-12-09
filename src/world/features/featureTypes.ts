import type { FeatureNaming } from "../naming/nameGenerator";
import type { Spill } from "../props/propTypes";
import type { MaterialLayer } from "../materials/materialTypes";
import type { SettlementTier } from "../settlements/settlementConfig";
import type { BuildingDef } from "../buildings/buildingTypes";
import type { PropDef, PropGroupDef } from "../props/propTypes";

/**
 * What stands in a cell besides the land itself: one major feature per cell at most - a settlement,
 * a quarry, a compound (a camp, a farmstead), and in time a mine. Settlements keep their own placement and layout
 * rules (settlements/), but which cells have one is rolled here, like any other feature. A `cave` is a
 * cave mouth: the cell that rolls it gets one on the best ground that suits (dungeons/caveMouths.ts), sited last.
 *
 * A feature kind is content (a pack's features/ folder); its `type` picks the code that places it
 * and shapes the ground under it. A biome lists which kinds its cells hold, with odds, and how many of
 * a zone's open cells get one (`featureFill`, a share drawn per zone).
 */
export const FEATURE_TYPES = ["quarry", "settlement", "compound", "cave"] as const;
export type FeatureType = (typeof FEATURE_TYPES)[number];

/** `features: [{ feature, odds }]` in a biome: which kinds its cells hold, and how likely each is -
 *  its odds over the sum of them all. How many cells hold one is the biome's `featureFill`. */
export interface FeatureChance {
  featureId: string;
  odds: number;
}

/** One row of a biome's `settlements` (task #18): with this `chance` a zone of it gets one more settlement,
 *  of a kind drawn from `kinds` (settlement feature kinds), each as likely as its weight over their sum.
 *  How many a zone gets is decided first, from its rows; then the best ground in the zone is picked. */
export interface SettlementRow {
  chance: number;
  kinds: { featureId: string; weight: number }[];
}

/** A quarry: a level floor cut back into a hillside, its back and sides a stepped rock face, and
 *  its spoil tipped out in front. Each range is rolled per quarry. */
export interface QuarrySpec {
  /** How far the floor reaches into the hill (along the slope), and how wide it is across it. */
  floorLength: [number, number];
  floorWidth: [number, number];
  /** The face is cut in benches: each this tall, its face this steep (rise over run), with a ledge
   *  this wide before the next. */
  benchHeight: [number, number];
  benchSteepness: number;
  benchWidth: [number, number];
  /** How steeply the spoil in front of the floor falls back to the ground (rise over run). */
  spoilSlope: number;
  /** The hillside it is cut into: steeper than the first, less steep than the second (rise over
   *  run). Between them, the nearer the third, the better. */
  grade: [number, number];
  idealGrade: number;
}

/** How a compound's buildings stand round its yard - see FEATURES.md. Each is built with the first
 *  compound that needs it: `ring`, round the yard's rim facing in, its entrances kept free - its
 *  roads come to it; `roadside`, the same ring round a yard a road already laid runs straight
 *  through - sited after the roads, on one (a coaching inn), its two ways in where the road
 *  crosses its rim; `rows`, a long yard - a churchyard - a building at its head and one at its
 *  foot (CompoundBuildingSpec.place), a path between their doors down its middle, its graves in
 *  rows either side (CompoundSpec.graves), its way in from its road across one long side; `lane`, a
 *  farm - a lane of its own, straight or bent once (an L), its buildings along its outer side, fronts
 *  to it, its field (CompoundSpec.field) in the lane's inner side, against the bend; its roads come to the
 *  lane's ends and bend, those that are used. */
export const COMPOUND_ARRANGEMENTS = ["ring", "roadside", "rows", "lane"] as const;
export type CompoundArrangement = (typeof COMPOUND_ARRANGEMENTS)[number];

/** Where a compound's trail leads: `clearing` - out into the ground round it, the way furthest from
 *  its roads; `sea` - straight down to the open sea's edge (the compound's `site.nearSea` gives it
 *  one), where its boats are taken down. */
export const TRAIL_DESTINATIONS = ["clearing", "sea"] as const;
export type TrailDestination = (typeof TRAIL_DESTINATIONS)[number];

/** A way out of a compound that is not a road: a narrow path on the ground as it lies, ending where
 *  it gets to. `length` is rolled; it is made with `chance`. */
export interface CompoundTrailSpec {
  to: TrailDestination;
  length: [number, number];
  chance: number;
}

/** Which way a compound building's door is turned: to the yard's middle. */
export const COMPOUND_DOORS = ["yard"] as const;
export type CompoundDoor = (typeof COMPOUND_DOORS)[number];

/** Where a building stands in a `rows` compound: at its yard's `head` (a chapel), its `foot` (a
 *  crypt), or by its `side` (a keeper's hut) - by the long side away from its way in. Unused by the
 *  others. */
export const COMPOUND_PLACES = ["head", "foot", "side"] as const;
export type CompoundPlace = (typeof COMPOUND_PLACES)[number];

/** A building a compound puts up: `count` of it (rolled), each with `chance`. A `required` one must
 *  fit, or the compound is not placed there. */
export interface CompoundBuildingSpec {
  building: BuildingDef;
  count: [number, number];
  chance: number;
  required: boolean;
  doorTo: CompoundDoor;
  place: CompoundPlace;
}

/**
 * Where a compound sets a prop (or a group of them) down:
 * - `yard`: anywhere in the yard, turned freely - off the ways across it from its entrances to its
 *   middle;
 * - `yardEdge`: round the yard's rim, in the gaps the buildings leave, facing the yard;
 * - `byBuilding`: beside a building (of `building`, if given), along its side near its front;
 * - `front`: before a building's front (of `building`, if given), beside its door but off the way to
 *   it, facing out - a trough before a stable, crates before a store;
 * - `trail`: beside its trails, out past the buildings, lying along them;
 * - `gate`: across a lane's mouth, between the buildings, facing out along it (a gate) - one to a
 *   lane at most, so `count` is how many of its lanes get one;
 * - `road`: beside a road leading away from it, `distance` metres out along the road (a wayside
 *   sign) - one to a way at most, as a gate is;
 * - `rails`: on a mine's track (CompoundLayout.rails), along it, in the yard - its carts. Every other
 *   prop keeps off the track;
 * - `shore`: on the water's edge of the open sea the compound looks to (`site.nearSea`), its origin
 *   where the land ends, +z out over the water - a jetty. Nothing is levelled under or past it;
 * - `beach`: on the ground between the yard and the water's edge, a few metres up from it - boats
 *   drawn up;
 * - `row`: a roadside compound's: in a row along its road, on the side its buildings leave free (see
 *   CompoundSpec.oneSide), fronts to the road, set back as the buildings are - from its middle out,
 *   each beside the last (kilns along a burners' road);
 * - `field`: a `lane` compound's: in its field, among the crop, turned to face the lane (a scarecrow).
 *
 * A `lane` compound's `yard` and `yardEdge` are the strips along its lane on its buildings' side - its
 * `yardEdge` further back.
 */
export const PROP_ANCHORS = ["yard", "yardEdge", "byBuilding", "front", "trail", "gate", "road", "rails", "shore", "beach", "row", "field"] as const;
export type PropAnchor = (typeof PROP_ANCHORS)[number];

/** A prop, or a group of them, a compound sets down: `count` of it (rolled), each with `chance`,
 *  at its anchor - where it fits, clear of the buildings, the lanes, the roads and each other. */
export interface CompoundPropSpec {
  placed: { kind: "prop"; prop: PropDef } | { kind: "group"; group: PropGroupDef };
  count: [number, number];
  chance: number;
  at: PropAnchor;
  building: BuildingDef | null;
  /** For `road`: how far out along the road it stands, metres from the compound's middle. */
  distance: [number, number];
  /** For `field`: only in the strips growing these crops (a haystack in the grain, not the cabbages);
   *  null, in any of them. */
  crops: PropDef[] | null;
}

/** Where a compound's boundary is opened: across each `road` entrance's lane, across each `trail`
 *  where it leaves, or `anywhere` along it - `count` of it, rolled, where it fits. */
export const BOUNDARY_OPENINGS = ["road", "trail", "anywhere"] as const;
export type BoundaryOpeningAt = (typeof BOUNDARY_OPENINGS)[number];

/**
 * An opening in a compound's boundary: a `gate` (a prop set in it, the gap its width), a plain `gap`
 * or a `breach` - the wall fallen there, its rubble or its rails down (both `width` metres, rolled).
 * An entrance with no opening of its own kind gets a plain gap - a way in is never walled up.
 */
export interface BoundaryOpeningSpec {
  at: BoundaryOpeningAt;
  kind: "gate" | "gap" | "breach";
  gate: PropDef | null;
  width: [number, number];
  /** For `anywhere`: how many (rolled), each with `chance`. */
  count: [number, number];
  chance: number;
}

/**
 * A `rows` compound's graves: slots in rows down either side of its middle path, `spacing` metres
 * apart along it and across it, each filled with `fill` chance by a marker - a prop or a group, its
 * front toward the grave's foot, so its head is toward the yard's head. Which marker by where the
 * slot is down the yard, 0 at its head and 1 at its foot: one of those whose [from, to] holds it,
 * by `weight` - so the oldest graves lie by the chapel and the newest by the far end.
 */
export interface GravesSpec {
  spacing: [number, number];
  fill: number;
  /** How far the graves keep in from the yard's sides and ends (its wall, its end buildings). */
  margin: number;
  markers: { placed: CompoundPropSpec["placed"]; from: number; to: number; weight: number }[];
}

/** A compound's boundary: a line prop (a wall, a fence - see PropGenerator.line) round it, between
 *  its buildings' sides - each building standing in it as part of it - broken by its openings. */
export interface CompoundBoundarySpec {
  /** The line props it may be made of (a `wall` naming one, or a list of them): one is rolled for
   *  each compound, all round it. */
  walls: PropDef[];
  openings: BoundaryOpeningSpec[];
}

/** A `ring` compound's yard as a polygon, not a round (`yard: { shape: "polygon", points, weights }`):
 *  `points` corners (a whole number, rolled in the range) on the yard's circle, the arcs between
 *  them in proportion to as many weights rolled in `weights` - see yardShape.ts. */
export interface YardPolygonSpec {
  points: [number, number];
  weights: [number, number];
  /** How much longer than wide it is stretched (rolled in the range; its area kept), [1, 1] for
   *  none. A compound that looks to the sea (`site.nearSea`) lies with its long side along the
   *  shore; any other is left as it was rolled. */
  elongate: [number, number];
}

/**
 * A `lane` compound's field: one crop prop (`crops`, each as likely as its weight over their sum) - the
 * whole field in one, its rows and its soil (its spill) - laid in the lane's inner side, and a boundary
 * round it (a wall or fence, rolled among its walls) with a gate where the path from the lane comes in:
 * an opening `at: "road"`, its gate turned to the nearest of the buildings.
 */
export interface FieldSpec {
  crops: { prop: PropDef; weight: number }[];
  boundary: CompoundBoundarySpec;
  /** How many strips it is cut into, side by side along the lane, their short ends to it - each its
   *  own crop, rolled again for each (not the one beside it, where another can be), its own gate, a
   *  run of the boundary between each two. [1, 1]: one field (a homestead's). */
  strips: [number, number];
  /** Trees standing in its boundary's runs of the props `along` (a hedge's oaks): a tree marker prop
   *  (a tree kind's id), one every `spacing` metres or so along a run, each with `chance`. Or none. */
  trees: { prop: PropDef; along: string[]; spacing: number; chance: number; most: number } | null;
}

/**
 * A compound: a yard with buildings standing round it, its entrances where its roads arrive (its
 * `road` block decides how many) and its trails lead off. No streets - one open space everything
 * faces. Each range is rolled per compound.
 */
export interface CompoundSpec {
  /** A mine: the yard stands before an adit cut into a hillside (dungeons/caveMouths.ts), and this is
   *  the dungeon style under it. Null for none. */
  adit: string | null;
  /** The ground it wants: the grade across it within the range (rise over run); tree cover round
   *  it at least the first, the more the better up to the second (0-1, as the trees scatter by);
   *  a river within `nearWater` counts in its favour (null: no matter); open sea (not a closed
   *  pocket of it) whose edge is within `nearSea` metres past its yard - a cell without such a coast
   *  never gets the kind, and a cliff coast fails the grade of the way down (null: no matter); and at least
   *  `fromSettlements` metres past every settlement's edge (null: no matter) - a roadside inn is
   *  for the road between towns, not beside one. */
  site: { grade: [number, number]; cover: [number, number]; nearWater: number | null; nearSea: [number, number] | null; level: number | null; fromSettlements: number | null; share: number };
  /** The yard: a level round of trodden ground, this radius - or, `rows`, half its length, `width`
   *  across (null for the others). */
  yard: { radius: [number, number]; width: [number, number] | null; polygon: YardPolygonSpec | null };
  /** How the level ground under its yard, buildings and props blends back to the ground round it -
   *  see PadBlend: `slope` the steepest its banks stand, `blend` how narrow and wide they may get -
   *  and `spill`, the ground under and round each of them painted (trodden earth), or none. */
  pads: { slope: number; blend: [number, number]; spill: Spill | null };
  arrangement: CompoundArrangement;
  /** A `roadside` compound's buildings all on one side of its road - the first one's - the other
   *  left to its `row` props. */
  oneSide: boolean;
  trails: CompoundTrailSpec[];
  buildings: CompoundBuildingSpec[];
  props: CompoundPropSpec[];
  /** A wall or fence round it, or none. */
  boundary: CompoundBoundarySpec | null;
  /** A `rows` compound's graves, or none. */
  graves: GravesSpec | null;
  /** A `lane` compound's field (see FieldSpec); none for the others. */
  field: FieldSpec | null;
}

/**
 * A feature's place in the road network, which is planned over settlements and features alike
 * (roads/places.ts): how much a road to it matters, how many roads it takes, which kinds of place
 * it would rather be joined to, and how far it will reach for one.
 */
export interface PlaceRoadSpec {
  /** How much it matters to the roads: a village is 2. Important places are joined first and most
   *  directly, the less important hang off them, and the road between two places is as grand as
   *  the lesser of them (roadConfig's ROAD_CLASSES). A settlement gives one per tier. */
  importance: number | Record<SettlementTier, number>;
  /** The fewest roads it is given, and the most it takes: [1, 1] is a dead end, two or more at the
   *  least puts it on a road running through. */
  links: [number, number];
  /** Kinds of place (feature ids - "settlement" for any settlement) a road from it would rather
   *  lead to: a mine to a smelter, a camp to a sawmill. */
  wants: string[];
  /** The longest straight line it will be joined across. */
  maxLength: number;
  /** The state of the roads that lead only to it: `abandoned` (roadConfig's abandoned class - a narrow
   *  overgrown track) or null, as any road. A road it shares with other places keeps its own class. */
  condition: "abandoned" | null;
}

/** What a place can be in a quest (QUESTS.md, *Places*): said by the place, in its own file. */
export interface QuestPlaceDef {
  /** What kind of place it is, for quest parts' `needs`: "graves", "work", "remote"... */
  tags: string[];
  /** Things a gather part may scatter here, by name, with tags of their own. */
  objects: { name: string; tags: string[] }[];
  /** Quest people who can live here (NPCS.md's roles). */
  people: string[];
  /** How quest text speaks of it: "the churchyard at {name}". */
  text: string;
}

export interface FeatureKindDef {
  id: string;
  name: string;
  /** Its `quest` block, or null: a place quests do not use. */
  quest: QuestPlaceDef | null;
  /** "settlement" is placed and laid out by settlements/ - in the biome's own `settlement` style,
   *  with its streets, plots and gates - and uses none of the fields below but `road`. */
  type: FeatureType;
  /** A quarry's own block; null for any other type. */
  quarry: QuarrySpec | null;
  /** A compound's own block; null for any other type. */
  compound: CompoundSpec | null;
  /** Trees, bushes and stones are cleared off the ground the feature changes, and up to the first
   *  distance past its edge, returning by the second. */
  clearing: [number, number];
  /** The share (0-1) of the trees its clearing takes - past its own circle, round a compound - left
   *  standing as stumps: worked timber rather than a lawn. 0 for none. */
  stumps: number;
  /** Its place in the road network (see PlaceRoadSpec), or null for a feature nobody drives to. */
  road: PlaceRoadSpec | null;
  /** How each of its own is named (see FeatureNaming) - shown on the map and on its signs - or null:
   *  known by its kind's name. */
  names: FeatureNaming | null;
  /** What the feature's ground is painted with: a material, laid over everything else, and its
   *  weight - a graph that can read `featureGap` (distance past the feature's edge, 0 inside it),
   *  `featureDepth` (how far the ground was cut or filled there) and the usual inputs. */
  ground: MaterialLayer | null;
}
