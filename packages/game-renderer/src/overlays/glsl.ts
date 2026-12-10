/** A number as a GLSL float literal ("4.0", never "4"). */
export function glsl(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(Number(value.toFixed(6)));
}
