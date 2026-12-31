import { existsSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NavigationSidebar } from "../NavigationSidebar";

describe("NavigationSidebar", () => {
  it("shows a neutral unchecked status instead of an operational claim", () => {
    render(<NavigationSidebar />);

    expect(screen.getByText("Status not checked")).toBeTruthy();
    expect(screen.queryByText("All systems operational")).toBeNull();
  });

  it("only links to pages that exist", () => {
    render(<NavigationSidebar />);
    for (const menu of screen.getAllByRole("button", { expanded: false })) {
      fireEvent.click(menu);
    }
    expect(screen.queryAllByRole("button", { expanded: false })).toEqual([]);

    const paths = screen
      .getAllByRole("link")
      .map(link => link.getAttribute("href")!.split("?")[0]);
    expect(paths).toContain("/dashboard/workflow/new");

    // A dynamic route such as workflow/[id] would accept any link, so each
    // one needs a page file of its own.
    const missing = paths.filter(
      href => !existsSync(path.join(process.cwd(), "app", href, "page.tsx"))
    );
    expect(missing).toEqual([]);
  });
});
