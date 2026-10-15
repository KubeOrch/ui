import type { WorkflowNode, WorkflowEdge } from "@/lib/services/workflow";
export const workflowNodeTypes = new Set([
  "deployment",
  "service",
  "ingress",
  "configmap",
  "secret",
  "persistentvolumeclaim",
  "statefulset",
  "job",
  "cronjob",
  "daemonset",
  "hpa",
  "networkpolicy",
]);

// Reconstruct presentation joins from the saved edges. They are discarded by
// the persistence projection, so reopening a canvas must derive them again.
export function hydrateWorkflowLinks<
  T extends { id: string; type?: string; data: Record<string, unknown> },
>(nodes: T[], edges: WorkflowEdge[]): T[] {
  const hydrated = nodes.map(node => ({
    ...node,
    data: JSON.parse(JSON.stringify(node.data)) as Record<string, unknown>,
  }));
  const byId = new Map(hydrated.map(node => [node.id, node]));
  const add = (data: Record<string, unknown>, key: string, id: string) => {
    data[key] = [
      ...new Set([...(Array.isArray(data[key]) ? data[key] : []), id]),
    ];
  };
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) continue;
    if (
      source.type === "ingress" &&
      target.type === "service" &&
      Array.isArray(source.data.paths)
    )
      for (const path of source.data.paths)
        if (path.id === edge.sourceHandle) path._linkedService = target.id;
    if (
      source.type === "service" &&
      ["deployment", "statefulset", "daemonset"].includes(target.type || "")
    )
      source.data._linkedDeployment = target.id;
    if (
      ["deployment", "statefulset", "job", "cronjob", "daemonset"].includes(
        target.type || ""
      )
    ) {
      const key =
        source.type === "configmap"
          ? "_linkedConfigMaps"
          : source.type === "secret"
            ? "_linkedSecrets"
            : source.type === "persistentvolumeclaim"
              ? "_linkedPVCs"
              : undefined;
      if (key) add(target.data, key, source.id);
    }
    if (
      source.type === "hpa" &&
      ["deployment", "statefulset"].includes(target.type || "")
    )
      source.data._linkedTarget = target.id;
    if (source.type === "networkpolicy") {
      if (!edge.sourceHandle || edge.sourceHandle === "output")
        add(source.data, "_linkedWorkloads", target.id);
      else
        for (const field of ["ingressRules", "egressRules"])
          if (Array.isArray(source.data[field]))
            for (const rule of source.data[field])
              if (rule.id === edge.sourceHandle)
                for (const direction of ["from", "to"])
                  if (Array.isArray(rule[direction]))
                    for (const peer of rule[direction])
                      if (peer.podSelector?.app === target.data.name)
                        peer._linkedWorkload = target.id;
    }
  }
  return hydrated;
}
const transient = new Set([
  "_status",
  "_secretCreated",
  "_linkedConfigMaps",
  "_linkedSecrets",
  "_linkedPVCs",
  "_linkedDeployment",
  "_linkedService",
  "_linkedTarget",
  "_linkedWorkloads",
  "_linkedWorkload",
]);
function authored(data: Record<string, unknown>): Record<string, unknown> {
  const result = Object.fromEntries(
    Object.entries(data).filter(
      ([key, value]) => !transient.has(key) && value !== undefined
    )
  );
  if (Array.isArray(result.paths))
    result.paths = result.paths.map(path => {
      const fields = { ...(path as Record<string, unknown>) };
      delete fields._linkedService;
      return fields;
    });
  for (const key of ["ingressRules", "egressRules"])
    if (Array.isArray(result[key]))
      result[key] = result[key].map(rule => {
        const fields = { ...(rule as Record<string, unknown>) };
        for (const direction of ["from", "to"])
          if (Array.isArray(fields[direction]))
            fields[direction] = fields[direction].map(peer => {
              const values = { ...(peer as Record<string, unknown>) };
              delete values._linkedWorkload;
              return values;
            });
        return fields;
      });
  return result;
}
export function workflowDefinitionGraph(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  namespace: string
) {
  const definitions = nodes.map(node => {
    if (!workflowNodeTypes.has(node.type))
      throw new Error(
        "This definition contains an unsupported component. Plugin and raw manifest definitions cannot be saved in this phase."
      );
    if (node.data.namespace !== namespace)
      throw new Error(
        "Every component must keep this definition's fixed namespace."
      );
    if (
      "env" in node.data ||
      (node.type === "secret" &&
        ("data" in node.data ||
          "stringData" in node.data ||
          "values" in node.data))
    )
      throw new Error(
        "Literal environment and Secret values are unavailable. Keep key names only."
      );
    return {
      id: node.id,
      type: node.type,
      position: { x: node.position.x, y: node.position.y },
      data: authored(node.data),
    };
  });
  return {
    nodes: definitions,
    edges: edges.map(edge => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle } : {}),
      ...(edge.targetHandle ? { targetHandle: edge.targetHandle } : {}),
      ...(edge.type ? { type: edge.type } : {}),
    })),
  };
}
