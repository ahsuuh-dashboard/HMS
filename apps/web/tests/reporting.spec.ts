import { expect, test } from "@playwright/test";

test("filters a hospital report, downloads CSV, and marks an alert read on mobile", async ({
  page,
}) => {
  const membershipId = "111111111111111111111111";
  const notificationId = "222222222222222222222222";
  const hospitalId = "333333333333333333333333";
  const csrfToken = "c".repeat(43);
  const time = "2026-12-15T08:00:00.000Z";
  let read = false;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "444444444444444444444444",
          name: "Synthetic Analyst",
          email: "analyst@example.test",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic hospital" }],
        tenant: {
          membershipId,
          hospitalId,
          hospitalName: "Synthetic hospital",
        },
        permissions: ["reports.view", "reports.export"],
        csrfToken,
        expiresAt: "2030-01-01T00:00:00.000Z",
      },
    }),
  );
  await page.route("**/api/v1/tenant/reports/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    const from = url.searchParams.get("from") ?? "2026-12-09";
    const to = url.searchParams.get("to") ?? "2026-12-15";
    if (url.pathname.endsWith("export.csv")) {
      expect(from).toBe("2026-12-14");
      expect(to).toBe("2026-12-14");
      await route.fulfill({
        contentType: "text/csv",
        body: "Business date,Registrations\r\n2026-12-14,7\r\n",
      });
    } else {
      await route.fulfill({
        json: {
          title: "Daily patient registrations",
          from,
          to,
          timeZone: "Asia/Karachi",
          columns: ["Business date", "Registrations"],
          rows: [[from, from === to ? 7 : 12]],
        },
      });
    }
  });
  await page.route("**/api/v1/tenant/notifications**", async (route) => {
    const request = route.request();
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (request.method() === "PATCH") {
      expect(request.url()).toContain(notificationId);
      expect(request.headers()["x-csrf-token"]).toBe(csrfToken);
      read = true;
      await route.fulfill({ status: 204 });
    } else {
      await route.fulfill({
        json: {
          items: [
            {
              id: notificationId,
              kind: "LOW_STOCK",
              message: "Synthetic stock alert",
              hospitalName: "Synthetic hospital",
              createdAt: time,
              readAt: read ? time : null,
            },
          ],
          nextCursor: null,
        },
      });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/reports");
  await expect(
    page.getByRole("cell", { name: "12", exact: true }),
  ).toBeVisible();
  await page.getByLabel("From business date").fill("2026-12-14");
  await page.getByLabel("To business date").fill("2026-12-14");
  await page.getByRole("button", { name: "Apply dates" }).click();
  await expect(
    page.getByRole("cell", { name: "7", exact: true }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toBe(
    "medaxis-registrations.csv",
  );
  await page.getByRole("link", { name: "Notifications", exact: true }).click();
  await expect(page.getByText("Synthetic stock alert")).toBeVisible();
  await page.getByRole("button", { name: "Mark as read" }).click();
  await expect(page.getByRole("button", { name: "Mark as read" })).toHaveCount(
    0,
  );
  await expect(page.getByText(/ · Read$/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
