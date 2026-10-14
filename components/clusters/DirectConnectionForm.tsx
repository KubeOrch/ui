"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDirectRead, useDirectMutation } from "@/lib/hooks/useDirectRequest";
import {
  createDirectCluster,
  rotateDirectCluster,
  listDirectEnvironments,
  type DirectCluster,
  type LegacyDirectRecord,
} from "@/lib/services/direct-clusters";

export function DirectConnectionForm({
  workspaceId,
  source,
  legacy,
  complete,
  denied,
  cancel,
}: {
  workspaceId: string;
  source?: DirectCluster;
  legacy?: LegacyDirectRecord;
  complete: () => void;
  denied: () => void;
  cancel: () => void;
}) {
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState("");
  const [namespace, setNamespace] = useState("");
  const [origin, setOrigin] = useState("");
  const [token, setToken] = useState("");
  const [caData, setCA] = useState("");
  const read = useCallback(
    (signal: AbortSignal) => listDirectEnvironments(workspaceId, signal),
    [workspaceId]
  );
  const environments = useDirectRead(
    source ? null : `${workspaceId}:connection-environments`,
    read
  );
  useEffect(() => {
    if (environments.denied) denied();
  }, [environments.denied, denied]);
  const mutation = useDirectMutation(complete, denied);
  const locked = mutation.busy || mutation.uncertain || environments.denied;
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked || !token.trim() || !caData.trim()) return;
    const credentials = { token: token.trim(), caData: caData.trim() };
    const key = crypto.randomUUID();
    setToken("");
    setCA("");
    if (source)
      void mutation.execute(signal =>
        rotateDirectCluster(workspaceId, source, credentials, key, signal)
      );
    else {
      const definition = {
        name: name.trim(),
        environmentId: environment,
        namespace: namespace.trim(),
        origin: origin.trim(),
        credentials,
      };
      void mutation.execute(signal =>
        createDirectCluster(workspaceId, definition, key, signal, legacy)
      );
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {source
            ? "Rotate connection credentials"
            : legacy
              ? "Replace legacy connection"
              : "Add direct connection"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={submit}
          className="space-y-4"
          aria-label={
            source
              ? "Rotate connection credentials"
              : "Direct connection definition"
          }
        >
          {source ? (
            <p>
              {source.name}: {source.namespace} at {source.origin}. The
              environment, namespace and endpoint remain fixed.
            </p>
          ) : (
            <>
              {legacy && (
                <p>
                  Legacy record {legacy.id} will be assigned to this workspace
                  using fresh credentials. Previous sharing, defaults and
                  configuration are discarded.
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="direct-name">Connection name</Label>
                <Input
                  id="direct-name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  maxLength={120}
                  required
                  disabled={locked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="direct-environment">Environment</Label>
                <select
                  id="direct-environment"
                  className="w-full rounded-md border p-2"
                  value={environment}
                  onChange={e => setEnvironment(e.target.value)}
                  required
                  disabled={
                    locked || environments.loading || !!environments.error
                  }
                >
                  <option value="">Select an environment</option>
                  {environments.data?.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                {environments.loading && (
                  <p role="status">Loading environments...</p>
                )}
                {environments.error && <p role="alert">{environments.error}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="direct-namespace">Namespace</Label>
                <Input
                  id="direct-namespace"
                  value={namespace}
                  onChange={e => setNamespace(e.target.value)}
                  maxLength={63}
                  pattern="[a-z0-9]([-a-z0-9]*[a-z0-9])?"
                  required
                  disabled={locked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="direct-origin">
                  Approved Kubernetes API endpoint
                </Label>
                <Input
                  id="direct-origin"
                  placeholder="https://192.0.2.10:6443"
                  value={origin}
                  onChange={e => setOrigin(e.target.value)}
                  maxLength={256}
                  required
                  disabled={locked}
                />
                <p className="text-sm text-muted-foreground">
                  Use an HTTPS IP endpoint approved by the instance
                  administrator. This environment, namespace and endpoint cannot
                  be changed later.
                </p>
              </div>
            </>
          )}
          <div className="space-y-2">
            <Label htmlFor="direct-token">Bearer token</Label>
            <Input
              id="direct-token"
              type="password"
              autoComplete="new-password"
              value={token}
              onChange={e => setToken(e.target.value)}
              maxLength={16384}
              required
              disabled={locked}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="direct-ca">CA certificate (PEM)</Label>
            <Textarea
              id="direct-ca"
              autoComplete="off"
              value={caData}
              onChange={e => setCA(e.target.value)}
              maxLength={65536}
              required
              disabled={locked}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Credentials are write only. Resource reads request Pods, Jobs,
            Services and Deployments in this namespace. No logs, terminals,
            secrets or deployment actions are available.
          </p>
          {mutation.error && <p role="alert">{mutation.error}</p>}
          <div className="flex gap-3">
            <Button
              type="submit"
              disabled={
                locked ||
                !token.trim() ||
                !caData.trim() ||
                (!source &&
                  (!name.trim() ||
                    !environment ||
                    !namespace.trim() ||
                    !origin.trim()))
              }
            >
              {mutation.busy
                ? "Saving..."
                : source
                  ? "Rotate credentials"
                  : legacy
                    ? "Replace connection"
                    : "Save connection"}
            </Button>
            {mutation.uncertain && (
              <Button type="button" variant="outline" onClick={mutation.retry}>
                Retry exact operation
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={mutation.busy}
              onClick={cancel}
            >
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
