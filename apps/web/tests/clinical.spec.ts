import { expect, test } from "@playwright/test";

test("opens an assigned clinical visit, signs a note, and shows a print-friendly prescription", async ({
  page,
}) => {
  const id = "111111111111111111111111",
    appointmentId = "222222222222222222222222",
    patientId = "333333333333333333333333";
  const membershipId = "444444444444444444444444",
    hospitalId = "555555555555555555555555";
  const noteId = "666666666666666666666666",
    rxId = "777777777777777777777777",
    csrfToken = "c".repeat(43);
  const time = "2026-12-13T12:00:00.000Z";
  const visit = {
    id,
    appointmentId,
    patientId,
    patientName: "Synthetic patient",
    patientNumber: "PT-CLINICAL",
    doctorName: "Dr Synthetic",
    openedAt: time,
    startsAt: time,
  };
  const meta = {
    authorName: "Dr Synthetic",
    authoredAt: time,
    predecessorId: null,
    amendmentReason: null,
  };
  const prescription = {
    ...meta,
    id: rxId,
    signedAt: time,
    signerName: "Dr Synthetic",
    content: {
      instructions: "Synthetic directions",
      medications: [
        {
          medication: "Synthetic medication",
          dose: "Test dose",
          route: "Test route",
          frequency: "Test frequency",
          duration: "Test duration",
          instructions: "",
        },
      ],
    },
  };
  let noteContent: {
    narrative: string;
    diagnoses: { name: string; code?: string }[];
  } | null = null;
  let signed = false;
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "888888888888888888888888",
          name: "Dr Synthetic",
          email: "doctor@test.example",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic hospital" }],
        tenant: {
          hospitalId,
          membershipId,
          hospitalName: "Synthetic hospital",
        },
        permissions: [
          "medical_records.view",
          "medical_records.create",
          "medical_records.sign",
          "medical_records.amend",
        ],
        csrfToken,
        expiresAt: "2030-01-01T12:00:00.000Z",
      },
    }),
  );
  await page.route("**/api/v1/tenant/clinical/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (request.method() === "POST")
      expect(request.headers()["x-csrf-token"]).toBe(csrfToken);
    if (url.pathname.endsWith("/queue"))
      await route.fulfill({
        json: {
          items: [
            {
              appointmentId,
              patientNumber: visit.patientNumber,
              startsAt: time,
            },
          ],
          nextCursor: null,
        },
      });
    else if (url.pathname.endsWith("/visits")) {
      if (request.method() === "POST") {
        expect(request.postDataJSON()).toEqual({ appointmentId });
        await route.fulfill({ status: 201, json: visit });
      } else await route.fulfill({ json: { items: [], nextCursor: null } });
    } else if (url.pathname.endsWith("/notes")) {
      noteContent = request.postDataJSON();
      await route.fulfill({ status: 201, json: {} });
    } else if (url.pathname.endsWith("/sign")) {
      signed = true;
      await route.fulfill({ json: {} });
    } else if (url.pathname.endsWith("/print")) {
      await route.fulfill({ json: { visit, prescription } });
    } else {
      await route.fulfill({
        json: {
          ...visit,
          notes: noteContent
            ? [
                {
                  ...meta,
                  id: noteId,
                  content: noteContent,
                  signedAt: signed ? time : null,
                  signerName: signed ? "Dr Synthetic" : null,
                },
              ]
            : [],
          prescriptions: [prescription],
          attachments: [],
          entriesNextCursor: null,
          attachmentsNextCursor: null,
        },
      });
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/clinical");
  await page.getByRole("button", { name: "Open visit" }).click();
  await expect(
    page.getByRole("heading", { name: "Synthetic patient" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New note" }).click();
  await page
    .getByRole("textbox", { name: "Clinical narrative" })
    .fill("Synthetic clinical narrative");
  await page
    .getByRole("textbox", { name: "Diagnoses" })
    .fill("Synthetic diagnosis | TEST");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Synthetic diagnosis (TEST)")).toBeVisible();
  await page.getByRole("button", { name: "Sign", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Sign entry" })
    .click();
  await expect(page.getByText("Clinical entry signed.")).toBeVisible();
  await page.getByRole("link", { name: "Print prescription" }).click();
  await expect(
    page.getByRole("heading", { name: "Signed prescription" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print", exact: true }),
  ).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("button", { name: "Print", exact: true }),
  ).toBeHidden();
  await expect(page.getByText("Synthetic medication")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
