import { describe, expect, it } from "vitest";
import { addressKey } from "./addressKey";

describe("addressKey", () => {
  it("keys an IPv4 address by itself", () => {
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("127.0.0.1")).toBe("127.0.0.1");
  });

  it("keys an IPv4-mapped IPv6 address by its IPv4 form, dotted or hex", () => {
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("::FFFF:127.0.0.1")).toBe("127.0.0.1");
    expect(addressKey("::ffff:cb00:7107")).toBe("203.0.113.7");
    expect(addressKey("0:0:0:0:0:ffff:7f00:1")).toBe("127.0.0.1");
  });

  it("keys a full IPv6 address by its /64 prefix", () => {
    expect(addressKey("2001:0db8:0001:0002:0003:0004:0005:0006")).toBe("2001:db8:1:2::/64");
  });

  it("keys a compressed IPv6 address by the same /64 prefix as its full form", () => {
    expect(addressKey("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(addressKey("2001:DB8:1:2:ffff::9")).toBe("2001:db8:1:2::/64");
    expect(addressKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressKey("::1")).toBe("0:0:0:0::/64");
    expect(addressKey("::")).toBe("0:0:0:0::/64");
    expect(addressKey("2001:db8:1:2:3:4:1.2.3.4")).toBe("2001:db8:1:2::/64");
  });

  it("keeps addresses in different /64 networks apart", () => {
    expect(addressKey("2001:db8:1:2::1")).not.toBe(addressKey("2001:db8:1:3::1"));
  });

  it("ignores a zone id", () => {
    expect(addressKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(addressKey("fe80::1%25")).toBe("fe80:0:0:0::/64");
    expect(addressKey("::ffff:10.0.0.1%3")).toBe("10.0.0.1");
  });

  it("keys anything that is not an IP address apart from every real address", () => {
    for (const garbage of [
      "",
      "unknown",
      "1.2.3",
      "01.2.3.4",
      "1.2.3.4 ",
      "2001:db8:::1",
      "::ffff:1.2.3.256",
      "%eth0",
    ]) {
      const key = addressKey(garbage);
      expect(key.startsWith("invalid:")).toBe(true);
    }
    expect(addressKey("Not An Address")).toBe(addressKey("not an address"));
    expect(addressKey("x".repeat(500)).length).toBeLessThanOrEqual(8 + 64);
  });
});
