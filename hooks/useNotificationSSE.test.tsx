import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useNotificationSSE } from "./useNotificationSSE";
const notification = vi.hoisted(() => ({ add: vi.fn() }));

vi.mock("@/stores/AuthStore", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ token: "session", isAuthenticated: true }),
}));
vi.mock("@/stores/NotificationStore", () => ({
  useNotificationStore: (selector: (state: unknown) => unknown) =>
    selector({ addRealtimeNotification: notification.add }),
}));
vi.mock("@/lib/runtime-config", () => ({
  getApiBaseUrl: () => "https://core.example.test/v1/api",
}));
afterEach(() => {
  notification.add.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("notification availability", () => {
  it.each(["disable", "unmount"])(
    "discards already fulfilled old-stream data after %s before the read continuation",
    async transition => {
      let provider!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          provider = controller;
        },
      });
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ ok: true, body: stream })
      );
      let view!: ReturnType<
        typeof renderHook<{ enabled: boolean }, { enabled: boolean }>
      >;
      const hook = renderHook(
        ({ enabled }) => {
          useNotificationSSE(enabled);
          return { enabled };
        },
        { initialProps: { enabled: true } }
      );
      view = hook;
      await act(async () => {
        await Promise.resolve();
      });
      expect(stream.locked).toBe(true);
      act(() => {
        // Fulfill the pending read, then tear down before its microtask resumes.
        provider.enqueue(
          new TextEncoder().encode(
            'event: new_notification\ndata: {"id":"old-session","title":"Private old identity"}\n\n'
          )
        );
        if (transition === "disable") view.rerender({ enabled: false });
        else view.unmount();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(notification.add).not.toHaveBeenCalled();
      expect(stream.locked).toBe(false);
    }
  );
  it("settles read and cancel AbortErrors from a real stream on route unmount without reconnecting", async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    window.addEventListener("unhandledrejection", unhandled);
    let stream!: ReadableStream<Uint8Array>;
    const fetch = vi.fn((_url: string, request: RequestInit) => {
      stream = new ReadableStream<Uint8Array>({
        start(controller) {
          request.signal?.addEventListener(
            "abort",
            () => {
              controller.error(
                new DOMException("The operation was aborted.", "AbortError")
              );
            },
            { once: true }
          );
        },
      });
      return Promise.resolve({ ok: true, body: stream });
    });
    vi.stubGlobal("fetch", fetch);
    let view!: ReturnType<typeof renderHook>;
    await act(async () => {
      view = renderHook(() => useNotificationSSE(true));
    });
    expect(stream.locked).toBe(true);
    const signal = fetch.mock.calls[0][1].signal as AbortSignal;
    await act(async () => {
      view.unmount();
      await Promise.resolve();
    });
    expect(signal.aborted).toBe(true);
    expect(stream.locked).toBe(false);
    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(unhandled).not.toHaveBeenCalled();
    window.removeEventListener("unhandledrejection", unhandled);
  });
  it("never polls a disabled hosted stream", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderHook(() => useNotificationSSE(false));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("aborts in-flight Community requests without reconnecting after disabling", async () => {
    vi.useFakeTimers();
    let resolve!: (value: unknown) => void;
    const fetch = vi.fn(
      () =>
        new Promise(value => {
          resolve = value;
        })
    );
    vi.stubGlobal("fetch", fetch);
    const view = renderHook(({ enabled }) => useNotificationSSE(enabled), {
      initialProps: { enabled: true },
    });
    expect(fetch).toHaveBeenCalledOnce();
    const signal = fetch.mock.calls[0][1].signal as AbortSignal;
    view.rerender({ enabled: false });
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolve({ ok: false, body: null });
      await Promise.resolve();
      vi.advanceTimersByTime(10000);
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
