import { createServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

export interface ReceivedMail {
  from: string;
  to: string[];
  /** The whole message as sent: headers, an empty line and the MIME body. */
  data: string;
}

export interface FakeSmtpServer {
  port: number;
  mails: ReceivedMail[];
  /** Every command line received, credentials included. */
  commands: string[];
  close(): Promise<void>;
}

/**
 * A minimal SMTP server on 127.0.0.1 for the mail tests: plain TCP, no STARTTLS, stores what it
 * gets. `silent` accepts connections and never says a word; `rejectLogin` answers 535.
 */
export async function startFakeSmtpServer(
  options: { silent?: boolean; rejectLogin?: boolean } = {},
): Promise<FakeSmtpServer> {
  const mails: ReceivedMail[] = [];
  const commands: string[] = [];
  const sockets = new Set<Socket>();

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);
    if (options.silent === true) return;
    const reply = (line: string) => socket.write(`${line}\r\n`);
    let mail: ReceivedMail = { from: "", to: [], data: "" };
    let inData = false;
    let buffer = "";

    const onLine = (line: string): void => {
      if (inData) {
        if (line === ".") {
          inData = false;
          mails.push(mail);
          mail = { from: "", to: [], data: "" };
          reply("250 queued");
        } else {
          mail.data += `${line.startsWith("..") ? line.slice(1) : line}\r\n`;
        }
        return;
      }
      commands.push(line);
      const verb = line.split(" ")[0]?.toUpperCase();
      if (verb === "EHLO") socket.write("250-fake\r\n250 AUTH PLAIN\r\n");
      else if (verb === "AUTH") {
        // The answer quotes the user, as some servers do: it must not reach a log.
        reply(options.rejectLogin === true ? "535 no such user game@example.com" : "235 ok");
      } else if (verb === "MAIL") {
        mail.from = line;
        reply("250 ok");
      } else if (verb === "RCPT") {
        mail.to.push(line);
        reply("250 ok");
      } else if (verb === "DATA") {
        inData = true;
        reply("354 go on");
      } else if (verb === "QUIT") {
        reply("221 bye");
        socket.end();
      } else reply("500 unknown");
    };

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (let end = buffer.indexOf("\r\n"); end !== -1; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        onLine(line);
      }
    });
    reply("220 fake ready");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    mails,
    commands,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
