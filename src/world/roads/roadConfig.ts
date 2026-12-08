// Pathfinding grid. Every road vertex lands on this lattice, which is what makes two links that
// run the same way share nodes exactly rather than nearly - see ROAD_REUSE_DISCOUNT.
//
// The single biggest cost knob in the whole feature: halving it quadruples the nodes searched, and
// each new node is a terrain sample. Measured over the whole network at detour 2.2: grid 25 built
// 256 links from 623k samples, grid 35 built 266 from 331k, grid 40 built 274 from 257k. Coarser
// builds MORE, because a wider step both hops narrow obstructions and measures grade over a longer
// run, so fewer steps trip the limit - which is also why it cannot go much coarser than this
// without the grade term quietly ceasing to mean anything.
//
// Raised from 35 to 52.5 once roads took their full width into settlements: at 35 a serpentine's
// legs could sit closer than a road's level ground is wide (16 units plus shoulders), so a
// switchback cut into its own previous leg. 1.5x the spacing keeps the legs apart.
export const ROAD_GRID = 52.5;

// Grade is the term that decides whether a road goes over a hill or around it. Below EASY it is
// nearly free; the square above it is what makes a steep climb lose to a long detour. MAX is a
// hard rejection: past it there is no road, whatever the detour would cost.
export const ROAD_EASY_GRADE = 0.08;
export const ROAD_MAX_GRADE = 0.35;
export const ROAD_GRADE_WEIGHT = 9;

// Below this the ground is beach or worse. Not a rejection on its own - a river crossing is below
// it by construction - but outside a river corridor it is.
// Raised off the waterline rather than set at it: the grid only samples every ROAD_GRID units, and
// the ground between two dry nodes can still dip. At 0.5 the finished roads reached -3.34 in
// places - visibly underwater. The margin costs a little coastal ground and buys a dry road.
export const ROAD_MIN_HEIGHT = 2.5;
export const ROAD_MAX_LAKE_FACTOR = 0.15;

// A road may cross a river, and pays per unit of length spent inside the channel.
//
// That one term is what produces near-perpendicular crossings, with no rule and without ever
// needing the river's direction: a crossing at angle t off perpendicular spends W/cos(t) inside the
// corridor, so minimising the length inside it IS minimising the angle. It trades against the
// detour needed to reach a square-on spot, which is the trade a road actually makes.
// Wide enough to contain the whole below-water part of a crossing, which is what makes it the
// right place to suspend the height floor. The bed reaches ~37 across with its edge jitter, and
// the bank climbs at RIVER_BANK_SLOPE from as low as -8, so it takes another ~34 units to get back
// above road level. At 45 the road was left standing in 3 units of water just outside the
// corridor - 546 points below the waterline, half of them within 200 of a river.
export const ROAD_RIVER_CORRIDOR = 75;
export const ROAD_RIVER_CROSSING_WEIGHT = 14;
// What a feature's track pays instead where there is no road yet: a new bridge. Crossing on a bridge
// already there costs no more than the road does, so a track goes far round to use one.
export const ROAD_NEW_BRIDGE_WEIGHT = 30;
// A feature's track goes to the settlement it is shortest to, of the nearest this many in its reach;
// a kind that takes two roads gets the next too where that is no more than this much longer.
export const TRACK_SETTLEMENTS = 4;
export const TRACK_SECOND_WITHIN = 1.15;

// No road joins, leaves or crosses another this near a river's centreline. A crossing is then one
// stretch - one bridge, landing on firm bank - never a junction over the water, where each stretch
// meeting there was bridged on its own and the decks met low over the river (seed 7, -143, 117: three
// bridges meeting at a junction 2 m off the centreline, their ends 0.98 m over the water). The
// corridor, plus a bridge's reach past the water (bridges.ts BRIDGE_REACH, 30) and its approach and
// the junction's level blend. Judged at the lattice nodes, so a junction's anchor (the road as laid)
// can stand a little nearer - but never inside the corridor. Over the riverLevels and vale probe
// worlds (10) it took junctions within 120 of a river from 26 of 50 (the nearest 2 off the
// centreline) to 1 of 28 (at 114), bridges meeting end to end from 8 to 0, for 3.5% more road.
// The rule holds for every step that is not along a road already laid: between two road nodes with no
// road from one to the other it was once skipped, and a route forked in the middle of a river
// (riverLevels seed 1338: three bridges meeting 16 m off the centreline).
export const ROAD_JUNCTION_RIVER_CLEARANCE = 120;

