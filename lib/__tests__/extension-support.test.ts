import { describe, expect, it } from "vitest";
import {
  getOptionalExtensionText,
  getSupportStatusMeta,
  resolveEvidenceReference,
} from "../extension-support";

describe("extension support status helpers", () => {
  it("maps known support statuses to conservative, non-color labels", () => {
    expect(getSupportStatusMeta("compatible")).toMatchObject({
      status: "compatible",
      label: "Compatible",
    });
    expect(getSupportStatusMeta(" EXPERIMENTAL ")).toMatchObject({
      status: "experimental",
      label: "Experimental",
    });
    expect(getSupportStatusMeta("deprecated")).toMatchObject({
      status: "deprecated",
      label: "Deprecated",
    });
    expect(getSupportStatusMeta("unsupported")).toMatchObject({
      status: "unsupported",
      label: "Unsupported",
    });
    expect(getSupportStatusMeta("unknown")).toMatchObject({
      status: "unknown",
      label: "Not verified",
    });
  });

  it("treats missing, malformed, or unrecognized statuses as Not verified", () => {
    for (const value of [
      undefined,
      null,
      "",
      "   ",
      "certified",
      "healthy",
      "toString",
      123,
    ]) {
      const result = getSupportStatusMeta(value);
      expect(result.status).toBe("unknown");
      expect(result.label).toBe("Not verified");
      expect(result.label).not.toBe("Compatible");
    }
  });

  it("trims optional metadata text and ignores blank or non-string values", () => {
    expect(getOptionalExtensionText("  1.2.0  ")).toBe("1.2.0");
    expect(getOptionalExtensionText("   ")).toBeUndefined();
    expect(getOptionalExtensionText(undefined)).toBeUndefined();
    expect(getOptionalExtensionText(42)).toBeUndefined();
  });

  it("renders safe HTTP(S) URLs as links, safe non-URL refs as text, and rejects unsafe references", () => {
    expect(
      resolveEvidenceReference(
        " https://docs.kubeorch.dev/extensions/kubevirt "
      )
    ).toEqual({
      kind: "link",
      href: "https://docs.kubeorch.dev/extensions/kubevirt",
    });
    expect(resolveEvidenceReference("http://localhost:8080/report")).toEqual({
      kind: "link",
      href: "http://localhost:8080/report",
    });

    expect(resolveEvidenceReference("KubeOrch/core#154")).toEqual({
      kind: "text",
      text: "KubeOrch/core#154",
    });
    expect(resolveEvidenceReference("docs/WORKSPACE_EXTENSIONS.md")).toEqual({
      kind: "text",
      text: "docs/WORKSPACE_EXTENSIONS.md",
    });

    for (const unsafe of [
      undefined,
      "",
      "   ",
      "javascript:alert(1)",
      "javascript: alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "//evil.example/phish",
      "https://user:secret@example.com/report",
      "https://example.com/report\nheader",
      "https://[invalid",
    ]) {
      expect(resolveEvidenceReference(unsafe)).toBeNull();
    }
  });
});
