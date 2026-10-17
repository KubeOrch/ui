import { describe, expect, it } from "vitest";
import {
  TOKEN_SCOPES,
  allowedTokenScopesForRole,
  type WorkspaceRole,
} from "@/lib/api-tokens";

const readScopes = [
  "workspaces:read",
  "memberships:read",
  "environments:read",
  "applications:read",
  "artifacts:read",
  "releases:read",
  "plans:read",
  "integrations:read",
  "costs:read",
  "agents:read",
  "agents:events:read",
  "agents:logs:read",
  "agents:rollouts:read",
  "clusters:read",
  "resources:read",
  "context:read",
  "insights:read",
];
const operationalWrites = [
  "applications:write",
  "artifacts:write",
  "releases:write",
  "plans:write",
  "integrations:write",
];
const administrativeScopes = [
  "workspaces:write",
  "memberships:write",
  "plans:approve",
  "audit:read",
  "agents:write",
  "clusters:write",
];

describe("API token scope policy", () => {
  it("contains the complete Core delegatable scope catalog exactly once", () => {
    expect([...TOKEN_SCOPES].sort()).toEqual(
      [
        ...readScopes,
        ...operationalWrites,
        ...administrativeScopes,
        "environments:write",
      ].sort()
    );
    expect(new Set(TOKEN_SCOPES).size).toBe(TOKEN_SCOPES.length);
  });

  it.each(["owner", "admin"] as const)(
    "allows the complete catalog for %s",
    role => {
      expect(allowedTokenScopesForRole(role)).toEqual(TOKEN_SCOPES);
    }
  );

  it("allows only read scopes for viewers", () => {
    const scopes = allowedTokenScopesForRole("viewer");
    expect([...scopes].sort()).toEqual([...readScopes].sort());
    expect(scopes).toContain("memberships:read");
    expect(scopes).toContain("plans:read");
    expect(scopes).not.toContain("audit:read");
    expect(scopes.some(scope => scope.endsWith(":write"))).toBe(false);
  });

  it("gives operators operational writes without administration", () => {
    const scopes = allowedTokenScopesForRole("operator");
    expect([...scopes].sort()).toEqual(
      [...readScopes, ...operationalWrites].sort()
    );
    expect(scopes).toContain("applications:write");
    expect(scopes).toContain("plans:write");
    expect(scopes).not.toContain("workspaces:write");
    expect(scopes).not.toContain("environments:write");
    expect(scopes).not.toContain("plans:approve");
    expect(scopes).not.toContain("audit:read");
    expect(scopes).not.toContain("agents:write");
  });

  it("keeps member compatibility policy explicit", () => {
    const scopes = allowedTokenScopesForRole("member");
    expect([...scopes].sort()).toEqual(
      [...readScopes, ...operationalWrites, "environments:write"].sort()
    );
    expect(scopes).toContain("environments:write");
    expect(scopes).toContain("applications:write");
    expect(scopes).not.toContain("workspaces:write");
    expect(scopes).not.toContain("memberships:write");
    expect(scopes).not.toContain("agents:write");
  });

  it("fails closed for an unrecognized runtime role", () => {
    expect(allowedTokenScopesForRole("unknown" as WorkspaceRole)).toEqual([]);
  });
});
