import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { buildTerminalWebSocketUrl, useTerminal } from "./useTerminal";

vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: { getState: () => ({ token: "session-secret" }) },
}));
vi.mock("@/lib/runtime-config", () => ({
  getApiBaseUrl: () => "https://core.example.test/v1/api",
}));
afterEach(() => vi.unstubAllGlobals());

describe("terminal session ticket URL", () => {
  it("contains the opaque ticket and never a bearer token", () => {
    const url = buildTerminalWebSocketUrl(
      "https://api.example.test/v1/api",
      "abc/123",
      "/bin/sh",
      "app",
      "opaque-ticket"
    );
    expect(url).toContain("wss://api.example.test");
    expect(url).toContain("ticket=opaque-ticket");
    expect(url).not.toContain("token=");
    expect(url).not.toContain("Bearer");
  });
});

describe("terminal connection availability", () => {
  it("reports hosted denial and never opens a WebSocket or auto-retries", async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ code: "hosted_surface_unavailable" }),
    });
    const socket = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("WebSocket", socket);
    const view = renderHook(() => useTerminal("hosted-pod"));
    await waitFor(() =>
      expect(view.result.current.error).toContain("unavailable in hosted mode")
    );
    expect(socket).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("aborts a pending ticket request when the terminal becomes unavailable", async () => {
    let finish!: (response: unknown) => void;
    const fetch = vi.fn<
      (url: string, request: RequestInit) => Promise<unknown>
    >(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const socket = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("WebSocket", socket);
    const view = renderHook(
      ({ enabled }) =>
        useTerminal("pending-pod", undefined, "/bin/sh", enabled),
      { initialProps: { enabled: true } }
    );
    expect(fetch).toHaveBeenCalledOnce();
    const signal = fetch.mock.calls[0][1].signal as AbortSignal;
    view.rerender({ enabled: false });
    expect(signal.aborted).toBe(true);
    await act(async () => {
      finish({ ok: true, json: async () => ({ ticket: "opaque-ticket" }) });
    });
    expect(socket).not.toHaveBeenCalled();
    expect(view.result.current.isConnected).toBe(false);
  });
});
