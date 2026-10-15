"use client";

import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";

const pages = [
  ["Applications", "/dashboard/applications"],
  ["Observe inventory", "/dashboard/inventory"],
  ["Direct connections", "/dashboard/direct-clusters"],
  ["Install Observe Agent", "/dashboard/clusters/new"],
  ["Compose imports", "/dashboard/imports"],
  ["Workflow drafts", "/dashboard/workflow"],
  ["Personal inbox", "/dashboard/notifications"],
  ["Alerts", "/dashboard/monitoring/alerts"],
];

export function GlobalCommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const workspace = useWorkspace()?.workspace;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="overflow-hidden p-0 max-w-[640px] top-[15vh] translate-y-0"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">Workspace navigation</DialogTitle>
        <Command>
          <Command.Input
            placeholder="Find a workspace page..."
            aria-label="Find a workspace page"
            className="flex h-14 w-full bg-transparent px-4 outline-none"
          />
          <Command.List className="max-h-[400px] overflow-y-auto p-2">
            <Command.Empty className="p-4 text-sm">
              No pages found.
            </Command.Empty>
            <Command.Group heading="Pages">
              {pages.map(([name, path]) => (
                <Command.Item
                  key={path}
                  value={name}
                  className="rounded-lg px-3 py-2.5 text-sm cursor-pointer aria-selected:bg-accent"
                  onSelect={() => {
                    router.push(
                      workspace
                        ? `${path}?workspaceId=${encodeURIComponent(workspace.id)}`
                        : path
                    );
                    onOpenChange(false);
                  }}
                >
                  {name}
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
