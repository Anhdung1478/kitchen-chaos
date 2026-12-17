// Angle maths shared by targeting and catching (contracts §5.4, §5.7). Only + - * /, so the result is
// the same double on every JavaScript engine.

/** cos of an angle in degrees as a Taylor series (only + - * /): identical on every engine. */
export function cosOfDegrees(deg: number): number {
  const x = (deg * Math.PI) / 180;
  const x2 = x * x;
  let term = 1;
  let sum = 1;
  for (let k = 1; k <= 16; k++) {
    term = (-term * x2) / ((2 * k - 1) * (2 * k));
    sum += term;
  }
  return sum;
}
