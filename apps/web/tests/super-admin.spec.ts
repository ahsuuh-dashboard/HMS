import { expect, test } from "@playwright/test";

test("shows the platform overview and keeps the demo independent of backend calls", async ({
  page,
}, testInfo) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/"))
      apiRequests.push(request.url());
  });
  await page.goto("/platform");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Synthetic demo")).toBeVisible();
  await expect(page.getByLabel("Platform metrics")).toContainText("15");
  await expect(page.getByLabel("Platform metrics")).toContainText(
    "Patients across hospitals",
  );
  await expect(
    page.getByRole("heading", { name: "New hospital registrations" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Recent platform activity" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: "Recently registered hospitals" })
      .getByRole("row"),
  ).toHaveCount(5);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: testInfo.outputPath("platform-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "View directory" }).click();
  await expect(
    page.getByRole("heading", { name: "Hospitals", exact: true }),
  ).toBeVisible();
  expect(apiRequests).toEqual([]);
});

test("sorts, paginates, and combines directory filters", async ({ page }) => {
  await page.goto("/platform/hospitals");
  const table = page.getByRole("table", { name: "Hospital directory" });
  await expect(table.getByRole("row")).toHaveCount(9);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("9–15 of 15 results")).toBeVisible();
  await page.getByRole("button", { name: "Hospital", exact: true }).click();
  await expect(
    table.getByRole("columnheader", { name: "Hospital" }),
  ).toHaveAttribute("aria-sort", "ascending");
  await expect(table.getByRole("row").nth(1)).toContainText(
    "Brightwater Clinic",
  );
  await page
    .getByRole("combobox", { name: "Hospital status" })
    .selectOption("Suspended");
  await page
    .getByRole("combobox", { name: "Subscription plan" })
    .selectOption("essential");
  await expect(table.getByRole("row")).toHaveCount(3);
  await page
    .getByRole("searchbox", { name: "Search hospitals" })
    .fill("stonebridge");
  await expect(table.getByRole("row")).toHaveCount(2);
  await page
    .getByRole("searchbox", { name: "Search hospitals" })
    .fill("no matching city");
  await expect(page.getByText("No matching hospitals")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(table.getByRole("row")).toHaveCount(9);
});

test("requires confirmation for changes and reflects them in the audit log", async ({
  page,
}) => {
  await page.goto("/platform/hospitals");
  const hospital = "Cedar Valley Hospital";
  await page.getByRole("button", { name: "Suspend " + hospital }).click();
  const suspend = page.getByRole("alertdialog", {
    name: "Suspend " + hospital + "?",
  });
  await expect(suspend.getByRole("button", { name: "Cancel" })).toBeFocused();
  await suspend.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Suspend " + hospital }).click();
  await suspend.getByRole("button", { name: "Suspend demo hospital" }).click();
  const row = page.getByRole("row").filter({ hasText: hospital });
  await expect(row).toContainText("Suspended");
  await row.getByRole("link", { name: hospital }).click();
  await expect(page.getByRole("heading", { name: hospital })).toBeVisible();
  await page.getByRole("button", { name: "Activate " + hospital }).click();
  await page.getByRole("button", { name: "Activate demo hospital" }).click();
  await expect(
    page.getByRole("button", { name: "Suspend " + hospital }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Global audit logs" }).click();
  const log = page.getByRole("table", { name: "Platform activity" });
  await expect(
    log.getByRole("row").filter({ hasText: "Hospital activated" }),
  ).toContainText(hospital);
  await expect(
    log
      .getByRole("row")
      .filter({ hasText: "Hospital suspended" })
      .filter({ hasText: hospital }),
  ).toHaveCount(1);
});

test("validates registration and keeps added hospitals in the demo session only", async ({
  page,
}) => {
  await page.goto("/platform/hospitals/new");
  const submit = page.getByRole("button", { name: "Add demo hospital" });
  await submit.click();
  await expect(
    page.getByRole("textbox", { name: "Hospital name" }),
  ).toBeFocused();
  await expect(page.getByText("Hospital name is required.")).toBeVisible();

  const inputs: readonly [string, string][] = [
    ["Hospital name", "Aspen Crossing Clinic"],
    ["Hospital code", "cvh-01"],
    ["Street address", "11 Sample Avenue"],
    ["City", "Aspen Crossing"],
    ["Contact person", "Parker Doe"],
    ["Hospital email", "contact@aspen.example"],
    ["Phone", "+1 202 555 0116"],
    ["Administrator name", "Riley Doe"],
    ["Administrator email", "admin@aspen.example"],
  ];
  for (const [label, value] of inputs) {
    await page.getByRole("textbox", { name: label, exact: true }).fill(value);
  }
  await page
    .getByRole("combobox", { name: "Subscription plan" })
    .selectOption("professional");
  await submit.click();
  await expect(
    page.getByText("This hospital code is already used in the demo."),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Hospital code" }).fill("acc-16");
  await submit.click();
  await expect(
    page.getByRole("heading", { name: "Aspen Crossing Clinic" }),
  ).toBeVisible();
  await expect(page.getByText("ACC-16", { exact: true })).toBeVisible();
  await expect(page.getByText("admin@aspen.example")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("link", { name: "Hospitals" })
    .click();
  await expect(
    page.getByRole("link", { name: "Aspen Crossing Clinic" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Aspen Crossing Clinic" }),
  ).toHaveCount(0);
});

test("opens plans, users, and settings and applies local preferences", async ({
  page,
}) => {
  await page.goto("/platform/plans");
  await expect(
    page.getByRole("heading", { name: "Professional" }),
  ).toBeVisible();
  await page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Professional" }) })
    .getByRole("link", { name: /hospitals assigned/ })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Subscription plan" }),
  ).toHaveValue("professional");
  await page.getByRole("link", { name: "Platform users" }).click();
  await page
    .getByRole("combobox", { name: "User status" })
    .selectOption("Invited");
  await expect(
    page
      .getByRole("table", { name: "Platform user directory" })
      .getByRole("row"),
  ).toHaveCount(2);
  await page.getByRole("link", { name: "Platform settings" }).click();
  await page
    .getByRole("textbox", { name: "Platform name" })
    .fill("MedAxis Sandbox");
  await page
    .getByRole("combobox", { name: "Display time zone" })
    .selectOption("Asia/Karachi");
  await page.getByRole("button", { name: "Apply demo settings" }).click();
  await expect(page.getByText("MedAxis Sandbox · Super Admin")).toBeVisible();
  await page.getByRole("link", { name: "Global audit logs" }).click();
  await expect(page.getByText(/Times shown in Asia\/Karachi/)).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Platform activity" }),
  ).toContainText("Settings updated");
});

test("keeps overview and directory usable at narrow widths", async ({
  page,
}, testInfo) => {
  await page.goto("/platform");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  const menu = page.getByRole("dialog", { name: "Navigation" });
  await menu.getByRole("link", { name: "Hospitals" }).click();
  await expect(menu).toHaveCount(0);
  await expect(
    page.getByRole("table", { name: "Hospital directory" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.screenshot({
    path: testInfo.outputPath("platform-mobile.png"),
    fullPage: true,
  });
});
