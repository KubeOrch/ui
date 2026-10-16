"use client";
import { useCallback, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CredentialRetirement } from "./CredentialRetirement";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import {
  WorkspaceReadState,
  ReadState,
} from "@/components/workspace/WorkspaceReadState";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import {
  credentialGrant,
  type CredentialAction,
} from "@/lib/credential-authority";
import type {
  LegacyCredential,
  CredentialPage,
  CredentialAttempt,
} from "@/lib/credential-response";
import {
  useCredentialRead,
  useCredentialMutation,
} from "@/lib/hooks/useCredentialRequest";
import {
  workspaceRegistryService,
  type WorkspaceRegistry,
  type WorkspaceRegistryInput,
} from "@/lib/services/workspace-registries";
import {
  notificationService,
  type NotificationChannel,
  type CreateChannelRequest,
} from "@/lib/services/notifications";
import {
  RegistryCredentialForm,
  ChannelCredentialForm,
} from "./CredentialForms";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Plus, RefreshCw, Server, Send } from "lucide-react";

export type CredentialKind = "registry" | "channel";
type CurrentCredential = WorkspaceRegistry | NotificationChannel;
type Editor = {
  current?: CurrentCredential;
  legacy?: LegacyCredential;
  key: string;
};
type Operation =
  | { type: "test" | "revoke"; current: CurrentCredential }
  | { type: "archive"; legacy: LegacyCredential };
const titleFor = (kind: CredentialKind) =>
  kind === "registry" ? "Container Registries" : "Notification Channels";
