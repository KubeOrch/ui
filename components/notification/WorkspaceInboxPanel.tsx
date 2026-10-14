"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bell, CheckCheck } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { ReadState } from "@/components/workspace/WorkspaceReadState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useInboxRead } from "@/lib/hooks/useInboxRequest";
import { listAlertRules } from "@/lib/services/workspace-alerts";
import {
  inboxHistoryLink,
  inboxMessage,
  inboxTitle,
  listLegacyInbox,
} from "@/lib/services/workspace-inbox";
import { useWorkspaceInbox } from "./WorkspaceInboxProvider";

export function WorkspaceInboxPanel() {
  const inbox = useWorkspaceInbox();
  const router = useRouter();
  const [view, setView] = useState<"items" | "follows" | "legacy">("items");
  const [environment, setEnvironment] = useState(inbox.environment);
  const [namespace, setNamespace] = useState(inbox.namespace);
  const [pauseReview, setPauseReview] = useState(false);
  const locked = inbox.busy || inbox.uncertain;
  const exhausted = (inbox.follows?.limits.usedMutationReceipts || 0) >= 511;
  const readonly =
    locked ||
    inbox.follows?.paused ||
    exhausted ||
    !inbox.page ||
    !inbox.follows;
  if (!inbox.ready)
    return (
      <PageContainer title="Personal workspace inbox">
        <ReadState
          message={inbox.message || "Select a workspace."}
          error={!!inbox.error}
          retry={inbox.error ? inbox.refreshMembership : undefined}
        />
      </PageContainer>
    );
  if (inbox.error)
    return (
      <PageContainer title="Personal workspace inbox">
        <ReadState
          error
          message={inbox.error}
          retry={inbox.denied ? inbox.refreshMembership : inbox.refresh}
        />
      </PageContainer>
    );
  function filter() {
    const query = new URLSearchParams({ workspaceId: inbox.workspace!.id });
    if (environment.trim()) query.set("environmentId", environment.trim());
    if (namespace.trim()) query.set("namespace", namespace.trim());
    router.push(`/dashboard/notifications?${query.toString()}`);
  }
  return (
    <PageContainer
      title="Personal workspace inbox"
      description="Follow supported Observe alert rules and manage your own read state."
    >
      <div className="space-y-4 p-6">
        <p className="text-sm text-muted-foreground">
          This inbox shows historical Pod and Job failure occurrences from rules
          you explicitly follow within your current namespace grants. It does
          not report current cluster health or confirmed workflow deployments.
          Personal read state does not acknowledge or close the shared alert.
        </p>
        <p className="text-sm text-muted-foreground">
          Following starts with new occurrences. Disabling a follow hides its
          inbox items; enabling it again starts a new boundary without earlier
          or missed occurrences. Existing alert history remains available
          separately. The visible first page refreshes every 30 seconds.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            variant={view === "items" ? "default" : "outline"}
            disabled={locked}
            onClick={() => setView("items")}
          >
            Inbox occurrences
          </Button>
          <Button
            variant={view === "follows" ? "default" : "outline"}
            disabled={locked}
            onClick={() => setView("follows")}
          >
            Following rules
          </Button>
          {inbox.workspace?.accessScope == null && (
            <Button
              variant={view === "legacy" ? "default" : "outline"}
              disabled={locked}
              onClick={() => setView("legacy")}
            >
              Legacy personal metadata
            </Button>
          )}
          <Button variant="outline" disabled={locked} onClick={inbox.refresh}>
            Refresh inbox
          </Button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="inbox-environment">Environment ID filter</Label>
            <Input
              id="inbox-environment"
              value={environment}
              disabled={locked}
              onChange={event => setEnvironment(event.target.value)}
              placeholder="All authorized environments"
            />
          </div>
          <div>
            <Label htmlFor="inbox-namespace">Namespace filter</Label>
            <Input
              id="inbox-namespace"
              value={namespace}
              disabled={locked}
              onChange={event => setNamespace(event.target.value)}
              placeholder="All authorized namespaces"
            />
          </div>
          <Button variant="outline" disabled={locked} onClick={filter}>
            Apply inbox filters
          </Button>
        </div>
        {inbox.operationError && (
          <div role="alert" className="space-y-3 text-sm">
            <p>{inbox.operationError}</p>
            {inbox.uncertain && (
              <Button
                variant="outline"
                disabled={inbox.busy}
                onClick={inbox.retryOperation}
              >
                Retry same inbox operation
              </Button>
            )}
          </div>
        )}
        {inbox.message && (
          <p role="status" className="text-sm">
            {inbox.message}
          </p>
        )}
        {inbox.follows?.paused && (
          <p role="status" className="text-sm">
            Personal rule following is permanently paused for this workspace.
            This does not change workspace alerts or another member&apos;s
            inbox.
          </p>
        )}
        {exhausted && !inbox.follows?.paused && (
          <p role="status" className="text-sm">
            The personal operation limit has been reached. The final receipt is
            reserved for permanently pausing all personal follows.
          </p>
        )}
        {inbox.loading && (
          <ReadState message="Verifying current inbox snapshot..." />
        )}
        <>
          {view === "items" && inbox.page && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm">
                  {inbox.page.unreadCount} unread of {inbox.page.total}{" "}
                  currently matching followed occurrences.
                </p>
                {!!inbox.page.unreadCount && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={readonly}
                    onClick={inbox.markSnapshotRead}
                  >
                    <CheckCheck className="mr-2 h-4 w-4" />
                    Mark snapshot as read
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Snapshot read covers the server-verified matching population,
                including other pages. A changed population conflicts and must
                be refreshed; later occurrences remain unread.
              </p>
              {inbox.page.items.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <Bell className="mb-3 h-10 w-10" />
                  <p className="text-sm">
                    No matching followed alert occurrences.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {inbox.page.items.map(item => (
                    <Card key={item.id}>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4" />
                          {inboxTitle(item)}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="outline">{item.severity}</Badge>
                          <Badge variant="outline">
                            {item.read ? "Read" : "Unread"}
                          </Badge>
                        </div>
                        <p className="text-sm">{inboxMessage(item)}</p>
                        <p className="text-sm">
                          Observed {item.observedAt}; received {item.receivedAt}
                          ; occurrence {item.createdAt}.
                        </p>
                        <p className="text-xs break-all text-muted-foreground">
                          Rule {item.ruleId}; environment {item.environmentId};
                          Observe source {item.registrationId}; Kubernetes UID{" "}
                          {item.objectUid}.
                        </p>
                        <div className="flex flex-wrap gap-3">
                          {!item.read && (
                            <Button
                              variant="outline"
                              disabled={readonly}
                              onClick={() => inbox.markRead(item.id)}
                            >
                              Mark {item.objectName} as read
                            </Button>
                          )}
                          <Button variant="outline" asChild>
                            <Link href={inboxHistoryLink(item)}>
                              View alert history
                            </Link>
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                {inbox.page.pageInfo.hasMore && (
                  <Button
                    variant="outline"
                    disabled={locked}
                    onClick={inbox.nextPage}
                  >
                    More inbox occurrences
                  </Button>
                )}
                {inbox.cursor && (
                  <Button
                    variant="outline"
                    disabled={locked}
                    onClick={inbox.firstPage}
                  >
                    First inbox page
                  </Button>
                )}
              </div>
            </>
          )}
          {view === "follows" && (
            <>
              <InboxFollowsPanel />
              <p className="text-xs text-muted-foreground">
                Limits: 32 lifetime distinct rule follows, 4,096 personal read
                events, 512 permanent operation receipts and 256 KiB of personal
                state.
                {inbox.follows &&
                  ` ${inbox.follows.limits.usedMutationReceipts} operation receipts used.`}
              </p>
              {!inbox.follows?.paused &&
                (pauseReview ? (
                  <Card>
                    <CardContent className="pt-6 space-y-3">
                      <p className="text-sm">
                        This permanently stops your personal rule following in
                        this workspace. It cannot be resumed. Shared alert rules
                        and other members are unaffected.
                      </p>
                      <Button
                        disabled={locked || !inbox.follows}
                        onClick={() => {
                          inbox.pause();
                          setPauseReview(false);
                        }}
                      >
                        Confirm permanent inbox pause
                      </Button>
                      <Button
                        variant="outline"
                        disabled={locked}
                        className="ml-3"
                        onClick={() => setPauseReview(false)}
                      >
                        Cancel pause
                      </Button>
                    </CardContent>
                  </Card>
                ) : (
                  <Button
                    variant="outline"
                    disabled={locked || !inbox.follows}
                    onClick={() => setPauseReview(true)}
                  >
                    Permanently pause my follows
                  </Button>
                ))}
            </>
          )}
          {view === "legacy" && inbox.workspace?.accessScope == null && (
            <LegacyInboxPanel />
          )}
        </>
      </div>
    </PageContainer>
  );
}

function InboxFollowsPanel() {
  const inbox = useWorkspaceInbox();
  const [cursor, setCursor] = useState("");
  const readRules = useCallback(
    (signal: AbortSignal) =>
      listAlertRules(
        inbox.workspace!.id,
        {
          ...(inbox.environment ? { environmentId: inbox.environment } : {}),
          ...(inbox.namespace ? { namespace: inbox.namespace } : {}),
          ...(cursor ? { cursor } : {}),
        },
        signal
      ),
    [inbox.workspace, inbox.environment, inbox.namespace, cursor]
  );
  const rules = useInboxRead(
    inbox.workspace ? `${inbox.workspace.id}:inbox-rules:${cursor}` : null,
    readRules
  );
  const invalidateAccess = inbox.invalidateAccess;
  useEffect(() => {
    if (rules.denied) invalidateAccess();
  }, [rules.denied, invalidateAccess]);
  const disabled =
    inbox.busy ||
    inbox.uncertain ||
    inbox.follows?.paused ||
    (inbox.follows?.limits.usedMutationReceipts || 0) >= 511 ||
    !inbox.follows;
  const follows = (inbox.follows?.follows || []).filter(
    follow =>
      (!inbox.environment || follow.environmentId === inbox.environment) &&
      (!inbox.namespace || follow.namespace === inbox.namespace)
  );
  return (
    <div className="space-y-4">
      <p className="text-sm">
        Any current authorized member can manage these personal follows. They do
        not change workspace alert management or request external delivery.
      </p>
      {follows.map(follow => (
        <Card key={follow.ruleId}>
          <CardContent className="pt-6 space-y-3">
            <p className="text-sm break-all">
              Rule {follow.ruleId}; {follow.condition}; namespace{" "}
              {follow.namespace}; environment {follow.environmentId}; source{" "}
              {follow.registrationId}.
            </p>
            <p className="text-sm">
              {follow.enabled ? "Following" : "Not following"}; current boundary{" "}
              {follow.startedAt}.
            </p>
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => inbox.follow(follow.ruleId, !follow.enabled)}
            >
              {follow.enabled ? "Stop following" : "Resume following"}{" "}
              {follow.ruleId}
            </Button>
          </CardContent>
        </Card>
      ))}
      <h2 className="font-medium">Authorized alert rules</h2>
      {rules.loading ? (
        <ReadState message="Verifying authorized alert rules..." />
      ) : rules.error ? (
        <ReadState
          error
          message={rules.error}
          retry={rules.denied ? inbox.refreshMembership : rules.retry}
        />
      ) : rules.data?.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No authorized rules match these filters.
        </p>
      ) : (
        rules.data?.items.map(rule => {
          const following = inbox.follows?.follows.some(
            follow => follow.ruleId === rule.id
          );
          return (
            <Card key={rule.id}>
              <CardHeader>
                <CardTitle>{rule.name}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm break-all">
                  {rule.condition}; namespace {rule.namespace}; environment{" "}
                  {rule.environmentId}; source {rule.registrationId}.
                </p>
                <p className="text-sm">
                  Evaluation {rule.evaluationStatus}
                  {rule.evaluationReason ? ` (${rule.evaluationReason})` : ""}.
                  Following does not assert a healthy source.
                </p>
                {!following && !rule.archivedAt && (
                  <Button
                    variant="outline"
                    disabled={
                      disabled || (inbox.follows?.follows.length || 0) >= 32
                    }
                    onClick={() => inbox.follow(rule.id, true)}
                  >
                    Follow {rule.name}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
      <div className="flex flex-wrap gap-3">
        {rules.data?.pageInfo.hasMore && (
          <Button
            variant="outline"
            disabled={inbox.busy || inbox.uncertain}
            onClick={() => setCursor(rules.data!.pageInfo.nextCursor!)}
          >
            More rules to follow
          </Button>
        )}
        {cursor && (
          <Button variant="outline" onClick={() => setCursor("")}>
            First follow rule page
          </Button>
        )}
      </div>
    </div>
  );
}

function LegacyInboxPanel() {
  const inbox = useWorkspaceInbox();
  const [cursor, setCursor] = useState("");
  const read = useCallback(
    (signal: AbortSignal) =>
      listLegacyInbox(inbox.workspace!.id, inbox.recipient!, cursor, signal),
    [inbox.workspace, inbox.recipient, cursor]
  );
  const page = useInboxRead(
    inbox.workspace?.accessScope == null
      ? `${inbox.workspace!.id}:${inbox.recipient}:legacy:${cursor}:${inbox.refreshVersion}`
      : null,
    read
  );
  const invalidateAccess = inbox.invalidateAccess;
  useEffect(() => {
    if (page.denied) invalidateAccess();
  }, [page.denied, invalidateAccess]);
  if (page.denied)
    return (
      <ReadState
        error
        message="Legacy personal metadata access changed. Refresh current membership."
        retry={inbox.refreshMembership}
      />
    );
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        These are your original personal records, shown as metadata only. They
        are not assigned to this workspace, copied into Observe evidence or
        counted as inbox occurrences. Archiving removes their retained content.
      </p>
      {page.loading ? (
        <ReadState message="Loading personal legacy metadata..." />
      ) : page.error ? (
        <ReadState error message={page.error} retry={page.retry} />
      ) : page.data?.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No retained personal legacy metadata.
        </p>
      ) : (
        page.data?.items.map(item => (
          <Card key={item.id}>
            <CardContent className="pt-6 space-y-3">
              <p className="text-sm break-all">
                Personal record {item.id}; created {item.createdAt}; updated{" "}
                {item.updatedAt}; {item.read ? "read" : "unread"}; revision{" "}
                {item.revision}.
              </p>
              {!item.archivedAt && (
                <Button
                  variant="outline"
                  disabled={inbox.busy || inbox.uncertain}
                  onClick={() => inbox.archiveLegacy(item)}
                >
                  Archive metadata {item.id}
                </Button>
              )}
            </CardContent>
          </Card>
        ))
      )}
      {page.data?.pageInfo.hasMore && (
        <Button
          variant="outline"
          disabled={inbox.busy || inbox.uncertain}
          onClick={() => setCursor(page.data!.pageInfo.nextCursor!)}
        >
          More personal legacy metadata
        </Button>
      )}
    </div>
  );
}
