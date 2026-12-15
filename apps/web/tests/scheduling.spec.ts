import { expect, test } from "@playwright/test";

test("books an available slot and records check-in from the mobile scheduling workspace", async ({
  page,
}) => {
  const hospitalId = "555555555555555555555554";
  const membershipId = "555555555555555555555555";
  const doctorId = "111111111111111111111111";
  const patientId = "222222222222222222222222";
  const departmentId = "333333333333333333333333";
  const appointmentId = "444444444444444444444444";
  const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const startsAt = date + "T05:00:00.000Z";
  const csrfToken = "s".repeat(43);
  const doctor = {
    id: doctorId,
    staffId: "666666666666666666666666",
    name: "Dr Synthetic",
    specialization: "General medicine",
    qualifications: ["Synthetic qualification"],
    departmentId,
    departmentName: "Consultations",
    employeeStatus: "ACTIVE",
    hours: [],
  };
  let row = {
    id: appointmentId,
    doctorId,
    patientId,
    departmentId,
    doctorName: doctor.name,
    patientNumber: "PT-SYNTHETIC",
    departmentName: "Consultations",
    startsAt,
    durationMinutes: 30,
    status: "SCHEDULED",
    version: 0,
  };
  let booked = false;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "777777777777777777777777",
          name: "Synthetic scheduler",
          email: "scheduler@demo.example",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic hospital" }],
        tenant: {
          hospitalId,
          membershipId,
          hospitalName: "Synthetic hospital",
        },
        permissions: [
          "doctors.view",
          "doctors.manage",
          "appointments.view",
          "appointments.create",
          "appointments.manage",
          "patients.view",
        ],
        csrfToken,
        expiresAt: "2030-01-01T12:00:00.000Z",
      },
    }),
  );
  await page.route("**/api/v1/tenant/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    expect(req.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (req.method() === "POST")
      expect(req.headers()["x-csrf-token"]).toBe(csrfToken);
    if (url.pathname.endsWith("/patients")) {
      expect(url.searchParams.get("q")).toBe("Jamie");
      await route.fulfill({
        json: {
          items: [
            {
              id: patientId,
              patientNumber: "PT-SYNTHETIC",
              fullName: "Jamie Synthetic",
              status: "ACTIVE",
            },
          ],
          nextCursor: null,
        },
      });
    } else if (url.pathname.endsWith("/doctors")) {
      await route.fulfill({ json: { items: [doctor], nextCursor: null } });
    } else if (url.pathname.endsWith("/availability")) {
      await route.fulfill({
        json: { timeZone: "Asia/Karachi", starts: [startsAt] },
      });
    } else if (url.pathname.endsWith("/doctors/" + doctorId)) {
      await route.fulfill({ json: doctor });
    } else if (
      url.pathname.endsWith("/appointments") &&
      req.method() === "POST"
    ) {
      expect(req.headers()["idempotency-key"]).toBeTruthy();
      expect(req.postDataJSON()).toEqual({
        doctorId,
        patientId,
        departmentId,
        startsAt,
        durationMinutes: 30,
      });
      booked = true;
      await route.fulfill({ status: 201, json: row });
    } else if (url.pathname.endsWith("/appointments")) {
      await route.fulfill({
        json: { items: booked ? [row] : [], nextCursor: null },
      });
    } else if (url.pathname.endsWith("/transitions")) {
      const { status, version } = req.postDataJSON();
      expect(version).toBe(row.version);
      row = { ...row, status, version: version + 1 };
      await route.fulfill({ json: row });
    } else if (url.pathname.endsWith("/history")) {
      await route.fulfill({
        json: {
          items: [
            {
              id: "888888888888888888888888",
              event: row.version ? "STATUS_CHANGED" : "BOOKED",
              status: row.status,
              startsAt,
              occurredAt: startsAt,
            },
          ],
          nextCursor: null,
        },
      });
    } else {
      await route.fulfill({ json: row });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/scheduling");
  await expect(
    page.getByRole("heading", { name: "Appointments" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Book appointment" }).click();
  await page.getByRole("searchbox", { name: "Find patient" }).fill("Jamie");
  await page.getByRole("button", { name: "Find patient" }).click();
  await page.getByRole("combobox", { name: "Patient" }).selectOption(patientId);
  await page
    .getByRole("combobox", { name: "Doctor", exact: true })
    .selectOption(doctorId);
  await page.getByLabel("Booking date (UTC)").fill(date);
  await page
    .getByRole("combobox", { name: "Available start time" })
    .selectOption(startsAt);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(
    page.getByRole("heading", { name: "Appointment details" }),
  ).toBeVisible();
  await expect(
    page.getByText("Appointment booked.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Checked in" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Update status" })
    .click();
  await expect(
    page.getByText("Status changed · Checked in", { exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
