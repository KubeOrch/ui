import { expect, it } from "vitest";
import { getErrorMessage } from "@/lib/utils/errorHandling";
it("explains a rejected quota operation using fixed text without echoing response details", () => {
  const error = Object.assign(new Error("failed"), {
    response: {
      status: 409,
      data: {
        code: "workspace_quota_exceeded",
        detail: "PRIVATE_USAGE_PASSWORD",
      },
    },
  });
  expect(getErrorMessage(error)).toContain("This operation was not accepted");
  expect(getErrorMessage(error)).toContain("Settings");
  expect(getErrorMessage(error)).not.toContain("PRIVATE_USAGE");
});
