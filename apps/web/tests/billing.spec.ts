import { expect, test } from "@playwright/test";

test("records a partial payment and opens its printable receipt on mobile", async ({
  page,
}) => {
  const membershipId = "111111111111111111111111";
  const invoiceId = "222222222222222222222222";
  const paymentId = "333333333333333333333333";
  const csrfToken = "c".repeat(43);
  const time = "2026-12-15T08:00:00.000Z";
  let paid = 0;
  const invoice = () => ({
    id: invoiceId,
    patientId: "444444444444444444444444",
    patientName: "Synthetic patient",
    patientNumber: "PT-SYNTH",
    currency: "USD",
    createdAt: time,
    subtotalMinor: 1000,
    discountMinor: 0,
    totalMinor: 1000,
    paidMinor: paid,
    balanceMinor: 1000 - paid,
    lines: [
      {
        kind: "CONSULTATION",
        sourceId: "555555555555555555555555",
        description: "Consultation",
        amountMinor: 1000,
      },
    ],
  });
  const payment = {
    id: paymentId,
    invoiceId,
    method: "CASH",
    amountMinor: 400,
    refundedMinor: 0,
    reference: "Synthetic payment",
    createdAt: time,
  };
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "666666666666666666666666",
          name: "Synthetic cashier",
          email: "cashier@example.test",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic hospital" }],
        tenant: {
          hospitalId: "777777777777777777777777",
          membershipId,
          hospitalName: "Synthetic hospital",
        },
        permissions: ["billing.view", "billing.manage"],
        csrfToken,
        expiresAt: "2030-01-01T00:00:00.000Z",
      },
    }),
  );
  await page.route("**/api/v1/tenant/billing/**", async (route) => {
    const request = route.request();
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (request.method() === "POST") {
      expect(request.headers()["x-csrf-token"]).toBe(csrfToken);
      expect(request.postDataJSON()).toEqual({
        key: expect.stringMatching(/^[a-f0-9]{24}$/),
        amountMinor: 400,
        method: "CASH",
        reference: "",
      });
      paid = 400;
      await route.fulfill({ status: 201, json: payment });
    } else if (new URL(request.url()).pathname.endsWith("/receipt")) {
      await route.fulfill({
        json: {
          invoice: invoice(),
          payment,
          hospitalName: "Synthetic hospital",
        },
      });
    } else {
      await route.fulfill({
        json: {
          invoice: invoice(),
          payments: paid ? [payment] : [],
          refunds: [],
          paymentNext: null,
          refundNext: null,
        },
      });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/billing/invoices/" + invoiceId);
  await page
    .getByRole("spinbutton", { name: "Amount in USD minor units" })
    .fill("400");
  await page.getByLabel("Payment method").selectOption("CASH");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(
    page.getByText("Payment recorded.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Open receipt" }).click();
  await expect(
    page.getByRole("heading", { name: "Payment receipt" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print receipt" }),
  ).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("button", { name: "Print receipt" }),
  ).toBeHidden();
  await expect(
    page.getByText("Synthetic patient", { exact: false }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
