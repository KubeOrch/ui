"use client";
import { Fragment, useEffect, type ComponentType } from "react";
import { useSearchParams } from "next/navigation";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";
import { useWorkflowStore } from "@/stores/WorkflowStore";

// Remount the editor/history when its identity changes so a previous tenant's
// graph, version panels or pass-through credentials cannot remain on screen.
export function WorkflowScopeBoundary({ page: Page }: { page: ComponentType }) {
  const identity = useWorkflowIdentityStore(state => state.revision);
  const scope = useSearchParams().get("workspaceId");
  useEffect(
    () => () => {
      const store = useWorkflowStore.getState();
      store.clearSecretValues();
      store.clearEnvValues();
      store.setNodeUpdateHandler(null);
      store.setSettingsOpenHandler(null);
    },
    [scope, identity]
  );
  return (
    <Fragment key={`${scope || "community"}:${identity}`}>
      <Page />
    </Fragment>
  );
}
