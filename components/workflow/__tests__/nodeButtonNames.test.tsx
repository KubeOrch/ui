import type { ComponentType } from "react";
import { render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "reactflow";
import { beforeEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useWorkflowStore } from "@/stores/WorkflowStore";
import ConfigMapNode from "../ConfigMapNode";
import NetworkPolicyNode from "../NetworkPolicyNode";
import SecretNode from "../SecretNode";

function buttonNames(node: unknown, data: object) {
  const Node = node as ComponentType<{ id: string; data: object }>;
  render(
    <ReactFlowProvider>
      <TooltipProvider>
        <Node id="node-1" data={data} />
      </TooltipProvider>
    </ReactFlowProvider>
  );
  return screen
    .getAllByRole("button")
    .map(
      button => button.getAttribute("aria-label") ?? button.textContent ?? ""
    );
}

describe("canvas node buttons", () => {
  beforeEach(() => useWorkflowStore.setState({ editable: true }));

  it("say which ConfigMap and entry they act on", () => {
    expect(
      buttonNames(ConfigMapNode, {
        name: "app-config",
        data: { LOG_LEVEL: "info", _new_1: "" },
      })
    ).toEqual([
      "Open settings for ConfigMap app-config",
      "Add entry to ConfigMap app-config",
      "Remove entry LOG_LEVEL from ConfigMap app-config",
      "Remove unnamed entry 2 from ConfigMap app-config",
    ]);
  });

  it("say which Secret and key they act on", () => {
    expect(
      buttonNames(SecretNode, {
        name: "db-login",
        keys: [
          { id: "1", name: "PASSWORD" },
          { id: "2", name: "" },
        ],
      })
    ).toEqual([
      "Open settings for Secret db-login",
      "Add key to Secret db-login",
      "Remove key PASSWORD from Secret db-login",
      "Remove unnamed key 2 from Secret db-login",
    ]);
  });

  it("say which NetworkPolicy and direction they act on", () => {
    expect(
      buttonNames(NetworkPolicyNode, {
        name: "deny-all",
        policyTypes: ["Ingress", "Egress"],
      })
    ).toEqual([
      "Open settings for NetworkPolicy deny-all",
      "Ingress",
      "Egress",
      "Add ingress rule to NetworkPolicy deny-all",
      "Add egress rule to NetworkPolicy deny-all",
    ]);
  });

  it("still have a name before the node is given one", () => {
    expect(buttonNames(ConfigMapNode, { name: "", data: {} })).toEqual([
      "Open settings for ConfigMap",
      "Add entry to ConfigMap",
    ]);
  });
});
