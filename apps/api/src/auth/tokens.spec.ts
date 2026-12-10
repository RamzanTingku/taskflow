import { describe, expect, it } from "vitest";
import { familyOf, hashToken, newRefreshToken } from "./tokens";

describe("refresh tokens", () => {
  it("keeps the family when rotating", () => {
    const first = newRefreshToken();
    const second = newRefreshToken(first.family);
    expect(familyOf(second.token)).toBe(first.family);
    expect(second.token).not.toBe(first.token);
  });

  it("stores only a hash", () => {
    const t = newRefreshToken();
    expect(t.hash).toBe(hashToken(t.token));
    expect(t.hash).not.toContain(t.token);
  });

  it("rejects malformed tokens", () => {
    expect(familyOf("garbage")).toBeNull();
  });
});
