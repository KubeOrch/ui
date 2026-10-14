"use client";

import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import {
  ReadState,
  WorkspaceReadState,
} from "@/components/workspace/WorkspaceReadState";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  workspaceExtensionService,
  type LegacyExtension,
  type WorkspaceExtension,
} from "@/lib/services/workspace-extensions";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { useAuthStore } from "@/stores/AuthStore";
import { RefreshCw } from "lucide-react";

export function WorkspaceExtensionsPanel() {
  const context = useWorkspace();
  const sessionUserId = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const identityRevision = useWorkflowIdentityStore(state => state.revision);
  if (!sessionUserId || context?.userId !== sessionUserId)
    return <WorkspaceReadState context={null} />;
  if (
    !context?.userId ||
    !context.workspace ||
    context.loading ||
    context.error
  )
    return <WorkspaceReadState context={context} />;
  const workspace = context.workspace;
  if (workspace.accessScope)
    return (
      <PageContainer title="Workspace Extensions">
        <p>Extension preferences require unrestricted workspace membership.</p>
      </PageContainer>
    );
  return (
    <ExtensionManager
      key={`${context.userId}:${identityRevision}:${workspace.id}:${workspace.role}`}
      workspace={workspace.id}
      userId={context.userId}
      canWrite={workspace.role === "owner" || workspace.role === "admin"}
    />
  );
}

type Operation =
  | {
      type: "toggle";
      extension: WorkspaceExtension;
      enabled: boolean;
      key: string;
    }
  | { type: "migrate"; legacy: LegacyExtension; key: string };
type Catalog = {
  legacy: boolean;
  extensions?: WorkspaceExtension[];
  personal?: LegacyExtension[];
  error?: string;
};

