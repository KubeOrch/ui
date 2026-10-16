// Workflow authority always comes from explicit navigation.
export function workflowWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("workspaceId") || null;
}

export function workflowCollectionPath(): string {
  const workspaceId = workflowWorkspaceId();
  if (!workspaceId)
    throw new Error("Select a workspace to review workflow definitions.");
  return `/workspaces/${encodeURIComponent(workspaceId)}/workflow-definitions`;
}

export function workflowHref(href: string): string {
  const workspaceId = workflowWorkspaceId();
  if (!workspaceId) return href;
  const [path, search = ""] = href.split("?");
  const params = new URLSearchParams(search);
  params.set("workspaceId", workspaceId);
  return `${path}?${params.toString()}`;
}