// Inside the corridor the grade limit is suspended. River banks are cut at RIVER_BANK_SLOPE (0.25)
// - exactly ROAD_MAX_GRADE - so enforcing it would make every river in the world impassable. The
// crossing is the one place the terrain is expected to be reshaped for the road, which is stage 2.
// Until then a crossing is a steep dip, which is honest about what has not been built yet.

// Leaving the zones the link runs between is allowed but expensive. A cost rather than a ban
// because zones are concave: two settlements in one zone can have every straight route between them
// leave it, and a ban would make the link fail instead of detouring.
export const ROAD_OFF_ZONE_PENALTY = 5;

// Travelling on ground that already carries road. This is the whole crossroads mechanism: a new
// link merges onto an existing road wherever merging is genuinely cheaper, follows it while it is
// going the right way, and leaves where it is not - so junctions land at cost-chosen points and
// long links share a trunk, neither of which a "is there a road within N units" test can do.
export const ROAD_REUSE_DISCOUNT = 0.15;

// It is paid for the WORSE of a step's two ends, so it rewards travelling along a road rather than
// merely touching one. Landing-only would let a path weave on and off and collect it every other
// step - two diagonal steps with one discounted cost 56.9 against 70 for going straight, so
// zigzagging would be cheaper than a straight line.
//
// Tried and rejected: grading the discount outward in rings, so a route passing nearby had a
// gradient to slide down onto the road. It made things worse - running BESIDE a road became cheap
// too, so roads exactly overlaid fell from 41.6% to 39.2% of nearby road length and parallel
// stretches rose. Cheap ground next to a road is an invitation to use the ground, not the road.

// Travelling right beside a road - a step off it whose two ends both have road next to them - costs
// this much more than open ground. Two roads a grid step apart are never what anyone would build:
// the search either takes the road (cheap) or keeps clear of it. Without it, a route could run 75 m
// beside a road for half a kilometre: the search's estimate assumes full price to the goal, so going
// straight on beside the road never looks worse, and the sideways step onto it is never tried
// before the goal is reached.
//
// The opposite of the ring discount tried and rejected above, which made running beside a road
// cheap.
export const ROAD_ALONGSIDE_PENALTY = 2.5;

// Search bounds. The ellipse is the real limiter - it confines the search to a corridor around the
// straight line - and the expansion cap is a backstop that currently never fires.
//
// The detour factor trades links against sensible routes. Measured: 1.6 left 57 links unroutable,
// 2.2 left 41, 3.0 left 34 - but 3.0 also produced a "road" 17948 units long between settlements
// under 5000 apart, which is worse than no road. 2.2 keeps the worst detour under 2x.
export const ROAD_MAX_DETOUR_FACTOR = 2.2;
// Only for a link that would otherwise leave part of the world unreachable by road. A route this
// indirect is a bad road, but a bad road is better than a settlement no road reaches at all - and
// because it is tried only after everything else has been built, it is also the one case where the
// route can lean almost entirely on roads that already exist.
export const ROAD_RESCUE_DETOUR_FACTOR = 4;

// A settlement should be reachable from its own zone, not only by a road arriving from a
// neighbouring one. The triangulation does not guarantee that - it connects nearest neighbours
// wherever they are, so a settlement near a zone border routinely ends up with its only link
// crossing into the zone next door. How many nearest same-zone settlements to try before giving
// up: more than one, because the nearest is sometimes the one across a ridge.
export const ROAD_ACCESS_ATTEMPTS = 4;
// A rescue searches a corridor several times the area of a normal link, so it needs a budget to
// match or it fails on the cap rather than on the ground.
export const ROAD_RESCUE_MAX_EXPANSIONS = 30000;
export const ROAD_MAX_EXPANSIONS = 12000;

