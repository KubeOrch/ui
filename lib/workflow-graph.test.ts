import { expect, it } from "vitest";
import {
  workflowDefinitionGraph,
  hydrateWorkflowLinks,
} from "./workflow-graph";
const node = (type: string, data: Record<string, unknown>) => ({
  id: "n",
  type,
  position: { x: 1, y: 2 },
  data: { id: "n", name: "test", namespace: "allowed", ...data },
});

it("reconstructs canvas joins after reopen without persisting caches or changing intended values", () => {
  const nodes = [
    { ...node("configmap", { data: { key: "value" } }), id: "config" },
    {
      ...node("deployment", {
        image: "saved-image",
        volumeMounts: [
          {
            type: "configMap",
            name: "saved-name",
            mountPath: "/saved",
            nodeId: "config",
          },
        ],
      }),
      id: "workload",
    },
  ];
  const edges = [{ id: "edge", source: "config", target: "workload" }];
  const hydrated = hydrateWorkflowLinks(nodes, edges);
  expect(hydrated[1].data._linkedConfigMaps).toEqual(["config"]);
  expect(hydrated[1].data.volumeMounts).toEqual(nodes[1].data.volumeMounts);
  expect(nodes[1].data._linkedConfigMaps).toBeUndefined();
  expect(
    workflowDefinitionGraph(hydrated, edges, "allowed").nodes[1].data
      ._linkedConfigMaps
  ).toBeUndefined();
});
it("preserves authored values and removes only known runtime cache locations", () => {
  const input = node("configmap", {
    data: { _status: "authored", _linkedService: "config" },
    _status: { message: "runtime" },
    _linkedSecrets: ["runtime"],
  });
  const result = workflowDefinitionGraph([input], [], "allowed");
  expect(result.nodes[0].data).toEqual({
    id: "n",
    name: "test",
    namespace: "allowed",
    data: { _status: "authored", _linkedService: "config" },
  });
  expect(input.data._status).toEqual({ message: "runtime" });
});
it.each([
  node("plugin", {}),
  node("deployment", { env: { PASSWORD: "private" } }),
  node("secret", { data: { password: "private" } }),
  node("service", { namespace: "foreign" }),
])(
  "rejects unsupported or foreign intent without silently losing it",
  input => {
    expect(() => workflowDefinitionGraph([input], [], "allowed")).toThrow();
  }
);
it("keeps actual edge handles and nested intended selectors while removing derived cache references", () => {
  const input = node("networkpolicy", {
    ingressRules: [
      {
        id: "rule",
        from: [
          {
            id: "peer",
            namespaceSelector: { _status: "authored" },
            _linkedWorkload: "runtime",
          },
        ],
      },
    ],
  });
  const edge = {
    id: "e",
    source: "n",
    target: "workload",
    sourceHandle: "rule",
    targetHandle: "input",
    selected: true,
  };
  const result = workflowDefinitionGraph([input], [edge], "allowed");
  expect(result.nodes[0].data.ingressRules).toEqual([
    {
      id: "rule",
      from: [{ id: "peer", namespaceSelector: { _status: "authored" } }],
    },
  ]);
  expect(result.edges).toEqual([
    {
      id: "e",
      source: "n",
      target: "workload",
      sourceHandle: "rule",
      targetHandle: "input",
    },
  ]);
});
