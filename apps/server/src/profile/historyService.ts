import {
  StarsSchema,
  type MatchHistoryEntry,
  type MatchHistoryQuery,
  type MatchHistoryResponse,
} from "@kc/shared";
import { AuthStoreError } from "../auth/authService";
import type { PrismaClient } from "../db/prisma";
import { ApiError } from "../http/errors";
import { decodeCursor, encodeCursor } from "./cursor";

/** Shown if a participant's profile row is gone (account deletion removes both together). */
const UNKNOWN_DISPLAY_NAME = "Chef";

const PARTICIPANT_SELECT = {
  slot: true,
  chefId: true,
  personalBest: true,
  ordersDelivered: true,
  itemsChopped: true,
  itemsCooked: true,
  dishesWashed: true,
  itemsThrown: true,
  match: {
    select: {
      id: true,
      levelId: true,
      playerCount: true,
      startedAt: true,
      endedAt: true,
      finalScore: true,
      stars: true,
      ordersCompleted: true,
      ordersFailed: true,
      tipsTotal: true,
      bestCombo: true,
      participants: {
        orderBy: { slot: "asc" },
        select: {
          userId: true,
          slot: true,
          chefId: true,
          user: { select: { profile: { select: { displayName: true } } } },
        },
      },
    },
  },
} as const;

/** A finished-match list of one user, keyed by the id of the session's user. */
export class HistoryService {
  private readonly prisma: PrismaClient;

  constructor(deps: { prisma: PrismaClient }) {
    this.prisma = deps.prisma;
  }

  /**
   * One page, newest first (finish time, then match id). A constant number of queries whatever the
   * page size, none per match: this user's participant rows, then their matches, all participants
   * of those matches and the display names, each batched.
   * A cursor that does not decode is a 400 before any query runs.
   */
  async list(userId: string, query: MatchHistoryQuery): Promise<MatchHistoryResponse> {
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (after === null) throw new ApiError(400, "validation", undefined, { cursor: "invalid" });

    const rows = await this.find(userId, query.limit, after);
    const page = rows.slice(0, query.limit);
    const matches: MatchHistoryEntry[] = page.map((row) => ({
      matchId: row.match.id,
      levelId: row.match.levelId,
      playerCount: row.match.playerCount,
      startedAt: row.match.startedAt.toISOString(),
      endedAt: row.match.endedAt.toISOString(),
      finalScore: row.match.finalScore,
      stars: StarsSchema.parse(row.match.stars),
      ordersCompleted: row.match.ordersCompleted,
      ordersFailed: row.match.ordersFailed,
      tipsTotal: row.match.tipsTotal,
      bestCombo: row.match.bestCombo,
      slot: row.slot,
      chefId: row.chefId,
      personalBest: row.personalBest,
      stats: {
        ordersDelivered: row.ordersDelivered,
        itemsChopped: row.itemsChopped,
        itemsCooked: row.itemsCooked,
        dishesWashed: row.dishesWashed,
        itemsThrown: row.itemsThrown,
      },
      players: row.match.participants.map((p) => ({
        userId: p.userId,
        displayName: p.user.profile?.displayName ?? UNKNOWN_DISPLAY_NAME,
        slot: p.slot,
        chefId: p.chefId,
      })),
    }));
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeCursor(last.match.endedAt, last.match.id)
        : null;
    return { matches, nextCursor };
  }

  private async find(
    userId: string,
    limit: number,
    after: { endedAt: Date; matchId: string } | undefined,
  ) {
    try {
      return await this.prisma.matchParticipant.findMany({
        where: {
          userId,
          ...(after === undefined
            ? {}
            : {
                match: {
                  OR: [
                    { endedAt: { lt: after.endedAt } },
                    { endedAt: after.endedAt, id: { lt: after.matchId } },
                  ],
                },
              }),
        },
        orderBy: [{ match: { endedAt: "desc" } }, { matchId: "desc" }],
        take: limit + 1,
        select: PARTICIPANT_SELECT,
      });
    } catch (error) {
      // Only the code or class is logged: a Prisma message can hold the query's arguments.
      throw new AuthStoreError("match history read", error);
    }
  }
}
