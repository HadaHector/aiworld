import type { PropGenerator } from "../propGenerator";
import { felledLog, logStack } from "./logs";
import { barrel, choppingBlock, crate, gate, grindstone, sawbuck } from "./woodwork";
import { heap, signpost, trough, well } from "./yard";
import { drystoneWall, railFence } from "./walls";
import { hedge } from "./hedges";
import { anvil, coalBin, forge, quenchTub, smithRack } from "./smithy";
import { haystack } from "./hay";
import { fingerArm, fingerpost } from "./signs";
import { antlerMount, campfire, firewoodStack, gameGallows, herbBundle, hideFrame, houndKennel } from "./lodge";
import { archBridge, pierBridge } from "./bridges";
import { gravePost, headstone, lychgate, tomb, urn } from "./graves";
import { altar, armchair, banner, bed, bench, cabinet, candles, chair, chandelier, chest, counter, fireplace, lantern, rack, sack, sconce, stool, stove, table, wallTorch } from "./furniture";
import { crystals } from "./crystals";
import { minerTools, mineCart, orePile, oreVein, turnplate, railTrack, timberFrame, wallShoring, windlass } from "./mine";
import { menhir, offeringSlab, treeMarker } from "./stones";
import { dryingRack, jetty, lobsterPot, mooringPost, rowBoat } from "./shore";
import { lookout, spit, weaponRack } from "./camp";
import { charcoalKiln, limeKiln } from "./burners";
import { cabbageField, grainField, scarecrow, sunflowerField } from "./crops";
import { bottles, produceCrate, shopCounter, wallShelves } from "./shop";

/** Every prop generator, by the name a prop's `type` gives. A new one is a file of its own here,
 *  and a line in this table - its settings are read from its own `params`. */
export const PROP_GENERATORS: Record<string, PropGenerator> = {
  logStack,
  felledLog,
  choppingBlock,
  sawbuck,
  crate,
  barrel,
  grindstone,
  gate,
  well,
  trough,
  heap,
  signpost,
  fingerpost,
  fingerArm,
  pierBridge,
  archBridge,
  charcoalKiln,
  limeKiln,
  cabbageField,
  sunflowerField,
  grainField,
  scarecrow,
  railFence,
  hedge,
  forge,
  anvil,
  quenchTub,
  smithRack,
  coalBin,
  haystack,
  headstone,
  gravePost,
  tomb,
  lychgate,
  drystoneWall,
  table,
  chair,
  armchair,
  stool,
  bench,
  bed,
  cabinet,
  chest,
  sack,
  counter,
  fireplace,
  stove,
  lantern,
  altar,
  candles,
  crystals,
  chandelier,
  urn,
  sconce,
  wallTorch,
  banner,
  rack,
  hideFrame,
  gameGallows,
  houndKennel,
  firewoodStack,
  campfire,
  antlerMount,
  herbBundle,
  menhir,
  offeringSlab,
  treeMarker,
  timberFrame,
  wallShoring,
  railTrack,
  mineCart,
  minerTools,
  orePile,
  oreVein, turnplate,
  windlass,
  jetty,
  rowBoat,
  dryingRack,
  lobsterPot,
  mooringPost,
  lookout,
  spit,
  weaponRack,
  shopCounter,
  wallShelves,
  produceCrate,
  bottles,
};
