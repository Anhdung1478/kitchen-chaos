// Facing byte f (0–255) ↔ direction (contracts §5.3): angle f · 2π / 256 from +x toward +y.
// The only trigonometry in physics is atan2 in quantizeFacing. The direction table holds no computed
// trigonometry at all, so it is the same doubles on every JavaScript engine.

const FACING_COUNT = 256;

/**
 * cos and sin of k · 2π / 256 for k = 0…32 (the first octant), as literals within 1e-15 of the true
 * values. Step 0 is exactly (1, 0); step 32 uses the double nearest √½ for both coordinates.
 */
const OCTANT: readonly (readonly [number, number])[] = [
  [1, 0],
  [0.9996988186962042, 0.024541228522912288],
  [0.9987954562051724, 0.049067674327418015],
  [0.9972904566786902, 0.07356456359966743],
  [0.9951847266721969, 0.0980171403295606],
  [0.99247953459871, 0.1224106751992162],
  [0.989176509964781, 0.14673047445536175],
  [0.9852776423889412, 0.17096188876030122],
  [0.9807852804032304, 0.19509032201612825],
  [0.9757021300385286, 0.2191012401568698],
  [0.970031253194544, 0.24298017990326387],
  [0.9637760657954398, 0.26671275747489837],
  [0.9569403357322088, 0.29028467725446233],
  [0.9495281805930367, 0.3136817403988915],
  [0.9415440651830208, 0.33688985339222005],
  [0.932992798834739, 0.3598950365349881],
  [0.9238795325112867, 0.3826834323650898],
  [0.9142097557035307, 0.40524131400498986],
  [0.9039892931234433, 0.4275550934302821],
  [0.8932243011955153, 0.44961132965460654],
  [0.881921264348355, 0.47139673682599764],
  [0.8700869911087115, 0.49289819222978404],
  [0.8577286100002721, 0.5141027441932217],
  [0.8448535652497071, 0.5349976198870972],
  [0.8314696123025452, 0.5555702330196022],
  [0.8175848131515837, 0.5758081914178453],
  [0.8032075314806449, 0.5956993044924334],
  [0.7883464276266063, 0.6152315905806268],
  [0.773010453362737, 0.6343932841636455],
  [0.7572088465064846, 0.6531728429537768],
  [0.7409511253549592, 0.6715589548470183],
  [0.724247082951467, 0.6895405447370668],
  [0.7071067811865476, 0.7071067811865476],
];

/** Exact negation that never produces −0: the table holds +0 only. */
function neg(v: number): number {
  return 0 - v;
}

/** (cos, sin) of j · 2π / 256 for j = 0…63: the octant, then its mirror across the diagonal. */
function firstQuadrant(j: number): readonly [number, number] {
  const e = j <= 32 ? OCTANT[j] : OCTANT[64 - j];
  if (e === undefined) throw new Error(`facing table: no octant entry for ${j}`);
  return j <= 32 ? e : [e[1], e[0]];
}

/**
 * facingVector's lookup table, built once at module load by exact swaps and negations of OCTANT
 * (a quarter turn maps (x, y) to (−y, x)). So the cardinals are exactly (±1, 0) and (0, ±1), the
 * diagonals are (±√½, ±√½) with one literal, every vector is the exact negation of its opposite and
 * the exact mirror of its reflections across both axes and the diagonals. Zero is always +0.
 */
const TABLE: readonly Readonly<{ x: number; y: number }>[] = Object.freeze(
  Array.from({ length: FACING_COUNT }, (_, k) => {
    const [c, s] = firstQuadrant(k % 64);
    const quarter = Math.floor(k / 64);
    const [x, y] =
      quarter === 0
        ? [c, s]
        : quarter === 1
          ? [neg(s), c]
          : quarter === 2
            ? [neg(c), neg(s)]
            : [s, neg(c)];
    return Object.freeze({ x, y });
  }),
);

/** Math.round(atan2(my, mx) × 128 / π), wrapped into 0–255. */
export function quantizeFacing(mx: number, my: number): number {
  return (
    ((Math.round((Math.atan2(my, mx) * 128) / Math.PI) % FACING_COUNT) + FACING_COUNT) %
    FACING_COUNT
  );
}

/** Unit vector for a facing byte (any integer; wrapped into 0–255). The returned object is frozen. */
export function facingVector(facing: number): { x: number; y: number } {
  const v = TABLE[((facing % FACING_COUNT) + FACING_COUNT) % FACING_COUNT];
  if (v === undefined) throw new Error(`invalid facing: ${facing}`);
  return v;
}
