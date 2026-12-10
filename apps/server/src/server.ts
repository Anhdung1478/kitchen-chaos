import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Server as SocketServer } from "socket.io";
import * as msgpackParser from "socket.io-msgpack-parser";
import { createApp } from "./app";
import { parseEnv } from "./config/env";

/** A started server: HTTP (Express) and Socket.IO on one port. */
export interface RunningServer {
  httpServer: HttpServer;
  io: SocketServer;
  /** The port actually bound (useful when 0 was requested). */
  port: number;
  close(): Promise<void>;
}

/**
 * Starts Express and Socket.IO on one HTTP server.
 * Socket.IO uses the msgpack parser and the WebSocket transport only (network-protocol.md §2).
 */
export async function startServer(port: number, host?: string): Promise<RunningServer> {
  const httpServer = createServer(createApp());
  const io = new SocketServer(httpServer, {
    parser: msgpackParser,
    transports: ["websocket"],
    serveClient: false,
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  return {
    httpServer,
    io,
    port: (httpServer.address() as AddressInfo).port,
    close: async () => {
      // io.close() also closes the HTTP server.
      await io.close();
    },
  };
}

/** Loads the repository's .env file if it exists. Real environment variables win. */
function loadDotEnv(): void {
  const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

if (import.meta.main) {
  loadDotEnv();
  const env = parseEnv(process.env);
  const server = await startServer(env.PORT);
  console.log(
    `Kitchen Chaos server listening on http://localhost:${server.port} (${env.NODE_ENV})`,
  );
}
