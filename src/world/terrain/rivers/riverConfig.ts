// A river is carved as a VALLEY PROFILE the terrain is clipped down to, not as a fixed depth
// subtracted from whatever was there. The difference matters because the water surface is a single
// global plane at SEA_LEVEL: a channel only reads as water if its floor is genuinely below 0, and
// "terrain minus 20" is below 0 only where the terrain happened to be under 20 already. Measured on
// one real river, that meant the middle of it read as water while the mouth sat submerged in a
// swamp and the source dissolved into a mountain flank with 44-66 units of relief across 400 -
// three disconnected ponds where one river was generated. An absolute bed height is below the water
// plane everywhere by construction, whatever the terrain above it is doing.

// Absolute floor height of the channel, tapering from mouth to source. SEA_LEVEL is 0, so both ends
// sit under the water plane and the whole length reads as water; the mouth is deeper so a river
// runs visibly downhill into the sea or lake it drains to. Kept above LAKE_TARGET_HEIGHT (-10) so a
// river never cuts below the lake it feeds.
export const RIVER_BED_HEIGHT_MOUTH = -8;
export const RIVER_BED_HEIGHT_SOURCE = -3;

// Half-width of the FLAT part of the bed - the channel proper. Widest at the mouth, narrowing
// toward the source; the taper is arc-length position along the river's own centreline, so it runs
// evenly from 0 at the mouth to 1 at the source rather than stepping once per cell.
//
// These are TRUE distances. They used to be compared against a cell-pair gap (|PB| - |PA|), which
// is about twice the perpendicular distance to the border between those two cells, so every width
// constant here was silently rendering at half its stated value.
//
// The visible waterline sits further out than the flat bed, where the bank climbs back up through
// 0: with a mouth bed at -8 and RIVER_BANK_SLOPE, that is another 32 units, so the water is ~124
// units across at the mouth. That is what has to stay wide enough to register at World-view
// debug-map resolution (~60 world units/pixel, measured).
export const RIVER_BED_HALF_WIDTH_MOUTH = 30;
export const RIVER_BED_HALF_WIDTH_SOURCE = 10;

// Gradient of the bank climbing out of the channel, in height units per unit of distance. This is
// the ONLY thing that sets how steep a riverbank is, and it is a gradient rather than a height
// precisely so that it cannot produce a cliff: the bank rises at this rate until it meets the
// terrain and then stops, so a river crossing a mountain flank gets a LONGER bank, not a steeper
// one.
export const RIVER_BANK_SLOPE = 0.25;

// How far past the flat bed the valley is allowed to keep cutting. The bank normally meets the
// terrain well inside this and nothing happens out here at all; the reach caps how wide a valley
// very high ground can open up, and bounds the field's own search radius.
export const RIVER_VALLEY_REACH = 200;

// Fraction of the reach at which that forced fade-out begins. Inside it the profile is used as-is.
export const RIVER_VALLEY_FADE_START = 0.6;

// Expression-of-width, not an independent number - same discipline as COAST_NOISE_AMPLITUDE vs
// COAST_BORDER_WIDTH and BOUNDARY_HILL_EDGE_NOISE_AMPLITUDE vs BOUNDARY_HILL_WIDTH. Applied to
// whichever (tapered) bed half-width is active at a given point, not a fixed amplitude. A flat bed
// meets its bank at a definite line, so this carries more of the organic look than it did under the
// old bell curve (where it was 0.01, about one world unit) and is scaled up to match.
export const RIVER_EDGE_NOISE_FREQUENCY = 1 / 50;
export const RIVER_EDGE_NOISE_AMPLITUDE_RATIO = 0.25;
/** How high over the water the bank stands where the wobble begins and where it is all there, metres. */
export const RIVER_EDGE_NOISE_RISE: [number, number] = [0.3, 4.5];

// How far riverField.ts has to look for a centreline. Past this the carve is zero by construction,
// so the answer cannot matter - but it must cover the widest possible valley INCLUDING a jitter
// that pulls the bank outward, or a point just outside would be reported as having no river at all
// while still being inside its fade. Derived, never tuned independently.
export const RIVER_QUERY_RADIUS =
  RIVER_BED_HALF_WIDTH_MOUTH * (1 + RIVER_EDGE_NOISE_AMPLITUDE_RATIO) + RIVER_VALLEY_REACH;

// Boundary hills are suppressed near a river: a hill's whole job is to raise a ridge along an area
// border, and a river's centreline runs along cell borders, which are frequently the same line. The
// suppression used to be a plain "is there a river here at all", which switched a hill on at full
// height the instant that went false - measured, a 63 -> 165 unit step across two world units,
// still the single worst discontinuity anywhere near a river once the carve itself was continuous.
// Fading it over these two distances instead costs nothing and cannot step.
export const RIVER_HILL_SUPPRESSION_INNER = 80;
export const RIVER_HILL_SUPPRESSION_OUTER = RIVER_QUERY_RADIUS;

