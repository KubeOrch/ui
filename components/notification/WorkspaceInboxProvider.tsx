"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { useInboxMutation, useInboxRead } from "@/lib/hooks/useInboxRequest";
import {
  archiveLegacyInbox,
  changeInboxFollow,
  listInbox,
  listInboxFollows,
  pauseInbox,
  readInboxItem,
  readInboxSnapshot,
  type InboxFollows,
  type InboxPage,
  type LegacyInboxItem,
} from "@/lib/services/workspace-inbox";
import type { Workspace } from "@/lib/types/platform";

interface InboxContextValue {
  workspace?: Workspace;
  recipient?: string;
  environment: string;
  namespace: string;
  page?: InboxPage;
  follows?: InboxFollows;
  ready: boolean;
  loading: boolean;
  message?: string;
  error?: string;
  denied?: boolean;
  busy: boolean;
  uncertain: boolean;
  operationError?: string;
  cursor: string;
  refreshVersion: number;
  refresh: () => void;
  refreshMembership: () => void;
  nextPage: () => void;
  firstPage: () => void;
  markRead: (id: string) => void;
  markSnapshotRead: () => void;
  follow: (ruleId: string, enabled: boolean) => void;
  pause: () => void;
  retryOperation: () => void;
  archiveLegacy: (item: LegacyInboxItem) => void;
  invalidateAccess: () => void;
}
const noop = () => {};
const inactive: InboxContextValue = {
  environment: "",
  namespace: "",
  ready: false,
  loading: false,
  busy: false,
  uncertain: false,
  cursor: "",
  refreshVersion: 0,
  message: "Select a workspace to view your personal inbox.",
  refresh: noop,
  refreshMembership: noop,
  nextPage: noop,
  firstPage: noop,
  markRead: noop,
  markSnapshotRead: noop,
  follow: noop,
  pause: noop,
  retryOperation: noop,
  archiveLegacy: noop,
  invalidateAccess: noop,
};
const InboxContext = createContext<InboxContextValue>(inactive);
export const useWorkspaceInbox = () => useContext(InboxContext);

export function WorkspaceInboxProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const context = useWorkspace();
  const params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  const mismatch =
    params.get("workspaceId") &&
    params.get("workspaceId") !== context?.workspace?.id;
  if (
    !account ||
    !context ||
    context.userId !== account ||
    context.loading ||
    context.error ||
    !context.workspace ||
    mismatch
  ) {
    const value = {
      ...inactive,
      loading: !!context?.loading,
      error: context?.error,
      refreshMembership: context?.retry || noop,
      message: !account
        ? "Sign in to view your personal inbox."
        : context?.error
          ? "Current workspace membership could not be verified."
          : context?.loading
            ? "Verifying current workspace membership..."
            : mismatch
              ? "Switching workspace..."
              : "Select a workspace to view your personal inbox.",
    };
    return (
      <InboxContext.Provider value={value}>{children}</InboxContext.Provider>
    );
  }
  const workspace = context.workspace;
  const matches = params.get("workspaceId") === workspace.id;
  const environment = matches ? params.get("environmentId") || "" : "";
  const namespace = matches ? params.get("namespace") || "" : "";
  return (
    <InboxSession
      key={`${account}:${epoch}:${workspace.id}:${workspace.role}:${JSON.stringify(workspace.accessScope || null)}:${environment}:${namespace}`}
      workspace={workspace}
      recipient={account}
      environment={environment}
      namespace={namespace}
      refreshMembership={context.retry}
    >
      {children}
    </InboxSession>
  );
}

