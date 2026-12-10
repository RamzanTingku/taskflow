import { deviceLabel } from "@taskflow/shared";
import { describe, expect, it } from "vitest";

describe("deviceLabel", () => {
  it("names browser and OS", () => {
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe("Chrome · macOS");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("Safari · iOS");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge · Windows");
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Firefox · Linux");
  });
  it("recognises the native app's HTTP clients", () => {
    expect(deviceLabel("okhttp/4.12.0")).toBe("TaskFlow app · Android");
    expect(deviceLabel("TaskFlow/1 CFNetwork/1568 Darwin/24.0.0")).toBe("TaskFlow app · iOS");
  });
  it("copes with no header", () => {
    expect(deviceLabel(undefined)).toBe("Unknown device");
  });
});
