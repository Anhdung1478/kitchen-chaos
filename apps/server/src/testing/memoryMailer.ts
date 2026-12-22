import type { Mailer, ResetCodeMail } from "../mail/mailer";

/** The tests' sender: keeps every mail and sends nothing. */
export class MemoryMailer implements Mailer {
  readonly sent: ResetCodeMail[] = [];

  sendResetCode(mail: ResetCodeMail): Promise<void> {
    this.sent.push(mail);
    return Promise.resolve();
  }
}