export function WorkspaceCredentialPanel({ kind }: { kind: CredentialKind }) {
  const context = useWorkspace();
  const params = useSearchParams();
  const pathname = usePathname();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  if (
    !account ||
    !context?.userId ||
    context.userId !== account ||
    context.loading ||
    context.error ||
    !context.workspace
  )
    return (
      <WorkspaceReadState
        context={context?.userId === account ? context : null}
      />
    );
  if (!params.get("workspaceId")) return <CredentialRetirement kind={kind} />;
  if (params.get("workspaceId") !== context.workspace.id)
    return <ReadState message="Switching workspace..." />;
  if (context.workspace.accessScope != null)
    return (
      <PageContainer title={titleFor(kind)}>
        <p>
          Unrestricted workspace membership is required to manage credentials or
          review original-owner legacy records.
        </p>
      </PageContainer>
    );
  const canManage = ["owner", "admin"].includes(context.workspace.role);
  return (
    <CredentialManager
      key={`${account}:${epoch}:${credentialGrant(context.workspace)}:${pathname}:${params.toString()}`}
      kind={kind}
      workspace={context.workspace.id}
      canManage={canManage}
      refreshMembership={context.retry}
    />
  );
}
function CredentialManager({
  kind,
  workspace,
  canManage,
  refreshMembership,
}: {
  kind: CredentialKind;
  workspace: string;
  canManage: boolean;
  refreshMembership: () => void;
}) {
  const [legacy, setLegacy] = useState(!canManage);
  const [cursor, setCursor] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [operation, setOperation] = useState<Operation>();
  const [message, setMessage] = useState("");
  const [denied, setDenied] = useState(false);
  const [readEpoch, setReadEpoch] = useState(0);
  const mutation = useCredentialMutation(
    workspace,
    () => {
      setEditor(undefined);
      setOperation(undefined);
      setReadEpoch(value => value + 1);
    },
    accessDenied => {
      setEditor(undefined);
      setOperation(undefined);
      setDenied(accessDenied);
      setReadEpoch(value => value + 1);
    }
  );
  const blocked = mutation.busy || mutation.uncertain;
  const read = useCallback(
    (
      signal: AbortSignal
    ): Promise<CredentialPage<CurrentCredential | LegacyCredential>> => {
      if (kind === "registry")
        return legacy
          ? workspaceRegistryService.legacy(workspace, cursor, signal)
          : workspaceRegistryService.list(workspace, cursor, signal);
      return legacy
        ? notificationService.legacyChannels(workspace, cursor, signal)
        : notificationService.listChannels(workspace, cursor, signal);
    },
    [kind, workspace, legacy, cursor]
  );
  const list = useCredentialRead(
    workspace,
    blocked || denied
      ? null
      : `${workspace}:${kind}:${legacy}:${cursor}:${readEpoch}`,
    read
  );
  const accessDenied = denied || list.denied;
  const activeRows = list.data?.items || [];
  function closeEditor() {
    if (!blocked) setEditor(undefined);
  }
  function refresh() {
    if (blocked) return;
    setEditor(undefined);
    setOperation(undefined);
    setMessage("");
    refreshMembership();
  }
  async function save(input: WorkspaceRegistryInput | CreateChannelRequest) {
    if (!editor || blocked) return;
    const captured = JSON.parse(JSON.stringify(input)) as typeof input;
    const selected = editor;
    setMessage("");
    await mutation.run(
      selected.current?.revision ?? selected.legacy?.revision ?? 0,
      async action => {
        if (kind === "registry") {
          const body = captured as WorkspaceRegistryInput;
          if (selected.legacy)
            await workspaceRegistryService.replaceLegacy(
              workspace,
              selected.legacy,
              body,
              action
            );
          else if (selected.current)
            await workspaceRegistryService.update(
              workspace,
              selected.current as WorkspaceRegistry,
              body,
              action
            );
          else await workspaceRegistryService.create(workspace, body, action);
        } else {
          const body = captured as CreateChannelRequest;
          if (selected.legacy)
            await notificationService.replaceLegacy(
              workspace,
              selected.legacy,
              body,
              action
            );
          else if (selected.current)
            await notificationService.updateChannel(
              workspace,
              selected.current as NotificationChannel,
              body,
              action
            );
          else await notificationService.createChannel(workspace, body, action);
        }
        setMessage("Credential operation completed.");
      }
    );
  }
  async function confirm() {
    if (!operation || blocked) return;
    const selected = operation;
    setMessage("");
    await mutation.run(
      selected.type === "archive"
        ? selected.legacy.revision
        : selected.current.revision,
      async (action: CredentialAction) => {
        if (selected.type === "archive") {
          if (kind === "registry")
            await workspaceRegistryService.archiveLegacy(
              workspace,
              selected.legacy,
              action
            );
          else
            await notificationService.archiveLegacy(
              workspace,
              selected.legacy,
              action
            );
          setMessage("Legacy record archived.");
        } else if (selected.type === "revoke") {
          if (kind === "registry")
            await workspaceRegistryService.revoke(
              workspace,
              selected.current as WorkspaceRegistry,
              action
            );
          else
            await notificationService.deleteChannel(
              workspace,
              selected.current as NotificationChannel,
              action
            );
          setMessage("Credential revoked.");
        } else {
          const result =
            kind === "registry"
              ? await workspaceRegistryService.test(
                  workspace,
                  selected.current as WorkspaceRegistry,
                  action
                )
              : await notificationService.testChannel(
                  workspace,
                  selected.current as NotificationChannel,
                  action
                );
          showAttempt(result.attempt);
        }
      }
    );
  }
  function showAttempt(attempt: CredentialAttempt) {
    setMessage(
      attempt.status === "succeeded"
        ? "Credential test succeeded."
        : attempt.status === "failed"
          ? "Credential test failed. Review the approved configuration before a new test."
          : "The provider outcome is unknown. This saved attempt will never be sent again by retrying it."
    );
  }
  return (
    <PageContainer
      title={titleFor(kind)}
      description={
        kind === "registry"
          ? "Workspace registry credentials are write-only. Builds use an explicitly selected credential revision."
          : "Workspace notification destinations are write-only. Observe alerts use explicitly selected destination revisions."
      }
      actions={
        <>
          <Button variant="outline" disabled={blocked} onClick={refresh}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh access
          </Button>
          {canManage && !legacy && !accessDenied && (
            <Button
              disabled={blocked || list.loading}
              onClick={() => setEditor({ key: crypto.randomUUID() })}
            >
              <Plus className="mr-2 h-4 w-4" />
              {kind === "registry" ? "Add registry" : "Add Channel"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {!canManage && (
          <p>
            Current unrestricted workspace owner or admin is required to manage
            workspace credentials. You can review and archive your own legacy
            records.
          </p>
        )}
        {canManage && (
          <Button
            variant="outline"
            disabled={blocked}
            onClick={() => {
              setEditor(undefined);
              setOperation(undefined);
              setCursor("");
              setLegacy(value => !value);
              setMessage("");
            }}
          >
            {legacy
              ? "View workspace credentials"
              : "Original-owner legacy records"}
          </Button>
        )}
        {legacy && (
          <p className="text-sm text-muted-foreground">
            Legacy records disclose only their ID, revision, dates and status.
            Fresh replacement requires complete new credentials; old saved
            values are never copied.
          </p>
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {mutation.error && (
          <div role="alert" className="space-y-2">
            <p>{mutation.error}</p>
            {mutation.uncertain && (
              <Button
                variant="outline"
                disabled={mutation.busy}
                onClick={mutation.retry}
              >
                Retry exact action
              </Button>
            )}
          </div>
        )}
        {accessDenied ? (
          <ReadState
            error
            message="Credential access changed. Refresh current workspace membership."
            retry={refresh}
          />
        ) : (
          <>
            {list.loading && (
              <ReadState message="Loading credential metadata..." />
            )}
            {list.error && (
              <ReadState error message={list.error} retry={refresh} />
            )}
            {list.data && !activeRows.length && (
              <ReadState
                message={
                  legacy
                    ? "No original-owner legacy records available."
                    : kind === "registry"
                      ? "No registry credentials saved for this workspace."
                      : "No notification channels configured"
                }
              />
            )}
            <div className="grid gap-4 md:grid-cols-2">
              {activeRows.map(row =>
                legacy ? (
                  <Card key={row.id}>
                    <CardContent className="space-y-3 pt-6">
                      <p className="break-all font-mono text-sm">{row.id}</p>
                      <p className="text-sm">
                        Revision {row.revision} ·{" "}
                        {(row as LegacyCredential).status}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Created {row.createdAt}; updated {row.updatedAt}
                      </p>
                      {(row as LegacyCredential).status !== "archived" && (
                        <div className="flex flex-wrap gap-2">
                          {canManage && (
                            <Button
                              variant="outline"
                              disabled={blocked}
                              onClick={() =>
                                setEditor({
                                  legacy: row as LegacyCredential,
                                  key: crypto.randomUUID(),
                                })
                              }
                            >
                              Fresh replacement
                            </Button>
                          )}
                          <Button
                            variant="destructive"
                            disabled={blocked}
                            onClick={() =>
                              setOperation({
                                type: "archive",
                                legacy: row as LegacyCredential,
                              })
                            }
                          >
                            Archive legacy record
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ) : (
                  <CurrentCard
                    key={row.id}
                    kind={kind}
                    row={row as CurrentCredential}
                    disabled={blocked}
                    replace={() =>
                      setEditor({
                        current: row as CurrentCredential,
                        key: crypto.randomUUID(),
                      })
                    }
                    test={() =>
                      setOperation({
                        type: "test",
                        current: row as CurrentCredential,
                      })
                    }
                    revoke={() =>
                      setOperation({
                        type: "revoke",
                        current: row as CurrentCredential,
                      })
                    }
                  />
                )
              )}
            </div>
            {list.data && (
              <div className="flex gap-2">
                {cursor && (
                  <Button
                    variant="outline"
                    disabled={blocked}
                    onClick={() => setCursor("")}
                  >
                    First page
                  </Button>
                )}
                {list.data.pageInfo.hasMore && (
                  <Button
                    variant="outline"
                    disabled={blocked}
                    onClick={() => setCursor(list.data!.pageInfo.nextCursor!)}
                  >
                    Next page
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {editor &&
        !mutation.uncertain &&
        !accessDenied &&
        (kind === "registry" ? (
          <RegistryCredentialForm
            key={editor.key}
            current={editor.current as WorkspaceRegistry | undefined}
            fresh={!!editor.legacy}
            busy={mutation.busy}
            close={closeEditor}
            save={save}
          />
        ) : (
          <ChannelCredentialForm
            key={editor.key}
            current={editor.current as NotificationChannel | undefined}
            fresh={!!editor.legacy}
            busy={mutation.busy}
            close={closeEditor}
            save={save}
          />
        ))}
      <Dialog
        open={!!operation && !mutation.uncertain && !accessDenied}
        onOpenChange={open => {
          if (!open && !blocked) setOperation(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {operation?.type === "archive"
                ? "Archive legacy credential"
                : operation?.type === "test"
                  ? "Test credentials"
                  : "Revoke credential"}
            </DialogTitle>
            <DialogDescription>
              {operation?.type === "archive"
                ? "Archive this original-owner record and erase its saved credential material. This is permanent."
                : operation?.type === "test"
                  ? "This sends one real request to the approved provider using the current credential revision. Retrying this saved attempt never sends a second request."
                  : "Revocation permanently erases saved credential material and blocks future use. Active or uncertain use claims must be resolved first."}
            </DialogDescription>
          </DialogHeader>
          {operation?.type === "archive" && (
            <p className="break-all font-mono text-sm">{operation.legacy.id}</p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={blocked}
              onClick={() => setOperation(undefined)}
            >
              Cancel
            </Button>
            <Button
              disabled={blocked}
              variant={operation?.type === "test" ? "default" : "destructive"}
              onClick={() => void confirm()}
            >
              {mutation.busy
                ? "Working..."
                : operation?.type === "archive"
                  ? "Confirm legacy archive"
                  : operation?.type === "test"
                    ? "Send one test"
                    : "Confirm revocation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
function CurrentCard({
  kind,
  row,
  disabled,
  replace,
  test,
  revoke,
}: {
  kind: CredentialKind;
  row: CurrentCredential;
  disabled: boolean;
  replace: () => void;
  test: () => void;
  revoke: () => void;
}) {
  const revoked = !!row.revokedAt;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {kind === "registry" ? (
            <Server className="h-5 w-5" />
          ) : (
            <Send className="h-5 w-5" />
          )}
          {row.name}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm break-all">
          {kind === "registry"
            ? `${(row as WorkspaceRegistry).registryType} · ${(row as WorkspaceRegistry).registryUrl}`
            : (row as NotificationChannel).type}
        </p>
        <div className="flex items-center gap-2">
          <Badge variant="outline">
            {revoked
              ? "Revoked"
              : kind === "registry"
                ? (row as WorkspaceRegistry).status
                : (row as NotificationChannel).enabled
                  ? "Enabled"
                  : "Disabled"}
          </Badge>
          <span className="text-sm">Revision {row.revision}</span>
        </div>
        {revoked ? (
          <p className="text-sm text-muted-foreground">
            Credential material erased. This record is terminal.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={disabled} onClick={replace}>
              Replace credentials
            </Button>
            <Button
              variant="outline"
              disabled={
                disabled ||
                !row.credentialsConfigured ||
                (kind === "channel" && !(row as NotificationChannel).enabled)
              }
              onClick={test}
            >
              Test credentials
            </Button>
            <Button variant="destructive" disabled={disabled} onClick={revoke}>
              Revoke
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
