import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { Server as SocketIOServer } from "socket.io";
import * as msgpackParser from "socket.io-msgpack-parser";
import { createApp } from "./app";
import { LIMITS } from "./config/limits";
import type { ServerDeps } from "./deps";
import { createServices, type Services } from "./services";

export interface RunningServer {
  app: Express;
  httpServer: HttpServer;
  io: SocketIOServer;
  services: Services;
  /** The port actually bound (useful when 0 was requested). */
  port: number;
  close(): Promise<void>;
}

/**
 * Starts Express and Socket.IO on one HTTP server. Socket.IO uses the msgpack parser and the
 * WebSocket transport only (network-protocol.md §2). `close()` leaves the Prisma client to its owner.
 */
export async function startServer(
  deps: ServerDeps,
  opts: { port?: number } = {},
): Promise<RunningServer> {
  const services = createServices(deps);
  const app = createApp(deps, services);
  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    parser: msgpackParser,
    transports: ["websocket"],
    maxHttpBufferSize: LIMITS.socketMaxPayloadBytes,
    serveClient: false,
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(opts.port ?? deps.config.port, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  return {
    app,
    httpServer,
    io,
    services,
    port: (httpServer.address() as AddressInfo).port,
    close: async () => {
      // io.close() disconnects every socket and closes the HTTP server.
      const closed = io.close();
      httpServer.closeAllConnections();
      await closed;
    },
  };
}