// --- Meanders (riverCentreline.ts) ---------------------------------------------------------
// The raw centreline is a handful of cell-border midpoints hundreds of units apart, so a river
// reads as long straight runs meeting at angles. These shape it into something that wanders.

// Arc step the raw chain is resampled at before being displaced. Sets how finely the wave can be
// followed; below the detail wavelength by enough to resolve it.
export const RIVER_MEANDER_SAMPLE_STEP = 12;

// The noise rarely comes near its limits, so it is raised by this (and clipped): the swings then use
// the room they have.
export const RIVER_MEANDER_GAIN = 2.5;

// Ceiling on the sideways displacement. The ACTUAL amplitude is the smaller of this and a fraction
// of the local corridor - see RIVER_MEANDER_ROOM_FRACTION - so this only binds where cells are
// unusually large.
export const RIVER_MEANDER_MAX_AMPLITUDE = 300;

// Fraction of the local corridor half-width (half the distance between the two cells whose border
// the river is following) the meander is allowed to use. This is the guard on zone boundaries:
// area borders ARE cell borders, so a meander that stays well inside the corridor between two
// cells cannot swing across into a neighbouring biome, however large the wave gets elsewhere.
export const RIVER_MEANDER_ROOM_FRACTION = 1.0;

// Fraction of the MEASURED clearance - the distance from a point on the raw line to the edge of the
// cells the river's path runs through - the meander may use. This is the bound that actually holds
// the river inside its own corridor, and therefore inside its own zones; the two above are
// per-vertex estimates that only bind where a cell is unusually large. Measured, raising it much
// past this starts putting centreline points into zones the straight river never touched.
export const RIVER_MEANDER_CLEARANCE_FRACTION = 0.85;

// Displacing a line sideways makes it cross itself wherever the offset exceeds the local radius of
// curvature - the standard offset-curve cusp, and at a sharp corner of the generated path the
// radius is small. Measured, that produced 1-11 crossings per seed, all of them tiny loops of
// 10-600 units of arc. Bounding the amplitude by curvature would trade real meanders away to avoid
// them; excising the loops afterwards costs nothing and is exact, so riverCentreline.ts does that
// instead and no constant is needed here.

// The swings are the river's own size: how long and how wide each is goes by the river's width
// there (its bed's, from the length above that point, as riverLevels.ts grows it), so a headwater
// stream wriggles in small turns and a broad river sweeps. Both in widths of the river; the long
// wave no shorter than RIVER_MEANDER_MIN_WAVELENGTH, the smaller wobble this share of it.
// Lengths run in ARC LENGTH along the river, not in world distance - that is what makes the wave
// travel along the channel rather than being a noise field stamped over it.
export const RIVER_MEANDER_WAVELENGTH_PER_WIDTH = 10;
export const RIVER_MEANDER_AMPLITUDE_PER_WIDTH = 3;
export const RIVER_MEANDER_MIN_WAVELENGTH = 180;
export const RIVER_MEANDER_DETAIL_WAVELENGTH_RATIO = 0.4;

// Where the path already bends, it is left to be the bend: the swing fades as the line's heading
// turns, over this distance either side, from the first angle to the second (radians), down to
// 1 - RIVER_MEANDER_BEND_DAMPING of itself.
export const RIVER_MEANDER_BEND_REACH = 100;
export const RIVER_MEANDER_BEND_ANGLE: [number, number] = [0.25, 0.9];
export const RIVER_MEANDER_BEND_DAMPING = 0.85;
export const RIVER_MEANDER_DETAIL_RATIO = 0.45;

// Distance over which the displacement fades in from each end. The mouth point sits exactly on the
// lake, trunk or coastline the river drains into, and must not be moved off it.
export const RIVER_MEANDER_END_TAPER = 120;

// Chaikin passes, then the deviation below which a point is dropped again. The rounding is what
// removes the original chain's corners; the simplification is purely a cost control, and at a
// couple of units it is invisible against a channel over a hundred units wide.
export const RIVER_SMOOTHING_PASSES = 2;
export const RIVER_SIMPLIFY_TOLERANCE = 1.5;

// Continues cells/config.ts's salt sequence (601-610, 613-617, 620-621) and boundaryHillsConfig.ts's 611-612 -
// must not collide with any of those, or the "independent" noise fields become identical.
export const RIVER_EDGE_NOISE_SALT = 618;
export const RIVER_MEANDER_SALT = 619;

// Which of a world's rivers are tributaries (riverGeneration.ts) - the next free salt after 621.
export const RIVER_TRIBUTARY_SALT = 622;
// The fords' own roll (riverLevels.ts).
export const RIVER_FORD_SALT = 623;

// --- Rivers at their own level (riverLevels.ts) ------------------------------------------------
// With `riverLevels` on, a river no longer sits in a bed sunk below the sea: its water has a surface of
// its own that runs from the ground it rises on down to the sea (or to the river it joins), and the
// channel is cut that deep under it.

