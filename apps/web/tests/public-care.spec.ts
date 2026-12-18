import { expect, test } from "@playwright/test";

test("patients can select a service and retry a booking request on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const keys: string[] = [];
  await page.route("**/api/v1/public/booking", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({
        json: {
          hospitalName: "Synthetic Alpha",
          services: ["primary-care", "diagnostics"],
        },
      });
      return;
    }
    keys.push(request.headers()["idempotency-key"] ?? "");
    expect(request.postDataJSON()).toEqual({
      service: "diagnostics",
      name: "Synthetic Patient",
      email: "patient@example.test",
      phone: "+92215550100",
    });
    if (keys.length === 1) {
      await route.abort();
      return;
    }
    await route.fulfill({
      status: 202,
      json: { reference: "000000000000000000000001" },
    });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Find care and plan your next visit" }),
  ).toBeVisible();
  const photo = page.getByRole("img", {
    name: "Physician listening to a patient during a consultation",
  });
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole("heading", { name: "Rehabilitation" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Request Diagnostic services" }).click();
  await expect(page.getByLabel("Service", { exact: true })).toHaveValue(
    "diagnostics",
  );
  await page.getByLabel("Full name").fill("Synthetic Patient");
  await page.getByLabel("Email address").fill("patient@example.test");
  await page.getByLabel("Phone number").fill("+92 21 5550100");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Retry with the same details",
  );
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("status")).toContainText(
    "000000000000000000000001",
  );
  expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole("link", { name: "Staff sign in" }).first().click();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
});
