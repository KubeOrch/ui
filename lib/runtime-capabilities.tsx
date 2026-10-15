"use client";

import { createContext, useContext } from "react";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/AuthStore";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import { Button } from "@/components/ui/button";

export interface RuntimeCapabilities {
  deploymentMode: "community" | "hosted";
  unavailableLegacySurfaces: string[];
  workspaceBuildsAvailable?: boolean;
  workspaceDirectClustersAvailable?: boolean;
}

const RuntimeCapabilitiesContext = createContext<{
  data?: RuntimeCapabilities;
  error?: string;
}>({});

async function readRuntimeCapabilities(): Promise<RuntimeCapabilities> {
  const { data } = await api.get<RuntimeCapabilities>("/runtime-capabilities");
  if (
    !data ||
    !["community", "hosted"].includes(data.deploymentMode) ||
    !Array.isArray(data.unavailableLegacySurfaces) ||
    !data.unavailableLegacySurfaces.every(value => typeof value === "string") ||
    (data.workspaceBuildsAvailable !== undefined &&
      typeof data.workspaceBuildsAvailable !== "boolean") ||
    (data.workspaceDirectClustersAvailable !== undefined &&
      typeof data.workspaceDirectClustersAvailable !== "boolean")
  ) {
    throw new Error("Runtime availability could not be verified.");
  }
  return data;
}

export function RuntimeCapabilitiesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const accountId = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id || null : null
  );
  // A routine JWT refresh preserves the authenticated account and page state.
  // A real logout/account change remounts this scope, discarding old responses.
  return (
    <AccountCapabilities key={accountId || "signed-out"} accountId={accountId}>
      {children}
    </AccountCapabilities>
  );
}

function AccountCapabilities({
  accountId,
  children,
}: {
  accountId: string | null;
  children: React.ReactNode;
}) {
  const result = useScopedRead(accountId, readRuntimeCapabilities);
  return (
    <RuntimeCapabilitiesContext.Provider
      value={{ data: result.data, error: result.error }}
    >
      {result.error && (
        <div role="alert" className="border-b px-6 py-3 text-sm">
          Runtime availability could not be verified. Execution actions are
          disabled.
          <Button
            variant="outline"
            size="sm"
            className="ml-3"
            onClick={result.retry}
          >
            Retry
          </Button>
        </div>
      )}
      {result.data?.deploymentMode === "hosted" && (
        <div
          role="status"
          className="border-b px-6 py-3 text-sm text-muted-foreground"
        >
          Hosted mode: source builds, direct cluster access, and terminals are
          unavailable. Use workspace applications and Observe integrations.
        </div>
      )}
      {children}
    </RuntimeCapabilitiesContext.Provider>
  );
}

export function useLegacySurfaceAvailability(surface: string) {
  const { data, error } = useContext(RuntimeCapabilitiesContext);
  const available = Boolean(
    data &&
    !data.unavailableLegacySurfaces.includes(surface) &&
    (surface !== "builds" ||
      (data.deploymentMode === "community" &&
        data.workspaceBuildsAvailable === true))
  );
  const message = available
    ? undefined
    : data
      ? data.deploymentMode === "community"
        ? surface === "builds"
          ? "Source builds are disabled for this Community instance. Ask its administrator to configure a local build driver."
          : "This feature is unavailable in this Community instance."
        : "This feature is unavailable in hosted mode. Use workspace applications and Observe integrations."
      : error
        ? "Runtime availability could not be verified. Retry from the message above."
        : "Checking runtime availability...";
  return { available, message };
}

export function useDirectClusterAvailability() {
  const { data, error } = useContext(RuntimeCapabilitiesContext);
  return {
    available:
      data?.deploymentMode === "community" &&
      data.workspaceDirectClustersAvailable === true,
    message: !data
      ? error
        ? "Direct connection availability could not be verified."
        : "Checking direct connection availability..."
      : data.deploymentMode === "hosted"
        ? "Direct connections are unavailable in hosted mode. Use an outbound Observe Agent."
        : "Direct connections are disabled. Ask the instance administrator to configure approved Kubernetes endpoints.",
  };
}
