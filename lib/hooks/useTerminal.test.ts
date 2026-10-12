import { describe, expect, it } from "vitest";
import { buildTerminalWebSocketUrl } from "./useTerminal";

describe("terminal session ticket URL", () => {
  it("contains the opaque ticket and never a bearer token", () => {
    const url = buildTerminalWebSocketUrl("https://api.example.test/v1/api", "abc/123", "/bin/sh", "app", "opaque-ticket");
    expect(url).toContain("wss://api.example.test");
    expect(url).toContain("ticket=opaque-ticket");
    expect(url).not.toContain("token=");
    expect(url).not.toContain("Bearer");
  });
});
