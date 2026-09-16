import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { SecretInput } from "../SecretInput";
import type { SecretFieldState } from "@/lib/notifications/channel-form";

function Harness({
  initial,
  allowRemove,
  onState,
}: {
  initial: SecretFieldState;
  allowRemove?: boolean;
  onState?: (state: SecretFieldState) => void;
}) {
  const [state, setState] = useState(initial);
  return (
    <SecretInput
      id="webhook-url"
      label="Webhook URL"
      placeholder="https://hooks.slack.com/..."
      required
      allowRemove={allowRemove}
      state={state}
      onChange={next => {
        setState(next);
        onState?.(next);
      }}
    />
  );
}

const configured: SecretFieldState = {
  value: "",
  configured: true,
  markedForRemoval: false,
};

const empty: SecretFieldState = {
  value: "",
  configured: false,
  markedForRemoval: false,
};

describe("SecretInput", () => {
  it("renders an editable input when nothing is stored", () => {
    render(<Harness initial={empty} />);

    expect(screen.getByLabelText(/Webhook URL/)).toHaveValue("");
    expect(
      screen.getByText("Webhook URL is not configured")
    ).toBeInTheDocument();
  });

  it("hides the input and announces the configured state", () => {
    render(<Harness initial={configured} />);

    expect(screen.queryByLabelText(/Webhook URL/)).not.toBeInTheDocument();
    expect(screen.getByText("Configured")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Webhook URL is configured. The stored value is never displayed."
      )
    ).toBeInTheDocument();
  });

  it("opens an empty input when replacing a stored secret", async () => {
    const user = userEvent.setup();
    render(<Harness initial={configured} />);

    await user.click(screen.getByRole("button", { name: "Replace" }));

    const input = screen.getByLabelText(/Webhook URL/);
    expect(input).toHaveValue("");
    expect(input).toHaveAttribute("type", "password");
  });

  it("reports the typed replacement to the parent", async () => {
    const user = userEvent.setup();
    const onState = vi.fn();
    render(<Harness initial={configured} onState={onState} />);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.type(screen.getByLabelText(/Webhook URL/), "new");

    expect(onState).toHaveBeenLastCalledWith({
      value: "new",
      configured: true,
      markedForRemoval: false,
    });
  });

  it("clears the typed value when the replacement is cancelled", async () => {
    const user = userEvent.setup();
    const onState = vi.fn();
    render(<Harness initial={configured} onState={onState} />);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.type(screen.getByLabelText(/Webhook URL/), "oops");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onState).toHaveBeenLastCalledWith({
      value: "",
      configured: true,
      markedForRemoval: false,
    });
    expect(screen.getByText("Configured")).toBeInTheDocument();
  });

  it("marks the secret for removal and allows undo", async () => {
    const user = userEvent.setup();
    render(<Harness initial={configured} allowRemove />);

    await user.click(screen.getByRole("button", { name: /Remove/ }));
    expect(
      screen.getByText("Webhook URL will be removed when you save")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Undo/ }));
    expect(screen.getByText("Configured")).toBeInTheDocument();
  });

  it("hides the remove control when removal is not allowed", () => {
    render(<Harness initial={configured} />);

    expect(
      screen.queryByRole("button", { name: /Remove/ })
    ).not.toBeInTheDocument();
  });
});
