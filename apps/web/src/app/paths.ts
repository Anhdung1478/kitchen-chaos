export const PATHS = {
  login: "/login",
  register: "/register",
  forgotPassword: "/forgot-password",
  menu: "/",
  lobby: "/lobby",
  game: "/game",
  results: "/results",
  profile: "/profile",
  history: "/history",
  howToPlay: "/how-to-play",
  settings: "/settings",
} as const;

/** Dev-only sound board (routes.tsx adds it only when `devRoutesEnabled()`). Not in `PATHS`: never a login target. */
export const DEV_SOUND_PATH = "/dev/sound";

/**
 * Dev routes exist only on the Vite dev server (mode "development"). `vite build` uses mode
 * "production" and the end-to-end build "test", whatever NODE_ENV says.
 */
export function devRoutesEnabled(): boolean {
  return import.meta.env.DEV && import.meta.env.MODE === "development";
}

/** The sign-in screens: one frame, in which only the plate and its greeting change. */
export const GUEST_PATHS: ReadonlySet<string> = new Set([
  PATHS.login,
  PATHS.register,
  PATHS.forgotPassword,
]);

/** Where a player may be sent after logging in: the guest screens are not (a pointless hop). */
const KNOWN_PATHS: ReadonlySet<string> = new Set(
  Object.values(PATHS).filter((p) => !GUEST_PATHS.has(p)),
);

/**
 * The `next` parameter of `/login?next=...` is attacker-controlled. It is accepted only when it is
 * exactly one of the app's own paths (other than the guest screens), which also rules out `//host`,
 * `/\host`, absolute URLs and anything with a scheme. Anything else becomes the main menu.
 */
export function safeNext(raw: string | null | undefined): string {
  return raw !== null && raw !== undefined && KNOWN_PATHS.has(raw) ? raw : PATHS.menu;
}

/** `path` with a `next` parameter, unless `next` is the main menu (the default). */
export function withNext(path: string, next: string): string {
  return next === PATHS.menu ? path : `${path}?next=${encodeURIComponent(next)}`;
}
