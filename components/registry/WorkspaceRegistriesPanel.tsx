"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import {
  WorkspaceReadState,
  ReadState,
} from "@/components/workspace/WorkspaceReadState";
import { PageContainer } from "@/components/layout/PageContainer";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import {
  workspaceRegistryService,
  type WorkspaceRegistry,
  type WorkspaceRegistryInput,
} from "@/lib/services/workspace-registries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, RefreshCw, Server } from "lucide-react";

export function WorkspaceRegistriesPanel() {
  const context = useWorkspace();
  if (
    !context?.userId ||
    !context.workspace ||
    context.loading ||
    context.error
  )
    return <WorkspaceReadState context={context} />;
  const workspace = context.workspace;
  if (
    (workspace.role !== "owner" && workspace.role !== "admin") ||
    workspace.accessScope
  )
    return (
      <PageContainer title="Container Registries">
        <p>
          Current unrestricted workspace owner or admin is required to manage
          registry credentials.
        </p>
      </PageContainer>
    );
  return (
    <RegistryManager
      key={`${context.userId}:${workspace.id}:${workspace.role}`}
      workspace={workspace.id}
    />
  );
}

function RegistryManager({ workspace }: { workspace: string }) {
  const [legacy, setLegacy] = useState(false);
  const read = useCallback(
    () => workspaceRegistryService.list(workspace, legacy),
    [workspace, legacy]
  );
  const state = useScopedRead(`${workspace}:${legacy}`, read);
  const [form, setForm] = useState<{
    registry?: WorkspaceRegistry;
    migrate: boolean;
    key: string;
  }>();
  const [revoke, setRevoke] = useState<WorkspaceRegistry>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(true);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
    };
  }, []);
  async function mutate(operation: (signal: AbortSignal) => Promise<unknown>) {
    if (busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("");
    try {
      await operation(controller.signal);
      if (mounted.current) {
        setForm(undefined);
        setRevoke(undefined);
        setMessage("Registry operation completed.");
      }
    } catch (error) {
      if (!mounted.current) return;
      const status = (error as { response?: { status?: number } }).response
        ?.status;
      if (status === 409) {
        setForm(undefined);
        setRevoke(undefined);
        setMessage(
          "Registry changed or credentials are in use. Refresh and enter replacement credentials again."
        );
      } else if (status === 403) {
        setForm(undefined);
        setRevoke(undefined);
        setMessage(
          "Registry access changed. Ask an unrestricted workspace owner or admin."
        );
      } else
        setMessage(
          "Registry operation failed. Check the current configuration and refresh before retrying."
        );
    } finally {
      if (mounted.current) {
        setBusy(false);
        state.retry();
      }
      pending.current = null;
    }
  }
  function close() {
    pending.current?.abort();
    setForm(undefined);
  }
  return (
    <PageContainer
      title="Container Registries"
      description="Workspace registry credentials are write-only. Choose a stored registry revision when starting a build."
      actions={
        <>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => state.retry()}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          {!legacy && (
            <Button
              disabled={busy}
              onClick={() =>
                setForm({ migrate: false, key: crypto.randomUUID() })
              }
            >
              <Plus className="mr-2 h-4 w-4" />
              Add registry
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            close();
            setRevoke(undefined);
            setLegacy(value => !value);
            setMessage("");
          }}
        >
          {legacy
            ? "View workspace registries"
            : "Migrate a personal Community registry"}
        </Button>
        {legacy && (
          <p className="text-sm text-muted-foreground">
            Only registries you originally created appear here. Migration
            requires complete replacement credentials and permanently assigns
            the record to this workspace.
          </p>
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {state.loading && <ReadState message="Loading registries..." />}
        {state.error && (
          <ReadState error message={state.error} retry={state.retry} />
        )}
        {state.data?.length === 0 && (
          <ReadState
            message={
              legacy
                ? "No personal registries available to migrate."
                : "No registry credentials saved for this workspace."
            }
          />
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {state.data?.map(registry => (
            <Card key={registry.id}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Server className="h-5 w-5" />
                  {registry.name}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm break-all">
                  {registry.registryType} ·{" "}
                  {registry.registryUrl || "Origin requires replacement"}
                </p>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{registry.status}</Badge>
                  <span className="text-sm">Revision {registry.revision}</span>
                </div>
                {registry.requiresCredentialReplacement && (
                  <p className="text-sm text-muted-foreground">
                    Replace legacy credentials before use.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      setForm({
                        registry,
                        migrate: legacy,
                        key: crypto.randomUUID(),
                      })
                    }
                  >
                    {legacy
                      ? "Migrate with replacement credentials"
                      : "Replace credentials"}
                  </Button>
                  {!legacy && (
                    <>
                      <Button
                        variant="outline"
                        disabled={
                          busy || registry.requiresCredentialReplacement
                        }
                        onClick={() =>
                          void mutate(signal =>
                            workspaceRegistryService.test(
                              workspace,
                              registry,
                              signal
                            )
                          )
                        }
                      >
                        Test credentials
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onClick={() => setRevoke(registry)}
                      >
                        Revoke
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      {form && (
        <RegistryForm
          key={form.key}
          registry={form.registry}
          migrate={form.migrate}
          busy={busy}
          close={close}
          save={input =>
            mutate(signal =>
              form.migrate && form.registry
                ? workspaceRegistryService.migrate(
                    workspace,
                    form.registry,
                    input,
                    signal
                  )
                : form.registry
                  ? workspaceRegistryService.update(
                      workspace,
                      form.registry,
                      input,
                      signal
                    )
                  : workspaceRegistryService.create(
                      workspace,
                      input,
                      form.key,
                      signal
                    )
            )
          }
        />
      )}
      <Dialog
        open={!!revoke}
        onOpenChange={open => {
          if (!open) setRevoke(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke registry</DialogTitle>
            <DialogDescription>
              Revocation removes the saved credential from use. Active builds
              must finish or stop before credentials can be revoked.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevoke(undefined)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                revoke &&
                void mutate(signal =>
                  workspaceRegistryService.revoke(workspace, revoke, signal)
                )
              }
            >
              Confirm revocation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function RegistryForm({
  registry,
  migrate,
  busy,
  close,
  save,
}: {
  registry?: WorkspaceRegistry;
  migrate: boolean;
  busy: boolean;
  close: () => void;
  save: (input: WorkspaceRegistryInput) => Promise<void>;
}) {
  const [name, setName] = useState(registry?.name || "");
  const [provider, setProvider] = useState<
    WorkspaceRegistryInput["registryType"]
  >(
    registry?.registryType === "custom" || registry?.registryType === "ghcr"
      ? registry.registryType
      : "dockerhub"
  );
  const [origin, setOrigin] = useState(registry?.registryUrl || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {migrate
              ? "Migrate registry"
              : registry
                ? "Replace registry credentials"
                : "Add registry"}
          </DialogTitle>
          <DialogDescription>
            Enter complete credentials. Saved usernames and tokens are never
            returned. Docker Hub, GHCR, and custom Basic authentication are
            supported.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={event => {
            event.preventDefault();
            void save({
              name,
              registryType: provider,
              ...(provider === "custom" ? { registryUrl: origin } : {}),
              credentials: { username, password },
            });
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="registry-name">Registry name</Label>
            <Input
              id="registry-name"
              value={name}
              onChange={event => setName(event.target.value)}
              required
              maxLength={120}
              disabled={busy}
            />
          </div>
          <div>
            <Label htmlFor="registry-provider">Provider</Label>
            <select
              id="registry-provider"
              value={provider}
              onChange={event =>
                setProvider(
                  event.target.value as WorkspaceRegistryInput["registryType"]
                )
              }
              disabled={busy}
              className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
            >
              <option value="dockerhub">Docker Hub</option>
              <option value="ghcr">GitHub Container Registry</option>
              <option value="custom">Custom registry</option>
            </select>
          </div>
          {provider === "custom" && (
            <div>
              <Label htmlFor="registry-origin">Registry origin</Label>
              <Input
                id="registry-origin"
                value={origin}
                onChange={event => setOrigin(event.target.value)}
                required
                placeholder="https://registry.example.com"
                disabled={busy}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Use an operator-approved origin with no path, query, or embedded
                credentials.
              </p>
            </div>
          )}
          <div>
            <Label htmlFor="registry-username">Registry username</Label>
            <Input
              id="registry-username"
              value={username}
              onChange={event => setUsername(event.target.value)}
              required
              autoComplete="off"
              maxLength={256}
              disabled={busy}
            />
          </div>
          <div>
            <Label htmlFor="registry-password">
              Registry password or token
            </Label>
            <Input
              id="registry-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              required
              autoComplete="new-password"
              type="password"
              maxLength={8192}
              disabled={busy}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy
                ? "Saving..."
                : migrate
                  ? "Migrate registry"
                  : "Save registry"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
