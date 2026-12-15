import { expect, test } from "@playwright/test";

const membershipId = "000000000000000000000008";
const distinctCsrf = (letter: string) => letter.repeat(43);

test("accepts a staff invitation using an existing account password", async ({
  page,
}) => {
  const token = distinctCsrf("s");
  await page.route("**/api/v1/auth/staff-invitations/accept", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      password: "existing",
    });
    await route.fulfill({ status: 204 });
  });
  await page.goto("/auth/accept-staff-invitation#token=" + token);
  await expect(page).toHaveURL(/\/auth\/accept-staff-invitation$/);
  await page.getByLabel(/^Password/).fill("existing");
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Hospital membership activated.",
  );
});

test("accepts a hospital invitation and removes the token from the address", async ({
  page,
}) => {
  const token = distinctCsrf("i");
  await page.route("**/api/v1/auth/invitations/accept", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      password: "invited-synthetic-password",
    });
    await route.fulfill({ status: 204 });
  });
  await page.goto("/auth/accept-invitation#token=" + token);
  await expect(page).toHaveURL(/\/auth\/accept-invitation$/);
  await page.getByLabel("New password").fill("invited-synthetic-password");
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page.getByRole("status")).toContainText("Account activated.");
});

test("signs in, selects a hospital, rotates the session, and signs out", async ({
  page,
}) => {
  const baseSession = {
    account: {
      id: "000000000000000000000007",
      name: "Synthetic Operator",
      email: "operator@demo.example",
      accountType: "HOSPITAL_USER",
    },
    memberships: [{ membershipId, hospitalName: "Synthetic Hospital" }],
    expiresAt: "2030-01-01T12:00:00.000Z",
    permissions: [],
  };
  let signedIn = false;
  let selected = false;
  let csrf = distinctCsrf("a");
  const calls: string[] = [];
  await page.route("**/api/v1/auth/**", async (route) => {
    const request = route.request();
    const action = new URL(request.url()).pathname.split("/").at(-1)!;
    calls.push(action);
    if (request.method() === "POST")
      expect(request.headers()["x-medaxis-request"]).toBe("1");
    if (action === "login") {
      expect(request.postDataJSON()).toEqual({
        email: "operator@demo.example",
        password: "synthetic-password",
      });
      signedIn = true;
    }
    if (action === "membership" || action === "rotate" || action === "logout") {
      expect(request.headers()["x-csrf-token"]).toBe(csrf);
      if (action === "membership") {
        expect(request.postDataJSON()).toEqual({ membershipId });
        selected = true;
        csrf = distinctCsrf("b");
      }
      if (action === "rotate") csrf = distinctCsrf("c");
      if (action === "logout") {
        signedIn = false;
        await route.fulfill({ status: 204 });
        return;
      }
    }
    if (!signedIn) {
      await route.fulfill({
        status: 401,
        json: {
          code: "SESSION_REQUIRED",
          message: "Sign in to continue.",
          requestId: "test",
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        ...baseSession,
        csrfToken: csrf,
        tenant: selected
          ? {
              hospitalId: "000000000000000000000009",
              membershipId,
              hospitalName: "Synthetic Hospital",
            }
          : null,
      },
    });
  });
  await page.goto("/auth/sign-in");
  await page.getByLabel(/^Email/).fill("operator@demo.example");
  await page.getByLabel(/^Password/).fill("synthetic-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Synthetic Operator" }),
  ).toBeVisible();
  await expect(
    page.getByText("Select an active hospital to continue."),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Hospital membership" })
    .selectOption(membershipId);
  await page.getByRole("button", { name: "Select hospital" }).click();
  await expect(
    page.getByText("Active hospital: Synthetic Hospital"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Rotate session" }).click();
  await expect.poll(() => calls.includes("rotate")).toBe(true);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
  await page.goto("/auth/account");
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
});

test("requests a reset and removes the reset fragment before submitting the password", async ({
  page,
}) => {
  const token = distinctCsrf("t");
  await page.route("**/api/v1/auth/password-reset", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      email: "operator@demo.example",
    });
    await route.fulfill({ status: 202 });
  });
  await page.route("**/api/v1/auth/password-reset/complete", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      password: "new-synthetic-password",
    });
    await route.fulfill({ status: 204 });
  });
  await page.goto("/auth/forgot-password");
  await page.getByLabel("Account email").fill("operator@demo.example");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText(
    "If an eligible account",
  );
  await page.goto("/auth/reset#token=" + token);
  await expect(page).toHaveURL(/\/auth\/reset$/);
  await page.getByLabel("New password").fill("new-synthetic-password");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("status")).toContainText("Password updated.");
});