function InboxSession({
  workspace,
  recipient,
  environment,
  namespace,
  refreshMembership,
  children,
}: {
  workspace: Workspace;
  recipient: string;
  environment: string;
  namespace: string;
  refreshMembership: () => void;
  children: React.ReactNode;
}) {
  const [cursor, setCursor] = useState("");
  const [denied, setDenied] = useState(false);
  const [success, setSuccess] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const readItems = useCallback(
    (signal: AbortSignal) =>
      listInbox(
        workspace.id,
        recipient,
        {
          ...(environment ? { environmentId: environment } : {}),
          ...(namespace ? { namespace } : {}),
          ...(cursor ? { cursor } : {}),
        },
        signal
      ),
    [workspace.id, recipient, environment, namespace, cursor]
  );
  const readFollows = useCallback(
    (signal: AbortSignal) => listInboxFollows(workspace.id, recipient, signal),
    [workspace.id, recipient]
  );
  const items = useInboxRead(
    !denied
      ? `${workspace.id}:${recipient}:${environment}:${namespace}:${cursor}`
      : null,
    readItems
  );
  const follows = useInboxRead(
    !denied ? `${workspace.id}:${recipient}:follows` : null,
    readFollows
  );
  const blocked = denied || !!items.denied || !!follows.denied;
  function refresh() {
    setCursor("");
    items.retry();
    follows.retry();
  }
  const mutation = useInboxMutation<void>(
    () => {
      setSuccess(
        "Personal inbox state recorded. Reloading the current server snapshot."
      );
      setRefreshVersion(value => value + 1);
      refresh();
    },
    () => setDenied(true)
  );
  const retryItems = items.retry;
  const retryFollows = follows.retry;
  // Every poll is a bounded authorized database snapshot. Hidden pages and old
  // cursors do not poll; unknown mutations must first settle their same request.
  useEffect(() => {
    if (cursor || blocked || mutation.busy || mutation.uncertain) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        retryItems();
        retryFollows();
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [
    cursor,
    blocked,
    mutation.busy,
    mutation.uncertain,
    retryItems,
    retryFollows,
  ]);
  const inconsistent =
    !!items.data &&
    !!follows.data &&
    (items.data.stateRevision !== follows.data.stateRevision ||
      (follows.data.paused &&
        (items.data.total !== 0 ||
          items.data.unreadCount !== 0 ||
          items.data.items.length !== 0)));
  const verified =
    !blocked &&
    !items.error &&
    !follows.error &&
    !inconsistent &&
    !!items.data &&
    !!follows.data;
  const page = verified ? items.data : undefined;
  const personal = verified ? follows.data : undefined;
  const canPause =
    !!page &&
    !!personal &&
    !mutation.busy &&
    !mutation.uncertain &&
    !personal.paused;
  const canAct = canPause && personal.limits.usedMutationReceipts < 511;
  const value: InboxContextValue = {
    workspace,
    recipient,
    environment,
    namespace,
    page,
    follows: personal,
    ready: true,
    loading: !blocked && (items.loading || follows.loading),
    denied: blocked,
    error: blocked
      ? "Inbox access changed. Refresh current workspace membership before continuing."
      : inconsistent
        ? "Personal inbox changed between reads. Refresh to verify a consistent snapshot."
        : items.error || follows.error,
    message: success,
    busy: mutation.busy,
    uncertain: mutation.uncertain,
    operationError: mutation.error,
    cursor,
    refreshVersion,
    refresh: () => {
      mutation.dismiss();
      setSuccess("");
      refresh();
    },
    refreshMembership,
    firstPage: () => setCursor(""),
    nextPage: () => {
      if (!mutation.busy && !mutation.uncertain && page?.pageInfo.nextCursor)
        setCursor(page.pageInfo.nextCursor);
    },
    markRead: id => {
      if (
        !canAct ||
        !page ||
        !page.items.some(item => item.id === id && !item.read)
      )
        return;
      const key = crypto.randomUUID();
      void mutation.execute(async signal => {
        await readInboxItem(
          workspace.id,
          recipient,
          id,
          page.stateRevision,
          key,
          signal
        );
      });
    },
    markSnapshotRead: () => {
      if (!canAct || !page || !page.unreadCount || !page.markAllToken) return;
      const key = crypto.randomUUID();
      const snapshot = page.markAllToken;
      void mutation.execute(async signal => {
        await readInboxSnapshot(
          workspace.id,
          recipient,
          snapshot,
          page.stateRevision,
          key,
          signal
        );
      });
    },
    follow: (ruleId, enabled) => {
      if (!canAct || !personal) return;
      const key = crypto.randomUUID();
      void mutation.execute(async signal => {
        await changeInboxFollow(
          workspace.id,
          recipient,
          ruleId,
          enabled,
          personal.stateRevision,
          key,
          signal
        );
      });
    },
    pause: () => {
      if (!canPause || !personal) return;
      const key = crypto.randomUUID();
      void mutation.execute(async signal => {
        await pauseInbox(
          workspace.id,
          recipient,
          personal.stateRevision,
          key,
          signal
        );
      });
    },
    retryOperation: mutation.retry,
    archiveLegacy: item => {
      if (
        workspace.accessScope != null ||
        blocked ||
        !page ||
        !personal ||
        mutation.busy ||
        mutation.uncertain
      )
        return;
      const key = crypto.randomUUID();
      void mutation.execute(async signal => {
        await archiveLegacyInbox(workspace.id, recipient, item, key, signal);
      });
    },
    invalidateAccess: () => setDenied(true),
  };
  return (
    <InboxContext.Provider value={value}>{children}</InboxContext.Provider>
  );
}
