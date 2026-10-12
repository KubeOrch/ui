import { describe, expect, it } from "vitest";
import { allowedTokenScopesForRole } from "@/lib/api-tokens";

describe("API token scope policy", () => {
  it("allows only read scopes for viewers", () => {
    const scopes = allowedTokenScopesForRole("viewer");
    expect(scopes).toContain("memberships:read");
    expect(scopes).toContain("plans:read");
    expect(scopes).not.toContain("audit:read");
    expect(scopes.some(scope => scope.endsWith(":write"))).toBe(false);
  });

  it("gives operators operational writes without administration", () => {
    const scopes = allowedTokenScopesForRole("operator");
    expect(scopes).toContain("applications:write");
    expect(scopes).toContain("plans:write");
    expect(scopes).not.toContain("workspaces:write");
    expect(scopes).not.toContain("environments:write");
    expect(scopes).not.toContain("plans:approve");
    expect(scopes).not.toContain("audit:read");
  });

  it("keeps member compatibility policy explicit", () => {
    const scopes = allowedTokenScopesForRole("member");
    expect(scopes).toContain("environments:write");
    expect(scopes).toContain("applications:write");
    expect(scopes).not.toContain("workspaces:write");
    expect(scopes).not.toContain("memberships:write");
  });
});
