import { expect, test } from "@playwright/test";

test("posts a pharmacy sale and refreshes stock and ledger on mobile", async ({
  page,
}) => {
  const hospitalId = "111111111111111111111111";
  const membershipId = "222222222222222222222222";
  const batchId = "333333333333333333333333";
  const expiredId = "444444444444444444444444";
  const medicineId = "555555555555555555555555";
  const movementId = "666666666666666666666666";
  const csrfToken = "c".repeat(43);
  let available = 6;
  let posted = false;
  const stock = () => ({
    id: batchId,
    medicineId,
    medicineName: "Synthetic medicine",
    lot: "LOT-1",
    expiry: "2099-01-01",
    available,
    quarantined: 0,
    expired: false,
    active: true,
    prescriptionRequired: false,
  });
  const movement = {
    id: movementId,
    batchId,
    medicineId,
    medicineName: "Synthetic medicine",
    kind: "SALE",
    quantity: 4,
    availableDelta: -4,
    quarantineDelta: 0,
    availableAfter: 2,
    quarantinedAfter: 0,
    lot: "LOT-1",
    currency: "USD",
    unitPriceMinor: 250,
    createdAt: "2026-12-14T08:00:00.000Z",
    returned: 0,
  };
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "777777777777777777777777",
          name: "Synthetic pharmacist",
          email: "pharmacist@example.test",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic hospital" }],
        tenant: {
          hospitalId,
          membershipId,
          hospitalName: "Synthetic hospital",
        },
        permissions: ["inventory.view", "pharmacy.sell", "pharmacy.return"],
        csrfToken,
        expiresAt: "2030-01-01T00:00:00.000Z",
      },
    }),
  );
  await page.route("**/api/v1/tenant/pharmacy/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (url.pathname.endsWith("/batches")) {
      await route.fulfill({
        json: {
          items: [
            stock(),
            {
              ...stock(),
              id: expiredId,
              lot: "EXPIRED-LOT",
              expired: true,
              expiry: "2001-01-01",
            },
          ],
          nextCursor: null,
        },
      });
    } else if (url.pathname.endsWith("/sales")) {
      expect(request.headers()["x-csrf-token"]).toBe(csrfToken);
      expect(request.postDataJSON()).toEqual({
        key: expect.stringMatching(/^[a-f0-9]{24}$/),
        batchId,
        quantity: 4,
      });
      posted = true;
      available = 2;
      await route.fulfill({ status: 201, json: movement });
    } else if (url.pathname.endsWith("/movements")) {
      await route.fulfill({
        json: { items: posted ? [movement] : [], nextCursor: null },
      });
    } else {
      throw new Error("Unexpected pharmacy request");
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/pharmacy");
  const expired = page.getByRole("listitem").filter({ hasText: "EXPIRED-LOT" });
  await expect(expired.getByText("Expired", { exact: true })).toBeVisible();
  await expect(
    expired.getByRole("button", { name: "Record sale" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Record sale" }).click();
  await page.getByRole("spinbutton", { name: "Stock units sold" }).fill("4");
  await page.getByRole("button", { name: "Post sale" }).click();
  await expect(
    page.getByText("Sale posted to the stock ledger."),
  ).toBeVisible();
  await expect(page.getByText("Available 2 · Quarantined 0")).toBeVisible();
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sale · Synthetic medicine" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Record return" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
