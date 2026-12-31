import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TopBar } from "../TopBar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/notification/WorkspaceInboxBell", () => ({
  WorkspaceInboxBell: () => null,
}));

it("names the theme switcher and the help menu", () => {
  render(<TopBar />);

  expect(screen.getByRole("button", { name: "Change theme" })).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Help and support" })
  ).toBeVisible();
});
