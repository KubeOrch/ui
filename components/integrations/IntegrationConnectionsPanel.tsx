"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import {
  integrationConnectionsApi,
  type IntegrationConnection,
  type UpdateIntegrationConnection,
} from "@/lib/integration-connections";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { WorkspaceReadState } from "@/components/workspace/WorkspaceReadState";

export function IntegrationConnectionsPanel() {
  const context = useWorkspace();
  if (!context?.userId || !context.workspace)
    return <WorkspaceReadState context={context} />;
  return (
    <Connections
      key={`${context.userId}:${context.workspace.id}:${context.workspace.role}`}
      workspaceId={context.workspace.id}
      canManage={
        context.workspace.role === "owner" || context.workspace.role === "admin"
      }
    />
  );
}
function Connections({
  workspaceId,
  canManage,
}: {
  workspaceId: string;
  canManage: boolean;
}) {
  const read = useCallback(async () => {
    const items = await integrationConnectionsApi.list(workspaceId);
    if (items.some(item => item.workspaceId !== workspaceId))
      throw new Error("Unexpected workspace response.");
    return items.filter(item => !item.revokedAt);
  }, [workspaceId]);
  const list = useScopedRead(workspaceId, read);
  const [editing, setEditing] = useState<IntegrationConnection | null>(null);
  const [removing, setRemoving] = useState<IntegrationConnection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formEpoch, setFormEpoch] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A failed request keeps its key/revision for an identical retry.
  const pending = useRef<{
    action: string;
    connection: IntegrationConnection;
    key: string;
  } | null>(null);
  const act = async (action: string, connection: IntegrationConnection) => {
    const operation =
      pending.current?.action === action &&
      pending.current.connection.id === connection.id
        ? pending.current
        : { action, connection, key: crypto.randomUUID() };
    pending.current = operation;
    setBusy(true);
    setError("");
    try {
      if (action === "test")
        await integrationConnectionsApi.test(
          workspaceId,
          operation.connection,
          operation.key
        );
      else
        await integrationConnectionsApi.remove(
          workspaceId,
          operation.connection,
          operation.key
        );
      pending.current = null;
      if (mounted.current) {
        setRemoving(null);
        list.retry();
      }
    } catch {
      if (mounted.current)
        setError(
          "Connection operation failed. Retry, or refresh if the connection changed. Check workspace permissions and provider availability."
        );
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>OpenCost connections</CardTitle>
        <CardDescription>
          Connect an approved HTTPS endpoint or an outbound Agent to read
          observed costs. Connection health reflects the last provider check.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!canManage && (
          <p>Owner or admin role is required to manage connections.</p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            pending.current = null;
            setError("");
            setEditing(null);
            setRemoving(null);
            setFormEpoch(value => value + 1);
            list.retry();
          }}
        >
          Refresh connections
        </Button>
        {list.loading ? (
          <p role="status">Loading connections...</p>
        ) : list.error ? (
          <p role="alert">Unable to load connections. Refresh to retry.</p>
        ) : !list.data?.length ? (
          <p>No OpenCost connections yet.</p>
        ) : (
          list.data.map(connection => (
            <div
              key={connection.id}
              className="space-y-2 rounded-md border p-4"
            >
              <p className="font-medium">{connection.name}</p>
              <p>Status: {connection.status}</p>
              <p>Transport: {connection.transport || "direct"}</p>
              {connection.environmentId && (
                <p>Environment: {connection.environmentId}</p>
              )}
              {connection.agentRegistrationId && (
                <p>Agent registration: {connection.agentRegistrationId}</p>
              )}
              <p>
                Credentials:{" "}
                {connection.credentialConfigured
                  ? "configured"
                  : "not configured"}
              </p>
              <p>
                Last checked:{" "}
                {connection.lastCheckedAt
                  ? new Date(connection.lastCheckedAt).toLocaleString()
                  : "not checked"}
              </p>
              {canManage && connection.provider === "opencost" && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      pending.current = null;
                      setEditing(connection);
                    }}
                  >
                    Manage {connection.name}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void act("test", connection)}
                  >
                    Test {connection.name}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={() => {
                      pending.current = null;
                      setRemoving(connection);
                    }}
                  >
                    Remove {connection.name}
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
        {canManage && (
          <ConnectionForm
            key={
              editing
                ? `${editing.id}:${editing.revision}`
                : `create:${formEpoch}`
            }
            workspaceId={workspaceId}
            connection={editing}
            onSaved={() => {
              setEditing(null);
              list.retry();
            }}
            onCancel={() => setEditing(null)}
          />
        )}
        {removing && (
          <div
            role="alertdialog"
            aria-label="Remove connection"
            className="space-y-2 rounded-md border p-4"
          >
            <p>
              Remove {removing.name}? Stored credentials will be erased and cost
              requests will become unavailable.
            </p>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void act("remove", removing)}
            >
              Confirm removal
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                pending.current = null;
                setRemoving(null);
              }}
            >
              Cancel removal
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
function ConnectionForm({
  workspaceId,
  connection,
  onSaved,
  onCancel,
}: {
  workspaceId: string;
  connection: IntegrationConnection | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(connection?.name || "");
  const [transport, setTransport] = useState<"direct" | "agent">(
    connection?.transport || "direct"
  );
  const [registration, setRegistration] = useState("");
  const [environment, setEnvironment] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const changed = () => {
    key.current = crypto.randomUUID();
    setError("");
  };
  const credentials =
    transport === "agent"
      ? { currency }
      : { baseUrl, currency, ...(token ? { token } : {}) };
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      if (connection) {
        const update: UpdateIntegrationConnection = {
          name,
          ...(replace ? { credentials } : {}),
        };
        await integrationConnectionsApi.update(
          workspaceId,
          connection,
          update,
          key.current
        );
      } else
        await integrationConnectionsApi.create(
          workspaceId,
          {
            provider: "opencost",
            name,
            transport,
            credentials,
            ...(transport === "agent"
              ? {
                  agentRegistrationId: registration,
                  environmentId: environment,
                }
              : {}),
          },
          key.current
        );
      if (alive.current) {
        setToken("");
        setBaseUrl("");
        setName("");
        key.current = crypto.randomUUID();
        onSaved();
      }
    } catch {
      if (alive.current)
        setError(
          "Unable to save connection. Retry the same input, or refresh connections if another change occurred. Check permissions and configuration."
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const fields = !connection || replace;
  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        void submit();
      }}
      className="space-y-3 rounded-md border p-4"
    >
      <p className="font-medium">
        {connection ? "Manage connection" : "Create OpenCost connection"}
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Label htmlFor="connection-name">Connection name</Label>
      <Input
        id="connection-name"
        required
        maxLength={120}
        disabled={busy}
        value={name}
        onChange={event => {
          changed();
          setName(event.target.value);
        }}
      />
      {!connection && (
        <>
          <Label htmlFor="connection-transport">Transport</Label>
          <select
            id="connection-transport"
            className="w-full rounded-md border p-2"
            disabled={busy}
            value={transport}
            onChange={event => {
              changed();
              setTransport(event.target.value as "direct" | "agent");
              setToken("");
              setBaseUrl("");
            }}
          >
            <option value="direct">Approved HTTPS endpoint</option>
            <option value="agent">Private cluster via Agent</option>
          </select>
        </>
      )}
      {connection && (
        <label className="flex gap-2">
          <input
            type="checkbox"
            disabled={busy}
            checked={replace}
            onChange={event => {
              changed();
              setReplace(event.target.checked);
              setToken("");
              setBaseUrl("");
            }}
          />
          Replace credentials
        </label>
      )}
      {fields && (
        <>
          {transport === "direct" ? (
            <>
              <Label htmlFor="connection-url">OpenCost HTTPS endpoint</Label>
              <Input
                id="connection-url"
                type="url"
                required
                disabled={busy}
                value={baseUrl}
                placeholder="https://opencost.example.com"
                onChange={event => {
                  changed();
                  setBaseUrl(event.target.value);
                }}
              />
              <Label htmlFor="connection-token">
                Provider bearer token (optional)
              </Label>
              <Input
                id="connection-token"
                type="password"
                autoComplete="new-password"
                disabled={busy}
                value={token}
                onChange={event => {
                  changed();
                  setToken(event.target.value);
                }}
              />
              <p className="text-sm text-muted-foreground">
                The endpoint host must be allowed by your administrator.
                Replacing credentials requires the full endpoint and currency; a
                blank token removes existing provider authentication.
              </p>
            </>
          ) : (
            !connection && (
              <>
                <Label htmlFor="connection-environment">Environment ID</Label>
                <Input
                  id="connection-environment"
                  required
                  disabled={busy}
                  value={environment}
                  onChange={event => {
                    changed();
                    setEnvironment(event.target.value);
                  }}
                />
                <Label htmlFor="connection-agent">Agent registration ID</Label>
                <Input
                  id="connection-agent"
                  required
                  disabled={busy}
                  value={registration}
                  onChange={event => {
                    changed();
                    setRegistration(event.target.value);
                  }}
                />
                <p className="text-sm text-muted-foreground">
                  Use an existing registration in this workspace and environment
                  with costs.read permission. The Agent supplies its local
                  OpenCost endpoint.
                </p>
              </>
            )
          )}
          <Label htmlFor="connection-currency">Currency</Label>
          <Input
            id="connection-currency"
            required
            pattern="[A-Z]{3}"
            maxLength={3}
            disabled={busy}
            value={currency}
            onChange={event => {
              changed();
              setCurrency(event.target.value.toUpperCase());
            }}
          />
          <p className="text-sm text-muted-foreground">
            Stored credentials are never displayed. Saving runs a provider
            check; unavailable providers remain unavailable.
          </p>
        </>
      )}
      <div className="flex gap-2">
        <Button disabled={busy} type="submit">
          {busy
            ? "Saving..."
            : connection
              ? "Save connection"
              : "Create connection"}
        </Button>
        {connection && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel changes
          </Button>
        )}
      </div>
    </form>
  );
}
