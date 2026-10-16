import { expect, it } from "vitest";
import {
  workflowDefinition,
  workflowMetadataPage,
  workflowLegacyPage,
  workflowSnapshotPage,
  workflowSnapshot,
} from "./workflow-response";
const parent = {
  id: "parent",
  workspace_id: "workspace",
  environmentId: "env",
  namespace: "allowed",
  revision: 2,
  name: "Definition",
  description: "",
  status: "draft",
  can_edit: true,
  owner_id: "owner",
  created_at: "2026-10-15T00:00:00Z",
  updated_at: "2026-10-15T00:00:01Z",
  current_version: 1,
  nodes: [],
  edges: [],
  cluster_id: "",
} as const;
const version = {
  id: "version",
  workspace_id: "workspace",
  workflow_id: "parent",
  environmentId: "env",
  namespace: "allowed",
  version: 1,
  nodes: [],
  edges: [],
  description: "",
  created_at: "2026-10-15T00:00:00Z",
  created_by: "owner",
};
it("rejects a historical graph from another parent even when its namespace is granted", () => {
  expect(() =>
    workflowSnapshot({ ...version, workflow_id: "other" }, parent as any)
  ).toThrow("identity or authority");
  expect(() =>
    workflowSnapshotPage(
      {
        versions: [{ ...version, workflow_id: "other" }],
        total: 1,
        page: 1,
        limit: 10,
      },
      parent as any,
      1,
      10
    )
  ).toThrow();
});
it("binds every history item to the parent's immutable environment and namespace", () => {
  expect(() =>
    workflowSnapshot({ ...version, namespace: "other" }, parent as any)
  ).toThrow();
  expect(() =>
    workflowSnapshot({ ...version, environmentId: "other" }, parent as any)
  ).toThrow();
  expect(() =>
    workflowSnapshot(
      {
        ...version,
        nodes: [
          {
            id: "n",
            type: "service",
            position: { x: 0, y: 0 },
            data: { namespace: "other" },
          },
        ],
      },
      parent as any
    )
  ).toThrow();
});
it.each([
  { revision: 0 },
  { revision: 513 },
  { status: "unknown" },
  { status: "archived", can_edit: true },
  { updated_at: "bad date" },
  { nodes: null },
  { edges: new Array(257).fill({}) },
])("rejects an invalid or unbounded definition response", change => {
  expect(() => workflowDefinition({ ...parent, ...change })).toThrow();
});
it("rejects changed parent binding on a mutation response", () => {
  expect(() =>
    workflowDefinition({ ...parent, id: "another" }, parent)
  ).toThrow();
  expect(() =>
    workflowDefinition({ ...parent, namespace: "another" }, parent)
  ).toThrow();
});
it("validates finite metadata pagination and detects duplicate identities", () => {
  expect(() =>
    workflowMetadataPage({
      workflows: [parent, parent],
      pageInfo: { nextCursor: null, hasMore: false },
    })
  ).toThrow();
  expect(() =>
    workflowMetadataPage({
      workflows: [parent],
      pageInfo: { nextCursor: null, hasMore: true },
    })
  ).toThrow();
  expect(() =>
    workflowLegacyPage({
      workflows: new Array(21).fill({}),
      pageInfo: { nextCursor: null, hasMore: false },
    })
  ).toThrow();
});
