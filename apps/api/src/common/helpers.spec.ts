import { extractMentions, positionBetween, ticketRef } from "@taskflow/shared";
import { describe, expect, it } from "vitest";

describe("fractional ordering", () => {
  it("places between neighbours", () => expect(positionBetween(1024, 2048)).toBe(1536));
  it("places at the top", () => expect(positionBetween(null, 1024)).toBe(512));
  it("places at the bottom", () => expect(positionBetween(2048, null)).toBe(3072));
  it("handles empty columns", () => expect(positionBetween(null, null)).toBe(1024));
});

describe("mentions", () => {
  it("finds names and initials", () => expect(extractMentions("ping @nadia and @TI, not email@x.com")).toEqual(["nadia", "ti"]));
  it("handles accents", () => expect(extractMentions("@tomás look")).toEqual(["tomás"]));
});

describe("ticketRef", () => {
  it("pads numbers", () => expect(ticketRef("ATL", 7)).toBe("ATL-007"));
});
