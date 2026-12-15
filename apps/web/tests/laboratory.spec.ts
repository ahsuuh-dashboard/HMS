import { expect, test } from "@playwright/test";
import type { LabStage } from "@medaxis/validation";

test("reviews and finalizes a laboratory report on mobile", async ({
  page,
}) => {
  const time = "2026-12-14T08:00:00.000Z";
  const membershipId = "111111111111111111111111";
  const id = "222222222222222222222222";
  const csrfToken = "c".repeat(43);
  let stage: LabStage = "RESULT_ENTERED";
  let version = 3;
  const row = () => ({
    id,
    encounterId: "333333333333333333333333",
    patientName: "Synthetic laboratory patient",
    patientNumber: "TEST-PT-10",
    test: {
      code: "TEST",
      name: "Synthetic assay",
      specimen: "Synthetic specimen",
      unit: "Fixture units",
      referenceRange: "Fixture range",
    },
    stage,
    version,
    requestedAt: time,
    result: "Synthetic result",
    collectedAt: time,
    accession: "SYNTHETIC-ACCESSION",
  });
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      json: {
        account: {
          id: "444444444444444444444444",
          name: "Synthetic verifier",
          email: "verifier@example.test",
          accountType: "HOSPITAL_USER",
        },
        memberships: [{ membershipId, hospitalName: "Synthetic hospital" }],
        tenant: {
          hospitalId: "555555555555555555555555",
          membershipId,
          hospitalName: "Synthetic hospital",
        },
        permissions: ["lab.verify"],
        csrfToken,
        expiresAt: "2030-01-01T00:00:00.000Z",
      },
    }),
  );
  await page.route("**/api/v1/tenant/laboratory/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(request.headers()["x-medaxis-membership"]).toBe(membershipId);
    if (request.method() === "POST") {
      expect(request.headers()["x-csrf-token"]).toBe(csrfToken);
      expect(request.postDataJSON()).toEqual({ version });
      if (url.pathname.endsWith("/verify")) stage = "VERIFIED";
      else if (url.pathname.endsWith("/finalize")) stage = "FINALIZED";
      else throw new Error("Unexpected laboratory action");
      version++;
      await route.fulfill({ json: row() });
    } else {
      expect(request.headers()["x-medaxis-lab-view"]).toBe("lab.verify");
      if (url.pathname.endsWith(".pdf")) {
        expect(stage).toBe("FINALIZED");
        await route.fulfill({
          body: "%PDF-1.3",
          contentType: "application/pdf",
        });
      } else {
        await route.fulfill({ json: { items: [row()], nextCursor: null } });
      }
    }
  });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/laboratory");
  await expect(
    page.getByText("Synthetic result", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download PDF report" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Verify result" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm verification" })
    .click();
  await page.getByRole("button", { name: "Finalize report" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm finalization" })
    .click();
  await expect(
    page.getByRole("listitem").getByText("Finalized", { exact: true }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF report" }).click();
  expect((await download).suggestedFilename()).toBe(
    "laboratory-" + id + ".pdf",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
