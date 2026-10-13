"use client";
import { useEffect, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  tokenApi,
  TOKEN_SCOPES,
  allowedTokenScopesForRole,
  type ApiToken,
  type WorkspaceOption,
  type TokenSecret,
} from "@/lib/api-tokens";
import { useAuthStore } from "@/stores/AuthStore";

export function ApiTokensPanel() {
  const userId = useAuthStore(state => state.user?.id);
  return userId ? <TokenSettings key={userId} userId={userId} /> : null;
}
function TokenSettings({ userId }: { userId: string }) {
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [items, setItems] = useState<ApiToken[]>([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["applications:read"]);
  const [expiresAt, setExpiresAt] = useState("");
  const [environmentIds, setEnvironmentIds] = useState("");
  const [namespaces, setNamespaces] = useState("");
  const [secret, setSecret] = useState<TokenSecret | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  useEffect(() => {
    let alive = true;
    const lifetimeGeneration = generation;
    (async () => {
      try {
        const all: WorkspaceOption[] = [];
        let cursor: string | undefined;
        do {
          const page = await tokenApi.workspaces(cursor);
          all.push(...page.items);
          cursor = page.pageInfo.nextCursor ?? undefined;
        } while (cursor);
        if (alive) {
          setWorkspaces(all);
          setWorkspaceId(all[0]?.id ?? "");
        }
      } catch {
        if (alive)
          setError("Unable to load workspaces. Try reloading settings.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      lifetimeGeneration.current++;
    };
  }, []);
  async function load(id: string) {
    const all: ApiToken[] = [];
    let cursor: string | undefined;
    do {
      const page = await tokenApi.list(id, cursor);
      all.push(...page.items);
      cursor = page.pageInfo.nextCursor ?? undefined;
    } while (cursor);
    return all;
  }
  useEffect(() => {
    const current = ++generation.current;
    setSecret(null);
    setItems([]);
    if (!workspaceId) return;
    setLoading(true);
    setError("");
    load(workspaceId)
      .then(data => {
        if (current === generation.current) setItems(data);
      })
      .catch(() => {
        if (current === generation.current)
          setError("Unable to load API tokens.");
      })
      .finally(() => {
        if (current === generation.current) setLoading(false);
      });
  }, [workspaceId]);
  const role = workspaces.find(w => w.id === workspaceId)?.role;
  const privileged = role === "owner" || role === "admin";
  const allowedScopes = allowedTokenScopesForRole(role ?? "viewer");
  async function mutate(operation: () => Promise<TokenSecret | void>) {
    const current = generation.current;
    setBusy(true);
    setError("");
    setSecret(null);
    try {
      const result = await operation();
      if (current !== generation.current) return;
      if (result) setSecret(result);
      try {
        const data = await load(workspaceId);
        if (current === generation.current) setItems(data);
      } catch {
        if (current === generation.current)
          setError(
            "The operation succeeded, but the list could not refresh. Save any displayed secret before refreshing."
          );
      }
    } catch {
      if (current === generation.current)
        setError(
          "Token operation failed. If a create or rotation response was lost, revoke the affected token and create a new one; its secret cannot be recovered."
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  async function refreshAccess() {
    const current = ++generation.current;
    setLoading(true);
    setSecret(null);
    setItems([]);
    setWorkspaces([]);
    setScopes(["applications:read"]);
    setError("");
    try {
      const all: WorkspaceOption[] = [];
      let cursor: string | undefined;
      do {
        const page = await tokenApi.workspaces(cursor);
        all.push(...page.items);
        cursor = page.pageInfo.nextCursor ?? undefined;
      } while (cursor);
      if (current !== generation.current) return;
      setWorkspaces(all);
      const next = all.some(item => item.id === workspaceId)
        ? workspaceId
        : (all[0]?.id ?? "");
      setWorkspaceId(next);
      if (next) {
        const items = await load(next);
        if (current === generation.current) setItems(items);
      }
    } catch {
      if (current === generation.current) {
        setWorkspaceId("");
        setError("Unable to refresh current workspace access.");
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>API tokens</CardTitle>
        <CardDescription>
          Workspace credentials for automation. Secrets are shown once. An
          active workspace membership and matching scopes are required for every
          request.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="block space-y-1">
          Workspace
          <select
            aria-label="Token workspace"
            className="w-full rounded-md border bg-background p-2"
            disabled={busy || loading}
            value={workspaceId}
            onChange={e => {
              setWorkspaceId(e.target.value);
              setScopes(["applications:read"]);
            }}
          >
            <option value="" disabled>
              Select workspace
            </option>
            {workspaces.map(w => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          disabled={loading || busy}
          onClick={() => void refreshAccess()}
        >
          Refresh token access
        </Button>
        {loading && <p role="status">Loading tokens...</p>}
        {!loading && workspaces.length === 0 && !error && (
          <p>Create a workspace to manage API tokens.</p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {secret && (
          <div className="space-y-2 rounded-md border p-4">
            <p>Save this secret now. It cannot be displayed again.</p>
            <Input
              aria-label="New API token secret"
              readOnly
              value={secret.secret}
              autoComplete="off"
            />
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret.secret);
                } catch {
                  setError(
                    "Clipboard unavailable. Copy the secret from the field."
                  );
                }
              }}
            >
              Copy secret
            </Button>{" "}
            <Button variant="outline" onClick={() => setSecret(null)}>
              Dismiss secret
            </Button>
          </div>
        )}
        {workspaceId && (
          <form
            className="space-y-3"
            onSubmit={e => {
              e.preventDefault();
              void mutate(() =>
                tokenApi.create(workspaceId, {
                  name,
                  scopes: scopes.filter(s =>
                    allowedScopes.includes(s as (typeof TOKEN_SCOPES)[number])
                  ),
                  expiresAt: new Date(expiresAt).toISOString(),
                  ...(namespaces.trim()
                    ? {
                        namespaces: namespaces
                          .split(",")
                          .map(name => name.trim()),
                      }
                    : {}),
                  environmentIds: environmentIds
                    .split(",")
                    .map(s => s.trim())
                    .filter(Boolean),
                })
              );
            }}
          >
            <label className="block" htmlFor="api-token-name">
              Token name
              <Input
                required
                id="api-token-name"
                maxLength={100}
                value={name}
                disabled={busy}
                onChange={e => setName(e.target.value)}
              />
            </label>
            <label className="block" htmlFor="api-token-expiry">
              Expires at
              <Input
                required
                id="api-token-expiry"
                type="datetime-local"
                value={expiresAt}
                disabled={busy}
                onChange={e => setExpiresAt(e.target.value)}
              />
            </label>
            <label className="block" htmlFor="api-token-environments">
              Environment IDs (optional, comma separated)
              <Input
                id="api-token-environments"
                value={environmentIds}
                disabled={busy}
                onChange={e => setEnvironmentIds(e.target.value)}
              />
            </label>
            <p className="text-sm text-muted-foreground">
              Tokens always intersect the current membership grants.
              Unattributed operations and namespace-wide cost aggregates are
              unavailable when restricted.
            </p>
            <label className="block" htmlFor="api-token-namespaces">
              Namespaces (optional, comma separated)
              <Input
                id="api-token-namespaces"
                value={namespaces}
                disabled={busy}
                onChange={event => setNamespaces(event.target.value)}
              />
            </label>
            <fieldset disabled={busy}>
              <legend>Scopes</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {allowedScopes.map(scope => (
                  <label key={scope} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={scopes.includes(scope)}
                      onChange={e =>
                        setScopes(previous =>
                          e.target.checked
                            ? [...previous, scope]
                            : previous.filter(s => s !== scope)
                        )
                      }
                    />
                    {scope}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button
              type="submit"
              disabled={busy || loading || scopes.length === 0}
            >
              Create token
            </Button>
          </form>
        )}
        {items.length === 0 && workspaceId && !loading && (
          <p>No API tokens yet.</p>
        )}
        <div className="space-y-3">
          {items.map(token => {
            const inactive =
              !!token.revokedAt ||
              new Date(token.expiresAt).getTime() <= Date.now();
            return (
              <div key={token.id} className="space-y-2 rounded-md border p-3">
                <p className="font-medium">
                  {token.name} -{" "}
                  {token.revokedAt
                    ? "Revoked"
                    : inactive
                      ? "Expired"
                      : "Active"}
                </p>
                <p className="text-sm">{token.scopes.join(", ")}</p>
                <p className="text-sm">
                  Token environments:{" "}
                  {token.environmentIds?.length
                    ? token.environmentIds.join(", ")
                    : "Current membership"}
                  ; token namespaces:{" "}
                  {token.namespaces?.length
                    ? token.namespaces.join(", ")
                    : "Current membership"}
                  .
                </p>
                <p className="text-sm text-muted-foreground">
                  Expires {new Date(token.expiresAt).toLocaleString()} ? Last
                  used{" "}
                  {token.lastUsedAt
                    ? new Date(token.lastUsedAt).toLocaleString()
                    : "Never"}{" "}
                  | Rotations {token.rotationCount}
                </p>
                <Button
                  variant="outline"
                  disabled={busy || inactive || token.userId !== userId}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Rotate this token? The old secret will stop working immediately."
                      )
                    )
                      void mutate(() => tokenApi.rotate(workspaceId, token.id));
                  }}
                >
                  Rotate
                </Button>{" "}
                <Button
                  variant="destructive"
                  disabled={
                    busy ||
                    !!token.revokedAt ||
                    (!privileged && token.userId !== userId)
                  }
                  onClick={() => {
                    if (
                      window.confirm(
                        "Revoke this token? Automation using it will stop working."
                      )
                    )
                      void mutate(() => tokenApi.revoke(workspaceId, token.id));
                  }}
                >
                  Revoke
                </Button>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
