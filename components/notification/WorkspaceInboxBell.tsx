"use client";

import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useWorkspaceInbox } from "./WorkspaceInboxProvider";
import {
  inboxHistoryLink,
  inboxMessage,
  inboxTitle,
} from "@/lib/services/workspace-inbox";

export function WorkspaceInboxBell() {
  const inbox = useWorkspaceInbox();
  const router = useRouter();
  const page = inbox.page;
  const disabled =
    inbox.busy ||
    inbox.uncertain ||
    inbox.follows?.paused ||
    (inbox.follows?.limits.usedMutationReceipts || 0) >= 511;
  function openInbox() {
    if (!inbox.workspace) return;
    const query = new URLSearchParams({ workspaceId: inbox.workspace.id });
    if (inbox.environment) query.set("environmentId", inbox.environment);
    if (inbox.namespace) query.set("namespace", inbox.namespace);
    router.push(`/dashboard/notifications?${query.toString()}`);
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          disabled={!inbox.ready}
          title={inbox.message || "Personal workspace inbox"}
          aria-label="Notifications"
        >
          <Bell className="h-5 w-5" />
          {!!page?.unreadCount && (
            <Badge
              variant="destructive"
              className="absolute -right-1 -top-1 h-5 w-5 rounded-full p-0 text-xs"
            >
              {page.unreadCount > 99 ? "99+" : page.unreadCount}
            </Badge>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>Workspace inbox</span>
          {!!page?.unreadCount && (
            <Button
              variant="ghost"
              size="sm"
              className="h-auto p-0 text-xs"
              disabled={disabled}
              onClick={event => {
                event.preventDefault();
                inbox.markSnapshotRead();
              }}
            >
              Read this snapshot
            </Button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {inbox.error ? (
          <div role="alert" className="px-3 py-4 text-sm">
            {inbox.error}
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={inbox.denied ? inbox.refreshMembership : inbox.refresh}
            >
              Refresh inbox access
            </Button>
          </div>
        ) : inbox.loading || !page ? (
          <div
            role="status"
            className="px-3 py-6 text-center text-sm text-muted-foreground"
          >
            Verifying personal inbox...
          </div>
        ) : page.items.length === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">
            No matching followed alert occurrences.
          </div>
        ) : (
          page.items.slice(0, 5).map(item => (
            <DropdownMenuItem
              key={item.id}
              className="flex items-start gap-2 p-3 cursor-pointer"
              onClick={() => router.push(inboxHistoryLink(item))}
            >
              <div className="flex-1">
                <p className={`text-sm ${item.read ? "" : "font-medium"}`}>
                  {inboxTitle(item)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {inboxMessage(item)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Occurrence {new Date(item.createdAt).toLocaleString()}
                </p>
              </div>
              {!item.read && (
                <div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
              )}
            </DropdownMenuItem>
          ))
        )}
        {inbox.operationError && (
          <div role="alert" className="px-3 py-2 text-sm">
            {inbox.operationError}
            {inbox.uncertain && (
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                disabled={inbox.busy}
                onClick={inbox.retryOperation}
              >
                Retry same inbox operation
              </Button>
            )}
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="justify-center cursor-pointer"
          onClick={openInbox}
        >
          View personal inbox
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
