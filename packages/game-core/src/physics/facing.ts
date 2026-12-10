// Facing byte f (0–255) ↔ direction (contracts §5.3): angle f · 2π / 256 from +x toward +y.
// The only trigonometry in physics: atan2 in quantizeFacing and cos/sin in the table below.

const FACING_COUNT = 256;

/** facingVector's lookup table, built once at module load and never written again. */
const TABLE: readonly Readonly<{ x: number; y: number }>[] = Object.freeze(
  Array.from({ length: FACING_COUNT }, (_, i) => {
    const angle = (i * 2 * Math.PI) / FACING_COUNT;
    return Object.freeze({ x: Math.cos(angle), y: Math.sin(angle) });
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
