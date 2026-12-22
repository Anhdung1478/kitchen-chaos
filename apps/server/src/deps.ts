import type { ContentCatalog } from "./content/catalog";
import type { AppConfig } from "./config/env";
import type { PrismaClient } from "./db/prisma";
import type { Mailer } from "./mail/mailer";
import type { MatchEngine } from "./match/engine";
import type { Clock } from "./time/clock";
import type { Logger } from "./util/logger";
import type { RandomSource } from "./util/random";

/** Everything the server needs from outside, injected so tests can replace it. */
export interface ServerDeps {
  config: AppConfig;
  prisma: PrismaClient;
  clock: Clock;
  random: RandomSource;
  logger: Logger;
  catalog: ContentCatalog;
  engine: MatchEngine;
  /** Sends the password-reset codes; null when the server has no mail sender. */
  mailer: Mailer | null;
}