function ExtensionManager({
  workspace,
  userId,
  canWrite,
}: {
  workspace: string;
  userId: string;
  canWrite: boolean;
}) {
  const [legacy, setLegacy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [catalog, setCatalog] = useState<Catalog>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState<Operation>();
  const [migration, setMigration] = useState<LegacyExtension>();
  const mounted = useRef(true);
  const busyRef = useRef(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    (async () => {
      try {
        const extensions = await workspaceExtensionService.list(
          workspace,
          controller.signal
        );
        const personal = legacy
          ? await workspaceExtensionService.listLegacy(
              workspace,
              userId,
              controller.signal
            )
          : undefined;
        if (current) setCatalog({ legacy, extensions, personal });
      } catch {
        if (current)
          setCatalog({
            legacy,
            error:
              "Unable to load workspace extensions. Check your current membership and retry.",
          });
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [workspace, userId, legacy, attempt]);

  // Mode gating hides prior rows in the render before request cleanup runs.
  const visible = catalog?.legacy === legacy ? catalog : undefined;
  const refresh = () => {
    if (busyRef.current) return;
    setOperation(undefined);
    setMigration(undefined);
    setCatalog(undefined);
    setAttempt(value => value + 1);
  };

  async function mutate(next: Operation) {
    if (busyRef.current || !canWrite) return;
    busyRef.current = true;
    const controller = new AbortController();
    pending.current = controller;
    setOperation(next);
    setBusy(true);
    setMessage("");
    try {
      const result =
        next.type === "toggle"
          ? await workspaceExtensionService.setEnabled(
              workspace,
              next.extension,
              next.enabled,
              next.key,
              controller.signal
            )
          : await workspaceExtensionService.migrate(
              workspace,
              next.legacy,
              next.key,
              controller.signal
            );
      if (!mounted.current) return;
      setOperation(undefined);
      setMigration(undefined);
      setMessage(
        next.type === "migrate"
          ? `${result.displayName} personal preference migrated to this workspace.`
          : `${result.displayName} preference change recorded for this workspace.`
      );
      setCatalog(undefined);
      setAttempt(value => value + 1);
    } catch (error) {
      if (!mounted.current) return;
      const response = (
        error as { response?: { status?: number; data?: { code?: string } } }
      ).response;
      const status = response?.status;
      if (status === 409 && response?.data?.code === "extension_history_full") {
        setOperation(undefined);
        setMigration(undefined);
        setMessage(
          "New preference changes are unavailable because this extension's operation history is full. Existing operations remain replayable."
        );
      } else if (status === 409) {
        setOperation(undefined);
        setMigration(undefined);
        setCatalog(undefined);
        setAttempt(value => value + 1);
        setMessage(
          "Extension preference changed or migration target is already assigned. Current preferences have been refreshed; choose the action again."
        );
      } else if (status && status >= 400 && status < 500) {
        setOperation(undefined);
        setMigration(undefined);
        setCatalog({
          legacy,
          error:
            "Extension access or request was rejected. Refresh current membership and preferences before retrying.",
        });
        setMessage("");
      } else {
        setMigration(undefined);
        setMessage(
          "The operation outcome could not be confirmed. Retry the same operation, or refresh to read current preferences."
        );
      }
    } finally {
      pending.current = null;
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const extensions = visible?.extensions || [];
  const matches = (extension: WorkspaceExtension) =>
    `${extension.displayName} ${extension.description} ${extension.category} ${extension.crdKinds.join(" ")}`
      .toLowerCase()
      .includes(search.toLowerCase());

  return (
    <PageContainer
      title="Workspace Extensions"
      description="Enable catalog templates for this workspace's workflow canvas. Enabling does not install CRDs or controllers in a cluster."
      actions={
        <Button variant="outline" disabled={busy} onClick={refresh}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Deploying a custom resource requires its CRDs and controller to be
          installed separately, with authorized cluster access.
        </p>
        {!canWrite && (
          <p className="text-sm text-muted-foreground">
            Only an unrestricted workspace owner or admin can change Extension
            preferences.
          </p>
        )}
        {canWrite && (
          <Button
            variant="outline"
            disabled={busy || !!operation}
            onClick={() => {
              setLegacy(value => !value);
              setMigration(undefined);
              setMessage("");
              setSearch("");
            }}
          >
            {legacy
              ? "View workspace extensions"
              : "Migrate a personal Community preference"}
          </Button>
        )}
        {legacy && (
          <p className="text-sm text-muted-foreground">
            Only preferences you originally created appear here. Migration
            permanently assigns the preference to this workspace and preserves
            its enabled or disabled state. An existing workspace preference
            cannot be replaced by migration.
          </p>
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {operation && !busy && (
          <Button variant="outline" onClick={() => void mutate(operation)}>
            Retry same operation
          </Button>
        )}
        {!visible && <ReadState message="Loading workspace extensions..." />}
        {visible?.error && (
          <ReadState error message={visible.error} retry={refresh} />
        )}
        {visible?.extensions && !legacy && (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {extensions.filter(item => item.enabled).length} of{" "}
                {extensions.length} extensions enabled
              </p>
              <Input
                aria-label="Search extensions"
                placeholder="Search extensions..."
                value={search}
                onChange={event => setSearch(event.target.value)}
                className="sm:w-64"
              />
            </div>
            {extensions.filter(matches).length === 0 && (
              <ReadState
                message={
                  search
                    ? "No extensions match this search."
                    : "No extensions are available in the catalog."
                }
              />
            )}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {extensions.filter(matches).map(extension => (
                <Card key={extension.id}>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-2">
                        <CardTitle className="text-base">
                          {extension.displayName}
                        </CardTitle>
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="outline">{extension.category}</Badge>
                          <Badge variant="secondary">
                            v{extension.version}
                          </Badge>
                        </div>
                      </div>
                      <Switch
                        aria-label={`Enable ${extension.displayName}`}
                        checked={extension.enabled}
                        disabled={!canWrite || busy || !!operation}
                        onCheckedChange={enabled =>
                          void mutate({
                            type: "toggle",
                            extension,
                            enabled,
                            key: crypto.randomUUID(),
                          })
                        }
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <CardDescription>{extension.description}</CardDescription>
                    <p className="text-xs text-muted-foreground">
                      Revision {extension.revision} ·{" "}
                      {extension.enabled
                        ? "Enabled for this workspace"
                        : "Disabled for this workspace"}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {extension.crdKinds.map(kind => (
                        <Badge
                          key={kind}
                          variant="secondary"
                          className="text-xs font-mono"
                        >
                          {kind}
                        </Badge>
                      ))}
                    </div>
                    {extension.enabled && extension.nodeTypes.length > 0 && (
                      <div className="border-t pt-3">
                        <p className="mb-2 text-xs text-muted-foreground">
                          Available templates:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {extension.nodeTypes.map(node => (
                            <Badge key={node.name} variant="outline">
                              {node.displayName}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
        {legacy && visible?.personal?.length === 0 && (
          <ReadState message="No personal Extension preferences available to migrate." />
        )}
        {legacy && (
          <div className="grid gap-4 md:grid-cols-2">
            {visible?.personal?.map(personal => {
              const extension = extensions.find(
                item => item.id === personal.pluginId
              );
              return (
                <Card key={personal.id}>
                  <CardHeader>
                    <CardTitle>
                      {extension?.displayName || personal.pluginId}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm">
                      Personal preference: {personal.status} · Revision{" "}
                      {personal.revision}
                    </p>
                    <Button
                      disabled={!extension || busy || !!operation}
                      variant="outline"
                      onClick={() => setMigration(personal)}
                    >
                      Migrate preference
                    </Button>
                    {!extension && (
                      <p className="text-sm text-muted-foreground">
                        This extension is no longer available in the catalog.
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
      <Dialog
        open={!!migration}
        onOpenChange={open => {
          if (!open && !busy) setMigration(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Migrate Extension preference</DialogTitle>
            <DialogDescription>
              This moves your personal preference into the selected workspace
              permanently. Its current enabled or disabled state is preserved.
              No cluster resources are installed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setMigration(undefined)}
            >
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                migration &&
                void mutate({
                  type: "migrate",
                  legacy: migration,
                  key: crypto.randomUUID(),
                })
              }
            >
              Confirm migration
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
