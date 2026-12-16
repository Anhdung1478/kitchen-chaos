import { matchClientPayloadSchemas, roomClientPayloadSchemas } from "@kc/shared";

/** The one place that maps client event names to the shared payload schemas. */
export const clientPayloadSchemas = {
  ...roomClientPayloadSchemas,
  ...matchClientPayloadSchemas,
} as const;

/** The `room:*` requests: each ends with an ack callback. */
export type LobbyEvent = keyof typeof roomClientPayloadSchemas;
