import { normalizeEmail } from "@kc/shared";
import type { PrismaClient } from "../db/prisma";

export interface CommandResult {
  /** 0: done. 1: no such account. 2: wrong arguments. */
  exitCode: 0 | 1 | 2;
  /** One line for the terminal. It never contains an argument. */
  message: string;
}

const USAGE: CommandResult = {
  exitCode: 2,
  message: "Usage: pnpm account:all-stages <e-mail> on|off",
};

/** Opens every stage for one account, or takes that back. Stars and history are not touched. */
export async function setAllStages(
  prisma: PrismaClient,
  args: readonly string[],
): Promise<CommandResult> {
  const [address, state, ...rest] = args;
  if (address === undefined || (state !== "on" && state !== "off") || rest.length > 0) {
    return USAGE;
  }
  // The address is unique, so this changes one account or none.
  const { count } = await prisma.user.updateMany({
    where: { email: normalizeEmail(address) },
    data: { allStagesOpen: state === "on" },
  });
  if (count === 0) return { exitCode: 1, message: "no such account" };
  return { exitCode: 0, message: `success: all stages ${state}` };
}