// How deep the water is under its own surface, mouth to source, metres. Shallower than the legacy bed
// (-8 .. -3) because the surface follows the land instead of waiting at 0: the bank is cut from the
// surface down, so a deep channel on a high hill would be a canyon.
export const RIVER_WATER_DEPTH_MOUTH = 3.5;
export const RIVER_WATER_DEPTH_SOURCE = 1.5;
// Where the ground is cut down to the water, the bank stands this far over it at the centreline.
export const RIVER_FREEBOARD = 0.6;
// At its own level a river's bed (half of it) and water grow from a spring's toward the mouth's
// (RIVER_BED_HALF_WIDTH_MOUTH, RIVER_WATER_DEPTH_MOUTH) with the river above them: 1 - e^(-length /
// RIVER_WIDTH_LENGTH), length counting its own way back to its spring and every tributary joined above
// (one within RIVER_JOIN_WIDTH_REACH of its line). A 0.5 km stream reaches a fifth of the way, 2 km two
// thirds.
export const RIVER_WIDTH_LENGTH = 2000;
export const RIVER_JOIN_WIDTH_REACH = 60;
export const RIVER_SPRING_HALF_WIDTH = 2.5;
export const RIVER_SPRING_DEPTH = 0.6;
// Boulders gather round a spring (foliage/treeScatter.ts): fading from full density within the first
// distance to none past the second, metres from the source.
export const RIVER_SPRING_ROCKS: [number, number] = [6, 18];
export const RIVER_SPRING_ROCK_DENSITY = 0.8;
// The least the surface falls per metre of river, so no stretch is dead level.
export const RIVER_MIN_FALL = 0.003;
// Past a river's reach the line its waterside layers read "above the water" from falls back toward the
// sea's level this many metres per metre (TerrainSample.waterLine): far enough out it is the sea's again.
export const RIVER_WATERLINE_FADE = 0.35;
// A river reads its own channel as ground it must stay under where it comes back past itself, beyond
// twice its reach plus this many metres along it either way of a station (riverLevels.ts).
export const RIVER_OWN_STRETCH = 40;
// The most the surface falls per metre - under the bank's slope, or a steep stretch's own bank below it
// would cut under the water above (a steep head becomes a gully cut into the hill instead).
export const RIVER_MAX_FALL = 0.15;
// ...and no more than this many metres over the width of its own flat bed (see riverLevels.ts).
export const RIVER_MAX_UNDERCUT = 0.7;
// Stations along a river: one every this many metres of arc (the surface, depth and reach are sampled there).
export const RIVER_STATION_SPACING = 24;
// Smoothing passes over the surface profile, so it does not step where the ground does.
export const RIVER_LEVEL_SMOOTHING = 6;
// A river whose mouth is within this of an earlier river's line is carried on to it (riverField.ts),
// so a tributary's water meets its trunk's.
export const RIVER_TRIBUTARY_LINK = 600;
// A river takes its mouth's level from an earlier river when its mouth is within this of that river's line.
export const RIVER_JOIN_REACH = 900;
// Fords: shallow riffles a road can cross without a bridge. How many a river may have, how long each
// is, how deep the water is there (wading, not swimming) and the shortest river that gets any.
export const RIVER_FORDS_MAX = 2;
export const RIVER_FORD_LENGTH = 70;
export const RIVER_FORD_DEPTH = 0.25;
export const RIVER_FORD_MIN_LENGTH = 700;
// The margin added to a river's computed reach (its jitter, a little more) so water at the edge is not cut off.
export const RIVER_REACH_MARGIN = 3;

// --- Dry side valleys (dryValleys.ts) ------------------------------------------------------
export const DRY_VALLEY_SALT = 624;
// One about every this many metres of each bank (half to one and a half of it).
export const DRY_VALLEY_SPACING = 140;
// How long one is, metres - about a third of a river - and the shortest kept.
export const DRY_VALLEY_LENGTH: [number, number] = [180, 650];
export const DRY_VALLEY_MIN_LENGTH = 70;
export const DRY_VALLEY_STEP = 12;
// How fast its bed may climb: three times a river's (RIVER_MAX_FALL).
export const DRY_VALLEY_MAX_FALL = RIVER_MAX_FALL * 3;
// How far under the ground its bed lies, shallowing to nothing at its head, and the most it cuts.
export const DRY_VALLEY_DEPTH = 6;
export const DRY_VALLEY_MAX_CUT = 16;
// Half its flat bed, how fast its sides climb, and how far out it can cut (fading from 0.6 of it).
export const DRY_VALLEY_BED_HALF_WIDTH = 3;
export const DRY_VALLEY_SIDE_SLOPE = 0.5;
export const DRY_VALLEY_REACH = 45;
// One ends where it comes this near another.
export const DRY_VALLEY_APART = 35;
