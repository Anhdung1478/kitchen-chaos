import type { Player } from "./fixtures";

/**
 * Console warnings tolerated: the known three.js deprecation, and the software-GL driver's own
 * performance notice (headless SwiftShader; no app code reads pixels back). Errors are never
 * tolerated.
 */
export const ALLOWED_WARNINGS: readonly RegExp[] = [
  /THREE\.Clock: This module has been deprecated/,
  /GL Driver Message \(OpenGL, Performance, .*\): GPU stall due to ReadPixels/,
];

/** Every console error, and every warning not allowed above, as "client i: type: text". */
export function unexpectedConsoleProblems(players: readonly Player[]): string[] {
  return players.flatMap((p, i) =>
    p.consoleProblems
      .filter(
        (text) => !(text.startsWith("warning: ") && ALLOWED_WARNINGS.some((re) => re.test(text))),
      )
      .map((text) => `client ${i}: ${text}`),
  );
}