// Straight-line distance times this is A*'s estimate of the cost remaining.
//
// Deliberately NOT admissible. The true cheapest ground is discounted road at 0.15 per unit, and an
// estimate that assumed it would leave A* exploring almost everything reachable - practically
// Dijkstra. Assuming flat undiscounted ground instead keeps the search tight, at the price of
// sometimes taking a route that is slightly worse than the true optimum. The behaviour that buys
// is exactly right anyway: a road uses another road when it is roughly on the way, and does not
// detour half a kilometre to reach one.
export const ROAD_HEURISTIC_WEIGHT = 1;

// Topology. Candidate links come from a Delaunay triangulation of the settlements; the spanning
// forest of those guarantees everything reachable is connected, and the shortest of the leftovers
// are added back so the network has loops and alternate routes instead of being a pure tree.
export const ROAD_EXTRA_LINK_FRACTION = 0.25;

// --- Places ---
//
// The network is planned over places - settlements, and features whose kind wants roads (see
// places.ts) - each with an importance (a village is 2) and a range of how many roads it takes.

// How grand a stretch of road is: by its traffic, the summed weight of the routes that run along it
// - each route weighing as much as the lesser of the two places it joins - the first class whose
// minimum that reaches. So a road between two villages is a road, a quarry's a track, and where the
// routes between towns and villages run together the road they share is a highway. The width is
// next to a plain road's (1): its level ground, its painted surface and its verge all scale with it
// (see RoadLine.widthScale).
export type RoadClassId = "highway" | "road" | "track" | "abandoned";
export interface RoadClass {
  id: RoadClassId;
  minTraffic: number;
  width: number;
  profile: RoadProfile;
  /** A path only: painted and a little worn, the ground left at its own height (but up to a bridge). */
  ungraded?: boolean;
  /** Metres of level ground added either side, past its own (ROAD_HALF_WIDTH times its width): a verge,
   *  the painted road no wider. */
  levelPadding?: number;
}

/**
 * A road's cross-section, on top of its level ground - in countryside-road units out from its
 * middle (so it widens with the road), metres up and down:
 * - `crown`: its middle raised this much over its edges, falling away to nothing by CROWN_REACH, so
 *   the rain runs off it;
 * - `ditch`: a ditch either side, `depth` deep at `at` units out, `width` either side of that -
 *   wider than two of the terrain's vertices, or it is not there to see - or none;
 * - `sink`: its running width worn this far down into the ground, rising back by SINK_REACH - a
 *   track trodden into a hollow;
 * - `median`: the middle of it this far either side of its middle left unpaved - the ground
 *   between the two wheel tracks of a carriage way, the zone's own showing through (see the road
 *   layer's `roadMiddle`) - or 0 for none. Wider than a terrain vertex's spacing, or it is not there
 *   to see.
 */
export interface RoadProfile {
  crown: number;
  ditch: { at: number; depth: number; width: number } | null;
  sink: number;
  median: number;
  /** A road nobody keeps: painted with the overgrown track layer (`roadAbandoned`, 0-1) instead of the
   *  biome's road surface. */
  abandoned?: boolean;
}

export const ROAD_CROWN_REACH = 7;
export const ROAD_SINK_REACH: [number, number] = [4, 8.5];

export const ROAD_CLASSES: readonly RoadClass[] = [
  // Crowned and ditched either side - a made road.
  { id: "highway", minTraffic: 6, width: 1.25, profile: { crown: 0.75, ditch: { at: 10, depth: 2.1, width: 2.4 }, sink: 0, median: 2 } },
  { id: "road", minTraffic: 1, width: 1, profile: { crown: 0.45, ditch: { at: 10, depth: 1.2, width: 2.2 }, sink: 0, median: 2 } },
  // Worn into the ground, no made edge.
  // Graded into the ground like the others (the owner, 2026-12-08): only an abandoned one is left at the
  // ground's own level.
  // A metre of level verge either side (the owner, 2026-12-08).
  { id: "track", minTraffic: 0, width: 0.5, levelPadding: 1, profile: { crown: 0, ditch: null, sink: 0.45, median: 0 } },
  // Never picked by traffic (no traffic reaches Infinity): a stretch is given it when every route over
  // it leads to a place whose road block says `condition: "abandoned"` (see roadNetwork.ts). A
  // narrower track, trodden hardly at all, grass through its middle, painted as overgrown.
  { id: "abandoned", minTraffic: Infinity, width: 0.4, ungraded: true, profile: { crown: 0, ditch: null, sink: 0.15, median: 5, abandoned: true } },
];

