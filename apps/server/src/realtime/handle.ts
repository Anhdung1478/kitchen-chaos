import type { Err } from "@kc/shared";
import type { z } from "zod";
import type { Logger } from "../util/logger";
import { clientPayloadSchemas, type LobbyEvent } from "./schemas";
import type { SocketGuard } from "./socketGuard";
import type { KcSocket, RawClientEvents } from "./types";

/** A plain object becomes `{ ok: true, ...result }`; an `Err` is sent as it is. */
export type HandlerResult = Record<string, unknown> | Err;

/** The socket.io room every member of a game room joins. */
export const roomChannel = (code: string): string => `room:${code}`;

function isErr(result: HandlerResult): result is Err {
  return result["ok"] === false;
}

/**
 * Registers one `room:*` request on `socket`: it needs an ack function, is rate-limited
 * (`guard.allowLobby`), has its payload parsed with the shared schema, and answers through the ack
 * with `{ ok: true, ...result }` or `{ ok: false, code }`. A handler that throws is logged (never
 * with the payload) and answered `invalid_payload`. Past the invalid-payload limit the socket is
 * disconnected. A synchronous handler's result is acked in the same tick (no await in between).
 */
export function onLobbyRequest<K extends LobbyEvent>(
  socket: KcSocket,
  guard: SocketGuard,
  logger: Logger,
  event: K,
  handler: (
    payload: z.output<(typeof clientPayloadSchemas)[K]>,
  ) => Promise<HandlerResult> | HandlerResult,
): void {
  const invalid = (reply: ((response: Err) => void) | undefined): void => {
    const disconnect = guard.recordInvalid(socket.id);
    reply?.({ ok: false, code: "invalid_payload" });
    if (disconnect) {
      logger.info("socket disconnected for invalid payloads", { userId: socket.data.user.userId });
      socket.disconnect(true);
    }
  };

  const listener: RawClientEvents["room:create"] = (payload, ack) => {
    if (typeof ack !== "function") {
      invalid(undefined);
      return;
    }
    const reply = (response: object): void => {
      try {
        ack(response);
      } catch (error) {
        logger.error("sending an ack failed", {
          event,
          errorClass: error instanceof Error ? error.constructor.name : typeof error,
        });
      }
    };
    if (!guard.allowLobby(socket.id)) {
      reply({ ok: false, code: "rate_limited" });
      return;
    }
    const parsed = clientPayloadSchemas[event].safeParse(payload);
    if (!parsed.success) {
      invalid(reply);
      return;
    }
    const fail = (error: unknown): void => {
      logger.error("a room request failed", {
        event,
        userId: socket.data.user.userId,
        errorClass: error instanceof Error ? error.constructor.name : typeof error,
      });
      reply({ ok: false, code: "invalid_payload" });
    };
    const finish = (result: HandlerResult): void => {
      reply(isErr(result) ? result : { ok: true, ...result });
    };
    try {
      const result = handler(parsed.data as z.output<(typeof clientPayloadSchemas)[K]>);
      if (result instanceof Promise) result.then(finish, fail);
      else finish(result);
    } catch (error) {
      fail(error);
    }
  };
  socket.on(event as LobbyEvent, listener);
}
