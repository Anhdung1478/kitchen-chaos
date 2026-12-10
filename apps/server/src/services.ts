import type { ServerDeps } from "./deps";

/** The server's services. Later tasks add fields. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Services {}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the tasks that add services
export function createServices(_deps: ServerDeps): Services {
  return {};
}
