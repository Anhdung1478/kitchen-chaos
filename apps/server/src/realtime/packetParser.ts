import * as msgpackParser from "socket.io-msgpack-parser";

/**
 * How deep a packet may nest. The deepest one the game client sends has three levels: the packet,
 * its `data` list and the event's payload.
 */
export const MAX_PACKET_DEPTH = 8;

function refuse(problem: string): never {
  throw new Error(`refused packet: ${problem}`);
}

/**
 * Reads one msgpack value. Every value takes at least one byte of the message and nothing is
 * reserved from a length alone, so time and memory follow the size of the message. It knows only
 * what a client's packets are made of: nil, booleans, numbers, text, lists, maps with text keys and
 * the encoder's form of `undefined`. Not known, and so refused: binary and extension types, and the
 * 32-bit lengths, which only a message above `LIMITS.socketMaxPayloadBytes` could need.
 */
class PacketReader {
  private offset = 0;

  constructor(private readonly bytes: Buffer) {}

  get done(): boolean {
    return this.offset === this.bytes.length;
  }

  value(depth: number): unknown {
    const type = this.bytes[this.take(1)] as number;
    if (type < 0x80) return type;
    if (type < 0x90) return this.map(type & 0x0f, depth);
    if (type < 0xa0) return this.list(type & 0x0f, depth);
    if (type < 0xc0) return this.text(type & 0x1f);
    if (type > 0xdf) return type - 0x100;
    switch (type) {
      case 0xc0:
        return null;
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xcb:
        return this.bytes.readDoubleBE(this.take(8));
      case 0xcc:
        return this.bytes.readUInt8(this.take(1));
      case 0xcd:
        return this.bytes.readUInt16BE(this.take(2));
      case 0xce:
        return this.bytes.readUInt32BE(this.take(4));
      case 0xcf:
        return this.bytes.readUInt32BE(this.take(4)) * 2 ** 32 + this.low();
      case 0xd0:
        return this.bytes.readInt8(this.take(1));
      case 0xd1:
        return this.bytes.readInt16BE(this.take(2));
      case 0xd2:
        return this.bytes.readInt32BE(this.take(4));
      case 0xd3:
        return this.bytes.readInt32BE(this.take(4)) * 2 ** 32 + this.low();
      case 0xd4:
        // Extension type 0 with one zero byte: `undefined`.
        if (this.bytes.readUInt16BE(this.take(2)) !== 0) refuse("unknown type");
        return undefined;
      case 0xd9:
        return this.text(this.bytes.readUInt8(this.take(1)));
      case 0xda:
        return this.text(this.bytes.readUInt16BE(this.take(2)));
      case 0xdc:
        return this.list(this.bytes.readUInt16BE(this.take(2)), depth);
      case 0xde:
        return this.map(this.bytes.readUInt16BE(this.take(2)), depth);
      default:
        return refuse("unknown type");
    }
  }

  /** The low half of a 64-bit integer. */
  private low(): number {
    return this.bytes.readUInt32BE(this.take(4));
  }

  /** Moves past `count` bytes and returns where they start. */
  private take(count: number): number {
    const start = this.offset;
    if (count > this.bytes.length - start) refuse("ends too early");
    this.offset = start + count;
    return start;
  }

  private text(length: number): string {
    const start = this.take(length);
    return this.bytes.toString("utf8", start, start + length);
  }

  private list(count: number, depth: number): unknown[] {
    this.open(count, depth);
    const list: unknown[] = [];
    for (let i = 0; i < count; i++) list.push(this.value(depth + 1));
    return list;
  }

  private map(count: number, depth: number): Record<string, unknown> {
    this.open(count * 2, depth);
    const map: Record<string, unknown> = {};
    for (let i = 0; i < count; i++) {
      const key = this.value(depth + 1);
      // `__proto__` would set the object's prototype instead of a field.
      if (typeof key !== "string" || key === "__proto__") refuse("bad key");
      map[key] = this.value(depth + 1);
    }
    return map;
  }

  /** Checks a list or map before its first value is read: how deep it is, and that it can be there. */
  private open(values: number, depth: number): void {
    if (depth >= MAX_PACKET_DEPTH) refuse("nested too deep");
    if (values > this.bytes.length - this.offset) refuse("ends too early");
  }
}

/** The one value the message holds. Throws for anything else, trailing bytes and text included. */
export function readPacket(message: unknown): unknown {
  if (!Buffer.isBuffer(message)) refuse("not binary");
  const reader = new PacketReader(message);
  const value = reader.value(0);
  if (!reader.done) refuse("trailing bytes");
  return value;
}

/** Decodes with `readPacket`. Socket.IO closes the connection of a message this throws on. */
class Decoder extends msgpackParser.Decoder {
  override add(message: unknown): void {
    const packet = readPacket(message);
    this.checkPacket(packet);
    this.emit("decoded", packet);
  }
}

/**
 * The Socket.IO `parser` of the server: the msgpack parser the web client uses, with a decoder that
 * is safe for any bytes, because a message is decoded before its sender has logged in.
 */
export const packetParser = { ...msgpackParser, Decoder };
