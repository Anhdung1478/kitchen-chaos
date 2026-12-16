import type { ModelKey } from "../keys";

/**
 * What the audit cannot cover yet because the piece does not exist: each entry is the name of a `it.todo` in the audit
 * tests. The audit runs over what is registered; when Milestone 5 builds one of these, delete its entry and its todo.
 */
export const MILESTONE_5_ENV_KEYS: readonly ModelKey[] = [
  "env:night-market",
  "env:floating-restaurant",
];

export const MILESTONE_5_REASON = "built in Milestone 5";
