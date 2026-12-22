import type { Logger } from "../util/logger";
import type { Mailer, ResetCodeMail } from "./mailer";

/**
 * The development sender: prints the code on the server's console instead of mailing it. It is the
 * one place that logs an address and a code, so it refuses to exist in production, whatever the
 * configuration says.
 */
export class ConsoleMailer implements Mailer {
  constructor(
    nodeEnv: string,
    private readonly logger: Logger,
  ) {
    if (nodeEnv !== "development" && nodeEnv !== "test") {
      throw new Error("The console mail sender is for development and tests only");
    }
  }

  sendResetCode({ to, code }: ResetCodeMail): Promise<void> {
    this.logger.info("password reset code (development only, no mail was sent)", { to, code });
    return Promise.resolve();
  }
}
