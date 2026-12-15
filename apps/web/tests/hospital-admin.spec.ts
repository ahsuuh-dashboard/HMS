import { expect, test } from "@playwright/test";

test("opens the hospital dashboard and every module without platform navigation or API requests", async ({
  page,
}, testInfo) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/"))
      apiRequests.push(request.url());
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/hospital");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Synthetic demo")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Today’s appointment queue" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: /Super Admin|Platform users|Global audit logs/,
    }),
  ).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: testInfo.outputPath("hospital-desktop.png"),
    fullPage: true,
  });
  const navigation = page.getByRole("navigation", {
    name: "Workspace navigation",
  });
  for (const title of [
    "Staff management",
    "Roles and permissions",
    "Departments",
    "Doctors",
    "Patients",
    "Appointments",
    "Medical records",
    "Laboratory",
    "Pharmacy",
    "Inventory",
    "Billing",
    "Reports",
    "Hospital settings",
  ]) {
    await navigation.getByRole("link", { name: title, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: title, exact: true, level: 1 }),
    ).toBeVisible();
    if (title !== "Hospital settings")
      await expect(
        page.getByRole("table", { name: title + " records" }),
      ).toBeVisible();
  }
  expect(apiRequests).toEqual([]);
});

test("uses the selected profile for navigation, route access, and actions", async ({
  page,
}) => {
  await page.goto("/hospital/billing");
  await expect(
    page.getByRole("heading", { name: "Billing", level: 1 }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Demo profile" })
    .selectOption("frontDesk");
  await expect(
    page.getByRole("heading", { name: "Access unavailable" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  const navigation = page.getByRole("navigation", {
    name: "Workspace navigation",
  });
  await expect(navigation.getByRole("link", { name: "Billing" })).toHaveCount(
    0,
  );
  await expect(
    navigation.getByRole("link", { name: "Medical records" }),
  ).toHaveCount(0);
  await navigation.getByRole("link", { name: "Appointments" }).click();
  await expect(
    page.getByRole("button", { name: "Draft appointment" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Demo profile" })
    .selectOption("operations");
  await expect(
    page.getByRole("button", { name: "Draft appointment" }),
  ).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "Billing" })).toBeVisible();
});

test("filters and paginates records and restores loading, empty and error previews", async ({
  page,
}) => {
  await page.goto("/hospital/staff");
  const table = page.getByRole("table", { name: "Staff management records" });
  await expect(table.getByRole("row")).toHaveCount(6);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("6–6 of 6 results")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Record status" })
    .selectOption("Invited");
  await expect(table.getByRole("row")).toHaveCount(2);
  await page.getByRole("button", { name: "View Skyler Chen" }).click();
  const drawer = page.getByRole("dialog", { name: "Skyler Chen" });
  await expect(drawer).toContainText("skyler@cedar.example");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "View Skyler Chen" }),
  ).toBeFocused();
  await page
    .getByRole("searchbox", { name: "Search staff management" })
    .fill("none matches");
  await expect(page.getByText("No matching records")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(table).toBeVisible();
  const state = page.getByRole("combobox", { name: "Sample data state" });
  await state.selectOption("loading");
  await expect(page.getByRole("status")).toContainText(
    "Loading sample records",
  );
  await state.selectOption("empty");
  await expect(page.getByText("No sample records")).toBeVisible();
  await state.selectOption("error");
  await expect(page.getByText("Sample records unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Retry sample load" }).click();
  await expect(table).toBeVisible();
});

test("validates staff input and stores a local draft until refresh", async ({
  page,
}) => {
  await page.goto("/hospital/staff");
  await page.getByRole("button", { name: "Add staff member" }).click();
  const drawer = page.getByRole("dialog", { name: "Add sample staff member" });
  await drawer.getByRole("button", { name: "Add demo draft" }).click();
  await expect(
    drawer.getByRole("textbox", { name: "Staff member" }),
  ).toBeFocused();
  await drawer
    .getByRole("textbox", { name: "Staff member" })
    .fill("Jamie Harper");
  await drawer
    .getByRole("textbox", { name: "Department" })
    .fill("Outpatient care");
  const email = drawer.getByRole("textbox", { name: "Work email" });
  await email.fill("bad-email");
  await drawer.getByRole("button", { name: "Add demo draft" }).click();
  await expect(drawer.getByText("Enter a valid work email.")).toBeVisible();
  await email.fill("jamie@cedar.example");
  await drawer.getByRole("button", { name: "Add demo draft" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Jamie Harper" }),
  ).toContainText("Draft");
  await expect(
    page.getByText("Demo draft added", { exact: true }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText("Jamie Harper")).toHaveCount(0);
});

test("creates an appointment draft from sample patients and doctors and applies hospital settings", async ({
  page,
}) => {
  await page.goto("/hospital/appointments");
  await page
    .getByRole("combobox", { name: "Demo profile" })
    .selectOption("frontDesk");
  await page.getByRole("button", { name: "Draft appointment" }).click();
  const drawer = page.getByRole("dialog", { name: "Draft sample appointment" });
  await drawer
    .getByRole("combobox", { name: "Patient" })
    .selectOption("Jamie Rivera");
  await drawer
    .getByRole("combobox", { name: "Doctor" })
    .selectOption("Dr. Noor Rowan");
  await drawer.getByLabel("Scheduled for").fill("2026-12-11T14:30");
  await drawer.getByRole("button", { name: "Add demo draft" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "APT-D01" }),
  ).toContainText("Draft");
  await page
    .getByRole("combobox", { name: "Demo profile" })
    .selectOption("operations");
  await page.getByRole("link", { name: "Hospital settings" }).click();
  await page
    .getByRole("textbox", { name: "Hospital name" })
    .fill("Cedar Valley Demo");
  await page
    .getByRole("combobox", { name: "Hospital time zone" })
    .selectOption("UTC");
  await page.getByRole("button", { name: "Apply demo settings" }).click();
  await expect(page.getByRole("banner")).toContainText("Cedar Valley Demo");
  await expect(page.getByText("· UTC", { exact: true })).toBeVisible();
});

test("fits tablet and mobile and navigates through the drawer", async ({
  page,
}, testInfo) => {
  await page.goto("/hospital");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  const menu = page.getByRole("dialog", { name: "Navigation" });
  await menu.getByRole("link", { name: "Inventory" }).click();
  await expect(menu).toHaveCount(0);
  await expect(
    page.getByRole("table", { name: "Inventory records" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.screenshot({
    path: testInfo.outputPath("hospital-mobile.png"),
    fullPage: true,
  });
});
