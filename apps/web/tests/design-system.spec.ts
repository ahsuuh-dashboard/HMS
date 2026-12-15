import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/design-system");
});

test("filters and sorts valid results and paginates the full list", async ({
  page,
}) => {
  const table = page.getByRole("table", { name: "Sample hospitals" });
  await expect(table.getByRole("row")).toHaveCount(6);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("6–8 of 8 results")).toBeVisible();
  await expect(table.getByText("Elmwood General Hospital")).toBeVisible();
  await page.getByRole("button", { name: "Hospital", exact: true }).click();
  await expect(
    table.getByRole("columnheader", { name: "Hospital" }),
  ).toHaveAttribute("aria-sort", "ascending");
  await expect(table.getByRole("row").nth(1)).toContainText(
    "Cedar Valley Hospital",
  );
  await page
    .getByRole("combobox", { name: "Filter by status" })
    .selectOption("Invited");
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page
    .getByRole("searchbox", { name: "Search hospitals" })
    .fill("nothing matches");
  await expect(page.getByText("No matching hospitals")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(table.getByRole("row")).toHaveCount(6);
});

test("associates form errors with inputs and restores default field values", async ({
  page,
}) => {
  const field = page.getByRole("textbox", { name: "Department name" });
  await page.getByRole("button", { name: "Validate form" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription("Enter a department name.");
  await field.fill("General medicine");
  await page.getByLabel("Effective date").fill("2026-12-11");
  await page
    .getByRole("combobox", { name: "Care setting" })
    .selectOption("inpatient");
  await page.getByRole("button", { name: "Validate form" }).click();
  await expect(
    page.getByText("Validation passed", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(field).toHaveValue("");
  await expect(page.getByLabel("Effective date")).toHaveValue("");
  await expect(
    page.getByRole("combobox", { name: "Care setting" }),
  ).toHaveValue("outpatient");
});

test("traps dialog focus, restores the trigger, and confirms only on action", async ({
  page,
}) => {
  const trigger = page.getByRole("button", { name: "Open confirmation" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const alert = page.getByRole("alertdialog", {
    name: "Confirm preview action?",
  });
  const cancel = alert.getByRole("button", { name: "Cancel" });
  const confirm = alert.getByRole("button", { name: "Confirm", exact: true });
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(
    page.getByText("Preview action confirmed", { exact: true }),
  ).toHaveCount(0);
  await trigger.click();
  await confirm.click();
  await expect(
    page.getByText("Preview action confirmed", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await expect(
    page.getByRole("button", { name: "Dismiss notification" }),
  ).toHaveCount(0);

  const details = page.getByRole("button", {
    name: "View Cedar Valley Hospital",
  });
  await details.click();
  await expect(
    page.getByRole("dialog", { name: "Cedar Valley Hospital" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeFocused();
});

test("shows feedback states and keeps disabled and loading buttons unavailable", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Loading", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(
    "Loading sample records",
  );
  await page.getByRole("button", { name: "Error", exact: true }).click();
  await expect(page.getByText("Records could not be loaded")).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No records to display")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Disabled action" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Loading action" }),
  ).toBeDisabled();
});

test("works at desktop, tablet, and mobile widths", async ({
  page,
}, testInfo) => {
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.evaluate(() => document.fonts.ready);
    await expect(
      page.getByRole("heading", { name: "Design system preview" }),
    ).toBeVisible();
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      overflow: Array.from(document.querySelectorAll("body *"))
        .filter((element) => {
          const right = element.getBoundingClientRect().right;
          return right > window.innerWidth && !element.closest("table");
        })
        .map((element) => element.outerHTML.slice(0, 180)),
    }));
    expect(layout.width, layout.overflow.join("\n")).toBe(width);
    await page.screenshot({
      path: testInfo.outputPath("preview-" + width + ".png"),
      fullPage: true,
      animations: "disabled",
    });
  }

  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.focus();
  await page.keyboard.press("Enter");
  const navigation = page.getByRole("dialog", { name: "Navigation" });
  await navigation.getByRole("link", { name: "Form controls" }).click();
  await expect(navigation).toHaveCount(0);
  await expect(page).toHaveURL(/#forms$/);
});
