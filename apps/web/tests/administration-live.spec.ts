import { expect, test } from "@playwright/test";

const live = process.env.MEDAXIS_ADMIN_SMOKE === "1";
test("persists live administration changes across reloads and hospital switches", async ({
  page,
}) => {
  test.skip(!live, "Requires the isolated administration API fixture");
  test.setTimeout(90_000);
  async function signIn(email: string) {
    await page.goto("/auth/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(/^Password/).fill("synthetic-admin-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/account$/);
  }
  await signIn("platform@admin-smoke.example");
  await page
    .getByRole("link", { name: "Open platform administration" })
    .click();
  const register = page.locator("section").filter({
    has: page.getByRole("heading", {
      name: "Register a hospital",
      exact: true,
    }),
  });
  const fields = [
    ["Hospital name", "Synthetic Browser Hospital"],
    ["Hospital code", "BROWSER-SMOKE"],
    ["Contact person", "Synthetic Operator"],
    ["Hospital email", "contact@browser-smoke.example"],
    ["Hospital phone", "+92 300 0000000"],
    ["Street address", "Synthetic Street"],
    ["City", "Synthetic City"],
    ["Initial administrator name", "Synthetic Admin"],
    ["Initial administrator email", "admin@browser-smoke.example"],
  ] as const;
  for (const [label, value] of fields)
    await register.getByLabel(label, { exact: true }).fill(value);
  await register
    .getByRole("button", { name: "Register hospital", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Synthetic Browser Hospital",
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Synthetic Browser Hospital",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await signIn("staff@admin-smoke.example");
  const selector = page.getByRole("combobox", { name: "Hospital membership" });
  await selector.selectOption({ label: "Synthetic Alpha" });
  await page.getByRole("button", { name: "Select hospital" }).click();
  await page
    .getByRole("link", { name: "Open hospital administration" })
    .click();
  await page.getByRole("link", { name: "Departments" }).click();
  await page
    .getByLabel("Department name", { exact: true })
    .fill("Synthetic Cardiology");
  await page.getByRole("button", { name: "Add department" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Department added." }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Synthetic Cardiology" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Hospital settings" }).click();
  await page.getByLabel("Time zone").selectOption("Asia/Karachi");
  await page.getByRole("button", { name: "Save hospital settings" }).click();
  await expect(
    page.getByText("Hospital settings saved.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Karachi");
  await page.getByRole("link", { name: "Back to account" }).click();
  await selector.selectOption({ label: "Synthetic Beta" });
  await page.getByRole("button", { name: "Select hospital" }).click();
  await page
    .getByRole("link", { name: "Open hospital administration" })
    .click();
  await page.getByRole("link", { name: "Departments" }).click();
  await expect(
    page.getByText("No matching records", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Synthetic Cardiology" }),
  ).toHaveCount(0);
});
