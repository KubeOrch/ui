"use client";
import { useMemo } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Handle,
  Position,
  type NodeProps,
  type Node,
  type Edge,
} from "reactflow";
import "reactflow/dist/style.css";
import { Card, CardContent } from "@/components/ui/card";
import type { ApplicationCostResponse } from "@/lib/types/application-delivery";
import { Button } from "@/components/ui/button";

export function observedAmount(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}
type CostNodeData = {
  name: string;
  type: string;
  componentLabel?: string;
  observed: string;
  onInsight?: (mode: "explain" | "diagnose") => void;
};
function CostNode({ data }: NodeProps<CostNodeData>) {
  return (
    <Card>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <CardContent className="space-y-1 p-4 text-sm">
        <p className="font-medium">{data.name}</p>
        <p className="text-muted-foreground">{data.type}</p>
        <p>Observed: {data.observed}</p>
        {data.componentLabel && (
          <p className="text-muted-foreground">
            Component: {data.componentLabel}
          </p>
        )}
        {data.onInsight && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => data.onInsight!("explain")}
            >
              Explain component
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => data.onInsight!("diagnose")}
            >
              Diagnose component
            </Button>
          </div>
        )}
      </CardContent>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </Card>
  );
}
const nodeTypes = { applicationCost: CostNode };
export function desiredGraph(desiredState: Record<string, unknown>) {
  const raw = desiredState.nodes;
  if (!Array.isArray(raw) || raw.length > 200)
    return { nodes: [] as Node<CostNodeData>[], edges: [] as Edge[] };
  const seen = new Set<string>();
  const nodes: Node<CostNodeData>[] = [];
  for (const [index, value] of raw.entries()) {
    if (
      !value ||
      typeof value !== "object" ||
      typeof value.id !== "string" ||
      !value.id.trim() ||
      seen.has(value.id) ||
      typeof value.type !== "string"
    )
      return { nodes: [], edges: [] };
    seen.add(value.id);
    const position = value.position;
    nodes.push({
      id: value.id,
      type: "applicationCost",
      position:
        position &&
        typeof position.x === "number" &&
        Number.isFinite(position.x) &&
        typeof position.y === "number" &&
        Number.isFinite(position.y)
          ? position
          : { x: (index % 3) * 300, y: Math.floor(index / 3) * 180 },
      data: { name: value.id, type: value.type, observed: "unknown" },
    });
  }
  const edges: Edge[] = Array.isArray(desiredState.edges)
    ? desiredState.edges.flatMap(value =>
        value &&
        typeof value === "object" &&
        typeof value.id === "string" &&
        seen.has(value.source) &&
        seen.has(value.target)
          ? [{ id: value.id, source: value.source, target: value.target }]
          : []
      )
    : [];
  return { nodes, edges };
}
export function ApplicationCostCanvas({
  desiredState,
  costs,
  state,
  onInsight,
}: {
  desiredState: Record<string, unknown>;
  costs?: ApplicationCostResponse;
  state: string;
  onInsight?: (componentId: string, mode: "explain" | "diagnose") => void;
}) {
  const graph = useMemo(() => desiredGraph(desiredState), [desiredState]);
  const nodes = useMemo(
    () =>
      graph.nodes.map(node => {
        const component = costs?.components.find(
          item => item.nodeId === node.id
        );
        const hasAmount =
          component &&
          (component.status === "available" || component.status === "stale") &&
          typeof component.cost === "number" &&
          Number.isFinite(component.cost);
        return {
          ...node,
          data: {
            ...node.data,
            componentLabel: component?.componentLabel,
            observed: hasAmount
              ? `${observedAmount(component.cost!, costs!.costs.currency)}${component.status === "stale" ? " (stale)" : ""}`
              : component?.status || state,
            onInsight: onInsight
              ? (mode: "explain" | "diagnose") => onInsight(node.id, mode)
              : undefined,
          },
        };
      }),
    [graph, costs, state, onInsight]
  );
  if (!nodes.length)
    return (
      <p className="text-sm text-muted-foreground">
        No saved application canvas nodes. Observed cost cannot map to
        components yet.
      </p>
    );
  return (
    <div
      aria-label="Read-only application cost canvas"
      className="h-[420px] w-full rounded-md border"
    >
      <ReactFlow
        nodes={nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={true}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
      </ReactFlow>
    </div>
  );
}