/** How much of a point lies on a road's unpaved middle (see RoadProfile.median), 0-1: all of it
 *  out to half the median's width, none past its edge. */
export function roadMiddleShare(profile: RoadProfile, distance: number): number {
  if (profile.median <= 0) return 0;
  const t = Math.min(1, Math.max(0, (distance - profile.median * 0.5) / (profile.median * 0.5)));
  return 1 - t * t * (3 - 2 * t);
}

/** How far a road's cross-section moves its ground at `distance` (countryside-road units) out from
 *  its middle - see RoadProfile. */
export function roadProfileOffset(profile: RoadProfile, distance: number): number {
  let offset = 0;
  if (profile.crown > 0 && distance < ROAD_CROWN_REACH) {
    const t = distance / ROAD_CROWN_REACH;
    offset += profile.crown * (1 - t * t);
  }
  if (profile.ditch) {
    const t = Math.abs(distance - profile.ditch.at) / profile.ditch.width;
    if (t < 1) offset -= profile.ditch.depth * 0.5 * (1 + Math.cos(Math.PI * t));
  }
  if (profile.sink > 0) {
    const [full, gone] = ROAD_SINK_REACH;
    const t = Math.min(1, Math.max(0, (distance - full) / (gone - full)));
    offset -= profile.sink * (1 - t * t * (3 - 2 * t));
  }
  return offset;
}

// A link's length over its two places' importance (the root of their product) is what the plan
// sorts by: important places are joined first and most directly, and the less important hang off
// them. A road to something either end wants counts as this much shorter.
export const ROAD_WANT_DISCOUNT = 0.6;
// A place with room for more roads is also offered its few nearest places, beside its natural
// (Delaunay) neighbours: a quarry's neighbours are often only other features, or none in reach.
export const ROAD_NEAREST_CANDIDATES = 4;
// Two places with a settlement this near the straight line between them (past its own radius) are
// not joined directly: the road would run through it, so they are joined by way of it.
export const ROAD_ON_THE_WAY = 100;
// A route that still runs through a settlement once routed is built as two, by way of it - and each
// of those may again, this many times over.
export const ROAD_THROUGH_MAX_DEPTH = 3;

// A route this much longer than the straight line between its two settlements is not a road anyone
// would build - and, more to the point, it is not a road at all: a path that indirect is almost
// entirely running along roads that already exist, so the connection it claims to make is one the
// network already provides. Drawing it anyway is what put a second line beside half the roads on
// the map.
//
// Measured at Kuhad, whose links all misbehaved: Kuhad -> Nemorn Bridge came out 5780 units for a
// 2044 straight line, swinging far south before turning back north, because a boundary-hill ridge
// stands between them - the direct line is in bounds and unblocked but has 11 steps over the grade
// limit in 59. The right answer there is no direct road, not a road the long way round.
//
// Applied only to ordinary links, which are optional by nature - the network offers another way
// round. An access or rescue link exists precisely because nothing better was available, and for
// those an indirect road beats no road.
export const ROAD_MAX_PATH_RATIO = 1.9;
// This also keeps the triangulation from proposing links across wide bays, which A* would spend its
// whole expansion budget failing to route.
export const ROAD_MAX_LINK_LENGTH = 5000;

// Shaping the raw grid path. An 8-neighbour grid can only travel at multiples of 45 degrees, so
// any other heading comes out as a staircase; straightening replaces each run of steps with the
// longest straight line that is still road-worthy, and then corners are rounded.
//
// The ladder of spans, in lattice steps, tried at each anchor - longest first, so the first that
// passes is taken. Fixed rungs rather than a scan keep this to a few chord tests per anchor, and
// the chords themselves are nearly free because the cells they cross are already cached.
export const ROAD_STRAIGHTEN_SPAN_STEPS = [24, 16, 11, 8, 6, 4, 3, 2];

// A corner is rounded by a fixed radius rather than by a fraction of its segments, which is what
// Chaikin does. Once straightening has produced segments hundreds of units long, a fractional cut
// would round the corner over hundreds of units and undo the straight runs it was given.
// How much longer inside a river channel a straightened chord may be than the path it replaces.
// Zero would refuse chords that shave a unit off a crossing for reasons that have nothing to do
// with the river; a fraction of the corridor width leaves room for that and nothing more.
export const ROAD_RIVER_STRAIGHTEN_SLACK = 20;

