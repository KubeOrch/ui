// Workflow selection is explicit in navigation. Merely visiting Applications
// and auto-selecting a workspace must not hide an existing Community workflow.
export function workflowWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("workspaceId") || null;
}

export function workflowCollectionPath(): string {
  const workspaceId = workflowWorkspaceId();
  return workspaceId
    ? `/workspaces/${encodeURIComponent(workspaceId)}/workflows`
    : "/workflows";
}

export function workflowHref(href: string): string {
  const workspaceId = workflowWorkspaceId();
  if (!workspaceId) return href;
  const [path, search = ""] = href.split("?");
  const params = new URLSearchParams(search);
  params.set("workspaceId", workspaceId);
  return `${path}?${params.toString()}`;
}
