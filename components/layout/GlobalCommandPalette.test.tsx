import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalCommandPalette } from "./GlobalCommandPalette";
import { navHref, navItems, palettePages, type NavItem } from "./navigation";

const state = vi.hoisted(() => ({
  workspace: { id: "workspace-1" } as { id: string } | undefined,
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: state.push }),
}));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({ workspace: state.workspace }),
}));

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = vi.fn();
}

function leafTitles(items: NavItem[]): string[] {
  return items.flatMap(item =>
    item.submenu ? leafTitles(item.submenu) : [item.title]
  );
}

beforeEach(() => {
  state.workspace = { id: "workspace-1" };
  state.push.mockClear();
});

describe("GlobalCommandPalette", () => {
  it("includes every sidebar destination and Profile", () => {
    const titles = palettePages.map(page => page.title);
    for (const title of leafTitles(navItems)) {
      expect(titles).toContain(title);
    }
    expect(titles).toContain("Profile");
    for (const title of [
      "Builds",
      "Registries",
      "Extensions",
      "Settings",
      "Profile",
    ]) {
      expect(titles).toContain(title);
    }
  });

  it("finds pages by title and common keywords", () => {
    state.workspace = undefined;
    render(<GlobalCommandPalette open onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");

    for (const [query, expected] of [
      ["builds", "Builds"],
      ["registry", "Registries"],
      ["plugins", "Extensions"],
      ["preferences", "Settings"],
      ["account", "Profile"],
    ]) {
      fireEvent.change(input, { target: { value: query } });
      expect(
        screen.getByRole("option", { name: expected })
      ).toBeInTheDocument();
    }
  });

  it("navigates with the same workspace scope as the sidebar", () => {
    const onOpenChange = vi.fn();
    render(<GlobalCommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");

    fireEvent.change(input, { target: { value: "builds" } });
    fireEvent.click(screen.getByRole("option", { name: "Builds" }));
    expect(state.push).toHaveBeenLastCalledWith(
      navHref(
        { href: "/dashboard/build", workspaceScoped: true },
        "workspace-1"
      )
    );

    fireEvent.change(input, { target: { value: "settings" } });
    fireEvent.click(screen.getByRole("option", { name: "Settings" }));
    expect(state.push).toHaveBeenLastCalledWith("/dashboard/settings");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