// How near an existing road a shaped point has to be before it is pulled onto it. Just under the
// grid step, so it catches two links that straightening split apart across one lattice cell and
// leaves genuinely separate roads alone.
export const ROAD_SNAP_DISTANCE = 50;
// The line is resampled this finely before snapping, so a shared stretch follows the existing road
// through its bends instead of chording across them. Well under the snap distance on purpose.
export const ROAD_SNAP_SAMPLE = 12;

export const ROAD_CORNER_RADIUS = 45;
export const ROAD_CORNER_SEGMENTS = 6;
// A corner whose arc at the full radius is not buildable (steep ground) is tried again at these
// shares of it, down to ROAD_CORNER_MIN_RADIUS, and failing all of those gets an arc of
// ROAD_CORNER_FREE_RADIUS unchecked: its middle strays at most half that from the corner, inside
// ROAD_HALF_WIDTH, so it stands on ground the road levels anyway. No corner is left sharp.
export const ROAD_CORNER_RADIUS_SHARES = [1, 0.7, 0.5, 0.35, 0.25];
export const ROAD_CORNER_MIN_RADIUS = 6;
export const ROAD_CORNER_FREE_RADIUS = 14;
// A corner whose legs meet at less than this (radians) is a switchback (see roadShaping.ts's
// `switchback`): the road swings out round it, its legs held this far apart, centreline to
// centreline - tried at each in turn until one is buildable. 28 leaves 12 units of ground between
// two 16-unit roads. It leaves a leg at most this share of the leg's length from the corner, so two
// switchbacks at the ends of one leg cannot meet.
export const ROAD_SWITCHBACK_ANGLE = Math.PI / 2;
// ... and only where the road climbs through it: at least ..._CLIMB metres down one leg and up the
// other within ..._CLIMB_RUN of the corner. Elsewhere a switchback reads as a loop for no reason.
export const ROAD_SWITCHBACK_CLIMB = 2;
export const ROAD_SWITCHBACK_CLIMB_RUN = 40;
export const ROAD_SWITCHBACK_APART = [28, 22];
export const ROAD_SWITCHBACK_REACH_SHARE = 0.45;
export const ROAD_SWITCHBACK_SEGMENTS = 6;

// A road narrows where it climbs a steep hillside - a mountain road is not as wide as one across a
// meadow, and a narrower one needs less cutting and less room to turn. Down to ROAD_STEEP_WIDTH of
// its width as the ground's slope goes from ..._FROM to ..._TO, averaged over ..._SMOOTH metres
// either way along it so it narrows and widens gradually. A switchback's spacing narrows with it.
export const ROAD_STEEP_NARROW_FROM = 0.25;
export const ROAD_STEEP_NARROW_TO = 0.6;
export const ROAD_STEEP_WIDTH = 0.5;
export const ROAD_STEEP_WIDTH_SMOOTH = 25;
export const ROAD_SIMPLIFY_TOLERANCE = 1.5;

// A sideways wander on the straight parts, so a road reads as trodden rather than surveyed.
// Everything else about a road's shape answers to the terrain; this is the one part that does not,
// so it is kept within about a road's width of the line the router decided.
export const ROAD_WOBBLE_AMPLITUDE = 10;
export const ROAD_WOBBLE_WAVELENGTH = 45;
// A second, longer wave at a lower weight. One wavelength of smooth noise still reads as regular;
// beating two against each other makes the wander vary in size along the road, which is what stops
// it looking like a ripple applied to a straight line. Longer rather than shorter on purpose - a
// shorter one would need the line resampled finer still.
export const ROAD_WOBBLE_WAVELENGTH_LONG = 140;
export const ROAD_WOBBLE_LONG_RATIO = 1;
// Several samples per wavelength, or the wander comes out as a straight line through a few
// displaced corners. This is what the point count is spent on - see the note in roadNetwork.
export const ROAD_WOBBLE_SAMPLE_STEP = 4;
// How far either side the road has to be straight for the wander to apply, and the turn across
// that window at which it fades out entirely. Where a road is turning, its shape is the router's
// answer to the terrain, and wobbling it would be second-guessing a decision made for a reason.
export const ROAD_WOBBLE_STRAIGHT_WINDOW = 30;
export const ROAD_WOBBLE_TURN_FADE_START = 4;
export const ROAD_WOBBLE_TURN_FADE_END = 14;
// Faded to nothing at both ends so a road still meets its settlements exactly where it was routed.
export const ROAD_WOBBLE_END_TAPER = 40;
// Well below the wander's own amplitude, or simplification would throw the wander away again. This
// is what the point count is really set by; coarser does not mean less wander, it means blockier.
export const ROAD_WOBBLE_SIMPLIFY_TOLERANCE = 0.5;

