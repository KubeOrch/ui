"use client";

import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { navHref, palettePages } from "./navigation";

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
              {palettePages.map(page => (
                <Command.Item
                  key={page.href}
                  value={page.title}
                  keywords={page.keywords}
                  className="rounded-lg px-3 py-2.5 text-sm cursor-pointer aria-selected:bg-accent"
                  onSelect={() => {
                    router.push(navHref(page, workspace?.id));
                    onOpenChange(false);
                  }}
                >
                  {page.title}
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
