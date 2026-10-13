import { useEffect, useRef, useCallback } from "react";
import { useAuthStore } from "@/stores/AuthStore";
import { getApiBaseUrl } from "@/lib/runtime-config";
import { useNotificationStore } from "@/stores/NotificationStore";
import type { Notification } from "@/lib/services/notification";

const RECONNECT_DELAY_MS = 3000;

export function useNotificationSSE(enabled: boolean = true) {
  const token = useAuthStore(state => state.token);
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const addRealtimeNotification = useNotificationStore(
    state => state.addRealtimeNotification
  );
  const streamRef = useRef<{ close: () => void } | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const isConnectingRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  const allowedRef = useRef(false);
  useEffect(() => {
    allowedRef.current = enabled && isAuthenticated && Boolean(token);
    return () => {
      allowedRef.current = false;
    };
  }, [enabled, isAuthenticated, token]);

  const cleanup = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    if (streamRef.current) {
      streamRef.current.close();
      streamRef.current = null;
    }
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    isConnectingRef.current = false;
  }, []);

  const connect = useCallback(async () => {
    if (
      !enabled ||
      !allowedRef.current ||
      !isAuthenticated ||
      !token ||
      isConnectingRef.current
    ) {
      return;
    }

    const apiUrl = getApiBaseUrl();

    isConnectingRef.current = true;

    const url = `${apiUrl}/user-notifications/stream`;
    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "text/event-stream",
        },
      });

      if (
        controller.signal.aborted ||
        !allowedRef.current ||
        controllerRef.current !== controller
      ) {
        await response.body?.cancel();
        return;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      if (!response.body) {
        throw new Error("Response body is null");
      }

      isConnectingRef.current = false;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      streamRef.current = {
        close: () => {
          // Aborting fetch errors its body. Cancelling that errored reader also
          // rejects, so teardown must settle this separate promise explicitly.
          void reader.cancel().catch(() => {});
        },
      };

      const processStream = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (
              controller.signal.aborted ||
              !allowedRef.current ||
              controllerRef.current !== controller
            )
              break;
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split("\n\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (!line.trim()) continue;

              const eventMatch = line.match(/^event:\s*(.+)$/m);
              const dataMatch = line.match(/^data:\s*(.+)$/m);

              if (eventMatch && dataMatch) {
                const eventType = eventMatch[1];
                const data = dataMatch[1];

                if (eventType === "new_notification") {
                  try {
                    const notification: Notification = JSON.parse(data);
                    if (
                      controller.signal.aborted ||
                      !allowedRef.current ||
                      controllerRef.current !== controller
                    )
                      break;
                    addRealtimeNotification(notification);
                  } catch {
                    // ignore parse errors
                  }
                }
              }
            }
          }
        } catch {
          // stream ended or errored
        } finally {
          reader.releaseLock();
        }

        // Auto-reconnect
        if (controllerRef.current === controller) streamRef.current = null;
        if (
          !controller.signal.aborted &&
          controllerRef.current === controller &&
          allowedRef.current &&
          isAuthenticated &&
          token
        ) {
          reconnectTimeoutRef.current = setTimeout(() => {
            connect();
          }, RECONNECT_DELAY_MS);
        }
      };

      await processStream();
    } catch {
      if (controllerRef.current === controller) isConnectingRef.current = false;

      // Auto-reconnect on connection failure
      if (
        !controller.signal.aborted &&
        controllerRef.current === controller &&
        allowedRef.current &&
        isAuthenticated &&
        token
      ) {
        reconnectTimeoutRef.current = setTimeout(() => {
          connect();
        }, RECONNECT_DELAY_MS);
      }
    }
  }, [enabled, isAuthenticated, token, addRealtimeNotification]);

  useEffect(() => {
    if (enabled && isAuthenticated && token) {
      connect();
    }

    return () => {
      cleanup();
    };
  }, [enabled, isAuthenticated, token, connect, cleanup]);
}
