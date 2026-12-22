import type { PrismaClient } from "../db/prisma";
import type { StageProgress } from "../rooms/stages";
import { AuthStoreError } from "../auth/authService";

/** Reads what a player has won, for the stages they may play (milestone-11.md). */
export class ProgressService {
  private readonly prisma: PrismaClient;
  private readonly unlockAll: boolean;

  constructor(deps: { prisma: PrismaClient; unlockAll: boolean }) {
    this.prisma = deps.prisma;
    this.unlockAll = deps.unlockAll;
  }

  /** Nothing won, for a player whose progress cannot be read. The server setting still counts. */
  get unknown(): StageProgress {
    return { bestStars: {}, allOpen: this.unlockAll };
  }

  /** A failure is rethrown with only its Prisma code or class. */
  async load(userId: string): Promise<StageProgress> {
    let row;
    try {
      row = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          allStagesOpen: true,
          levelProgress: { select: { levelId: true, bestStars: true } },
        },
      });
    } catch (error) {
      throw new AuthStoreError("progress look-up", error);
    }
    if (row === null) return this.unknown;
    return {
      bestStars: Object.fromEntries(row.levelProgress.map((p) => [p.levelId, p.bestStars])),
      allOpen: this.unlockAll || row.allStagesOpen,
    };
  }
}
