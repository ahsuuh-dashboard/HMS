import { expect, test } from "@playwright/test";

const membershipId = "111111111111111111111111";
const hospitalId = "222222222222222222222222";
const csrfToken = "c".repeat(43);
const time = "2026-12-15T09:00:00.000Z";
function session(permissions: string[], platform = false) {
  return {
    account: {
      id: "333333333333333333333333",
      name: "Synthetic staff",
      email: "staff@example.test",
      accountType: platform ? "PLATFORM_ADMIN" : "HOSPITAL_USER",
    },
    memberships: platform
      ? []
      : [{ membershipId, hospitalName: "Synthetic hospital" }],
    tenant: platform
      ? null
      : { membershipId, hospitalId, hospitalName: "Synthetic hospital" },
    permissions,
    csrfToken,
    expiresAt: "2030-01-01T00:00:00.000Z",
  };
}
test("opens all eight permission-scoped role landings", async ({ page }) => {
  test.setTimeout(90_000);
  const roles = [
    [
      "platform",
      "Super Admin",
      ["platform.reports.view", "platform.hospitals.view"],
      "/admin/platform",
    ],
    [
      "hospital",
      "Hospital Admin",
      ["workspace.view", "staff.manage"],
      "/admin/hospital/staff",
    ],
    ["doctor", "Doctor", ["medical_records.view"], "/clinical"],
    [
      "reception",
      "Receptionist",
      ["patients.create", "patients.view", "appointments.view"],
      "/patients",
    ],
    ["nurse", "Nurse", ["vitals.view"], ""],
    ["pharmacy", "Pharmacist", ["inventory.view"], "/pharmacy"],
    ["laboratory", "Lab Technician", ["lab.technician"], "/laboratory"],
    ["accounting", "Accountant", ["billing.view"], "/billing"],
  ] as const;
  let auth = session([]);
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: auth }),
  );
  await page.route("**/api/v1/*/overview", (route) =>
    route.fulfill({
      json: { metrics: [{ label: "Synthetic records", count: 3 }] },
    }),
  );
  await page.route("**/api/v1/tenant/care/queue", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  for (const [path, name, grants, expected] of roles) {
    auth = session([...grants], path === "platform");
    await page.goto("/workspace/" + path);
    await expect(
      page.getByRole("heading", { name: name + " workspace" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Role workspaces" })
        .getByRole("link"),
    ).toHaveCount(1);
    if (expected)
      await expect(
        page.locator('a[href="' + expected + '"]').last(),
      ).toBeVisible();
  }
  await page.goto("/workspace/nurse");
  await expect(
    page.getByRole("heading", { name: "Workspace access required" }),
  ).toBeVisible();
});

test("records an assigned nurse observation on mobile", async ({ page }) => {
  const visitId = "444444444444444444444444";
  const observation = {
    id: "555555555555555555555555",
    recordedAt: time,
    recorder: "Synthetic nurse",
    values: { pulseBpm: 71 },
  };
  let recorded = false;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: session(["vitals.view", "vitals.create"]) }),
  );
  await page.route("**/api/v1/tenant/care/**", async (route) => {
    const request = route.request();
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (request.url().endsWith("/queue")) {
      await route.fulfill({
        json: {
          items: [
            {
              id: visitId,
              patientName: "Synthetic patient",
              patientNumber: "PT-NURSE",
              startsAt: time,
            },
          ],
          nextCursor: null,
        },
      });
    } else if (request.method() === "POST") {
      expect(request.headers()["x-csrf-token"]).toBe(csrfToken);
      expect(request.postDataJSON()).toEqual({
        key: expect.stringMatching(/^[a-f0-9]{24}$/),
        pulseBpm: 71,
      });
      recorded = true;
      await route.fulfill({ status: 201, json: observation });
    } else {
      await route.fulfill({
        json: { items: recorded ? [observation] : [], nextCursor: null },
      });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/workspace/nurse");
  await page.getByRole("button", { name: "Open observations" }).click();
  await page.getByRole("spinbutton", { name: "Pulse (bpm)" }).fill("71");
  await page.getByRole("button", { name: "Record observations" }).click();
  await expect(
    page.getByText("Vital observations recorded.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("71 bpm", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
