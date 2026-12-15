import { expect, test } from "@playwright/test";

test("registers and edits a patient, searches the directory, and reviews status history", async ({
  page,
}) => {
  const membershipId = "111111111111111111111111";
  const id = "222222222222222222222222";
  const csrf = "p".repeat(43);
  const timestamp = "2026-12-10T12:00:00.000Z";
  let patient = {
    id,
    patientNumber: "PT-SYNTHETIC",
    fullName: "",
    birthDate: null,
    sex: null,
    phone: null,
    address: null,
    emergencyName: null,
    emergencyPhone: null,
    status: "ACTIVE",
    version: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const summary = () => ({
    id,
    patientNumber: patient.patientNumber,
    fullName: patient.fullName,
    status: patient.status,
  });
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "333333333333333333333333",
          name: "Synthetic clerk",
          email: "clerk@demo.example",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic Hospital" }],
        tenant: {
          membershipId,
          hospitalId: "444444444444444444444444",
          hospitalName: "Synthetic Hospital",
        },
        csrfToken: csrf,
        expiresAt: "2030-01-01T12:00:00.000Z",
        permissions: [
          "patients.view",
          "patients.profile.view",
          "patients.create",
          "patients.update",
          "patients.status.manage",
          "patients.history.view",
        ],
      },
    }),
  );
  await page.route("**/api/v1/tenant/patients**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (method !== "GET") expect(request.headers()["x-csrf-token"]).toBe(csrf);
    if (url.pathname.endsWith("/history")) {
      const items = [
        {
          id: "555555555555555555555555",
          event: "REGISTERED",
          fields: [],
          occurredAt: timestamp,
        },
      ];
      if (patient.status === "INACTIVE")
        items.unshift({
          id: "666666666666666666666666",
          event: "STATUS_CHANGED",
          fields: [],
          occurredAt: timestamp,
        });
      await route.fulfill({ json: { items, nextCursor: null } });
    } else if (url.pathname.endsWith("/status")) {
      const update = request.postDataJSON();
      expect(update.version).toBe(patient.version);
      patient = {
        ...patient,
        status: update.status,
        version: patient.version + 1,
      };
      await route.fulfill({ json: summary() });
    } else if (method === "PATCH") {
      const update = request.postDataJSON();
      expect(update.version).toBe(patient.version);
      patient = { ...patient, ...update, version: patient.version + 1 };
      await route.fulfill({ json: summary() });
    } else if (method === "POST") {
      expect(request.headers()["idempotency-key"]).toBeTruthy();
      const fields = request.postDataJSON();
      expect(fields.emergencyPhone).toBeNull();
      patient = { ...patient, ...fields };
      await route.fulfill({ status: 201, json: summary() });
    } else if (url.pathname.endsWith("/" + id)) {
      await route.fulfill({ json: patient });
    } else {
      const q = url.searchParams.get("q") ?? "";
      await route.fulfill({
        json: {
          items:
            patient.fullName &&
            patient.fullName.toLowerCase().includes(q.toLowerCase())
              ? [summary()]
              : [],
          nextCursor: null,
        },
      });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/patients");
  await expect(page.getByText("No matching patients")).toBeVisible();
  await page.getByRole("link", { name: "Register patient" }).click();
  await page.getByRole("button", { name: "Register patient" }).click();
  await expect(page.getByText("Enter the patient's full name.")).toBeVisible();
  await page
    .getByRole("textbox", { name: "Full name" })
    .fill("Jamie Synthetic");
  await page.getByLabel("Date of birth").fill("1990-01-01");
  await page
    .getByRole("textbox", { name: "Address" })
    .fill("Synthetic private address");
  await page.getByRole("button", { name: "Register patient" }).click();
  await expect(
    page.getByRole("heading", { name: "Jamie Synthetic" }),
  ).toBeVisible();
  await expect(
    page.getByText("Patient registered.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Edit patient" }).click();
  await page
    .getByRole("textbox", { name: "Address" })
    .fill("Updated synthetic address");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Updated synthetic address")).toBeVisible();
  await page.getByRole("button", { name: "Deactivate" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Deactivate" })
    .click();
  await expect(page.getByText("Status changed", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Patient directory" }).click();
  await page.getByRole("searchbox", { name: "Search patients" }).fill("Jamie");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("table")).toContainText("Jamie Synthetic");
  await expect(page.getByText("Updated synthetic address")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
