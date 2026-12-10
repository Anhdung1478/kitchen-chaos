export const PATHS = {
  login: "/login",
  register: "/register",
  menu: "/",
  lobby: "/lobby",
  game: "/game",
  results: "/results",
  profile: "/profile",
  history: "/history",
  howToPlay: "/how-to-play",
  settings: "/settings",
} as const;

const KNOWN_PATHS: ReadonlySet<string> = new Set(Object.values(PATHS));

/**
 * The `next` parameter of `/login?next=...` is attacker-controlled. It is accepted only when it is
 * exactly one of the app's own paths, which also rules out `//host`, `/\host`, absolute URLs and
 * anything with a scheme. Anything else becomes the main menu.
 */
export function safeNext(raw: string | null | undefined): string {
  return raw !== null && raw !== undefined && KNOWN_PATHS.has(raw) ? raw : PATHS.menu;
}

/** `path` with a `next` parameter, unless `next` is the main menu (the default). */
export function withNext(path: string, next: string): string {
  return next === PATHS.menu ? path : `${path}?next=${encodeURIComponent(next)}`;
}
