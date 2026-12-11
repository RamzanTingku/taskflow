import { describe, expect, it } from "vitest";
import { googleClientIds } from "./google";

describe("googleClientIds", () => {
  it("accepts the web client ID on its own", () => {
    expect(googleClientIds({ GOOGLE_WEB_CLIENT_ID: " web.apps " })).toEqual(["web.apps"]);
  });
  it("merges the list with the web ID, without duplicates", () => {
    expect(googleClientIds({ GOOGLE_CLIENT_IDS: "web.apps, ios.apps,", GOOGLE_WEB_CLIENT_ID: "web.apps" })).toEqual(["web.apps", "ios.apps"]);
  });
  it("is empty when nothing is set", () => {
    expect(googleClientIds({})).toEqual([]);
  });
});
