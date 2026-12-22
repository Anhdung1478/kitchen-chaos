import type { SessionService } from "../../../apps/server/src/auth/sessionService";
import { normalizeEmail, SESSION_COOKIE_NAME, type UserDto } from "../../../packages/shared/src";
import { getTestPrisma } from "./db";
import type { TestServer } from "./testServer";

const DEFAULT_PASSWORD = "correct horse battery";

let seeded = 0;

/** A new session of an existing user without a login: it passes the user's current password hash. */
export async function createSession(
  sessions: SessionService,
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const { passwordHash } = await getTestPrisma().user.findUniqueOrThrow({
    where: { id: userId },
    select: { passwordHash: true },
  });
  return sessions.create(userId, passwordHash);
}

/**
 * Creates a user with its profile and settings, and a session, through the server's services and
 * Prisma: no HTTP and no rate limiter. `cookie` is ready for a `Cookie` header.
 */
export async function seedUser(
  server: TestServer,
  opts: { username?: string; password?: string; email?: string } = {},
): Promise<{ user: UserDto; token: string; cookie: string; password: string }> {
  seeded += 1;
  const username = opts.username ?? `chef_${seeded}`;
  const password = opts.password ?? DEFAULT_PASSWORD;
  const email = normalizeEmail(opts.email ?? `${username}@example.com`);
  const passwordHash = await server.services.passwords.hash(password);
  const user = await server.prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { username, usernameLower: username.toLowerCase(), email, passwordHash },
      select: { id: true, username: true },
    });
    const profile = await tx.playerProfile.create({
      data: { userId: created.id, displayName: username },
      select: { displayName: true, chefId: true },
    });
    await tx.playerSettings.create({ data: { userId: created.id }, select: { userId: true } });
    return { id: created.id, username: created.username, ...profile };
  });
  const { token } = await server.services.sessions.create(user.id, passwordHash);
  return { user, token, cookie: `${SESSION_COOKIE_NAME}=${token}`, password };
}