export const ROAD_WOBBLE_SALT = 703;

// --- Grading the terrain to the road ---
//
// There is no road mesh. The road IS the terrain: the ground is brought to a smoothed surface
// level along the centreline and the material pipeline paints it, exactly as rivers and boundary
// hills already work. That is what keeps a road on the same geometry as everything around it -
// one mesh, one material blend, no seam to hide and nothing to keep in step with the chunk under
// it.

// Half the width of the LEVEL GROUND, which is wider than the road anyone can see.
//
// The track itself is painted by roadLayer, at full strength out to 4 units and gone by 7.5. This
// is deliberately a little past that, so the earth surface sits entirely on level ground with a
// margin of flat verge around it rather than having its edge land on the start of the bank. The
// two are set independently on purpose: widening the ground a road occupies should not widen the
// road, and this is the constant to move if the flat swathe reads as too broad.
export const ROAD_HALF_WIDTH = 8;

// The shoulder is specified as a MAXIMUM SIDE GRADIENT, not a width, which is the same discipline
// as RIVER_BANK_SLOPE and for the same reason: a fixed width produces a wall wherever the cut or
// fill happens to be deep, and this project has shipped that bug once already. The width needed
// follows from how far the ground has to move, so a road crossing flat ground has a shoulder of
// almost nothing and one cutting into a hillside has a long one.
export const ROAD_SIDE_SLOPE = 0.55;
// The floor on shoulder width is set by the terrain mesh, not by taste. Chunk vertices are 2.5
// units apart, so a bank two units wide falls between them and the mesh renders it as a row of
// triangle-aligned notches zigzagging down the road - the feature is thinner than the geometry
// that has to carry it. Six units is a couple of vertices either side, which the mesh can resolve.
export const ROAD_SHOULDER_MIN = 6;
// A cutting has to stop somewhere. Past this the shoulder stops widening and the cut face simply
// gets steeper, which is what a real cutting does too.
export const ROAD_SHOULDER_MAX = 26;

export const ROAD_QUERY_RADIUS = ROAD_HALF_WIDTH + ROAD_SHOULDER_MAX;

// The road's own surface is smoothed along its length before the ground is brought to it - a road
// that simply copied the ground under it would be as bumpy as the ground, which is the whole thing
// this is for. Averaged over this much arc length, twice.
export const ROAD_PROFILE_SMOOTH_REACH = 26;
export const ROAD_PROFILE_SMOOTH_PASSES = 2;
// ...and then held to this gradient along the road, which is what actually guarantees a walkable
// surface: smoothing alone leaves a long steady climb as steep as it found it.
export const ROAD_PROFILE_MAX_GRADE = 0.14;
// ...but never further from the ground under it than this. Smoothing over a window that happens to
// span a canyon rim averages the profile up to something the ground nowhere near supports: measured
// before this existed, a road on a rim came out 37 units above the terrain, which is not a road,
// it is a viaduct - and the shoulder needed to get back down from it would have been a wall.
//
// Where the ground is too steep for both this and the gradient limit to hold, this wins and the
// road is simply steeper there. A road that clings to a hillside is a road; one floating over it
// is not, and the router has already capped how steep the route may be.
export const ROAD_PROFILE_MAX_CUT = 7;
export const ROAD_PROFILE_MAX_FILL = 5;

// The grading fades out over the last stretch at each end, so a road meets the untouched ground
// where it stops instead of ending in a step.
export const ROAD_GRADE_END_TAPER = 45;

/** A track's ROAD_HEURISTIC_WEIGHT: low, so it finds a road worth going round to. */
export const ROAD_TRACK_HEURISTIC_WEIGHT = 0.5;
