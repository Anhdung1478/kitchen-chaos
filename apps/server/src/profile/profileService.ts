import { openStages } from "@kc/game-content";
import {
  DEFAULT_SETTINGS,
  SettingsDtoSchema,
  StarsSchema,
  type LevelProgressDto,
  type ProfileDto,
  type ProfileResponse,
  type SettingsDto,
  type UpdateProfileRequest,
} from "@kc/shared";
import { AuthStoreError } from "../auth/authService";
import type { ContentCatalog } from "../content/catalog";
import type { PrismaClient } from "../db/prisma";
import { ApiError } from "../http/errors";

const PROFILE_SELECT = {
  userId: true,
  displayName: true,
  chefId: true,
  matchesPlayed: true,
  ordersCompleted: true,
  ordersFailed: true,
  totalScore: true,
  bestScore: true,
  totalStars: true,
  user: { select: { username: true } },
} as const;

interface ProfileRow {
  userId: string;
  displayName: string;
  chefId: string;
  matchesPlayed: number;
  ordersCompleted: number;
  ordersFailed: number;
  totalScore: number;
  bestScore: number;
  totalStars: number;
  user: { username: string };
}

function toProfileDto(row: ProfileRow): ProfileDto {
  return {
    userId: row.userId,
    username: row.user.username,
    displayName: row.displayName,
    chefId: row.chefId,
    matchesPlayed: row.matchesPlayed,
    ordersCompleted: row.ordersCompleted,
    ordersFailed: row.ordersFailed,
    totalScore: row.totalScore,
    bestScore: row.bestScore,
    totalStars: row.totalStars,
  };
}

interface StoredSettings {
  audio: unknown;
  graphics: unknown;
  keyBindings: unknown;
  language: string;
}

const SETTING_FIELDS = ["audio", "graphics", "keyBindings", "language"] as const;

/** Stored columns to a valid `SettingsDto`: a field that no longer validates falls back to its default. */
function assembleSettings(stored: StoredSettings): SettingsDto {
  const whole = SettingsDtoSchema.safeParse(stored);
  if (whole.success) return whole.data;
  let result: SettingsDto = { ...DEFAULT_SETTINGS };
  for (const field of SETTING_FIELDS) {
    const attempt = SettingsDtoSchema.safeParse({ ...DEFAULT_SETTINGS, [field]: stored[field] });
    if (attempt.success) result = { ...result, [field]: attempt.data[field] };
  }
  return result;
}

function prismaCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

/** Runs a query; a failure is rethrown with only its Prisma code or class (the message can hold user data). */
async function guarded<T>(operation: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new AuthStoreError(operation, error);
  }
}

/** Profile and settings of one user; every method is keyed by the id of the session's user. */
export class ProfileService {
  private readonly prisma: PrismaClient;
  private readonly catalog: ContentCatalog;
  private readonly unlockAll: boolean;

  constructor(deps: { prisma: PrismaClient; catalog: ContentCatalog; unlockAll?: boolean }) {
    this.unlockAll = deps.unlockAll ?? false;
    this.prisma = deps.prisma;
    this.catalog = deps.catalog;
  }

  async getProfile(userId: string): Promise<ProfileResponse> {
    const [row, progress, account] = await guarded("profile read", () =>
      this.prisma.$transaction([
        this.prisma.playerProfile.findUnique({ where: { userId }, select: PROFILE_SELECT }),
        this.prisma.levelProgress.findMany({ where: { userId }, orderBy: { levelId: "asc" } }),
        this.prisma.user.findUnique({ where: { id: userId }, select: { allStagesOpen: true } }),
      ]),
    );
    if (row === null) throw new ApiError(404, "not_found");
    const levelProgress: LevelProgressDto[] = progress.map((p) => ({
      levelId: p.levelId,
      bestScore: p.bestScore,
      bestStars: StarsSchema.parse(p.bestStars),
      matchesCompleted: p.matchesCompleted,
    }));
    const bestStars = Object.fromEntries(progress.map((p) => [p.levelId, p.bestStars]));
    const allOpen = this.unlockAll || account?.allStagesOpen === true;
    return {
      profile: toProfileDto(row),
      levelProgress,
      openStages: openStages(bestStars, allOpen),
    };
  }

  async updateProfile(userId: string, patch: UpdateProfileRequest): Promise<ProfileDto> {
    if (patch.chefId !== undefined && !this.catalog.isChef(patch.chefId)) {
      throw new ApiError(400, "validation", undefined, { chefId: "invalid" });
    }
    const data: { displayName?: string; chefId?: string } = {};
    if (patch.displayName !== undefined) data.displayName = patch.displayName;
    if (patch.chefId !== undefined) data.chefId = patch.chefId;
    // One UPDATE that sets only the given columns, so two parallel patches of different fields both land.
    const row = await guarded("profile update", async () => {
      try {
        return await this.prisma.playerProfile.update({
          where: { userId },
          data,
          select: PROFILE_SELECT,
        });
      } catch (error) {
        // P2025: no profile row for this user.
        if (prismaCode(error) === "P2025") throw new ApiError(404, "not_found");
        throw error;
      }
    });
    return toProfileDto(row);
  }

  async setChef(userId: string, chefId: string): Promise<void> {
    await this.updateProfile(userId, { chefId });
  }

  async getSettings(userId: string): Promise<SettingsDto> {
    const row = await guarded("settings read", () =>
      this.prisma.playerSettings.findUnique({
        where: { userId },
        select: { audio: true, graphics: true, keyBindings: true, language: true },
      }),
    );
    return row === null ? { ...DEFAULT_SETTINGS } : assembleSettings(row);
  }

  async putSettings(userId: string, settings: SettingsDto): Promise<SettingsDto> {
    const data = {
      audio: settings.audio,
      graphics: settings.graphics,
      keyBindings: settings.keyBindings,
      language: settings.language,
    };
    const select = { audio: true, graphics: true, keyBindings: true, language: true } as const;
    const row = await guarded("settings write", async () => {
      try {
        return await this.prisma.playerSettings.upsert({
          where: { userId },
          create: { userId, ...data },
          update: data,
          select,
        });
      } catch (error) {
        // P2002: a parallel first PUT created the row between our check and insert; update it.
        if (prismaCode(error) !== "P2002") throw error;
        return this.prisma.playerSettings.update({ where: { userId }, data, select });
      }
    });
    return assembleSettings(row);
  }
}
