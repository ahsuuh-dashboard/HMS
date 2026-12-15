import { expect, test } from "@playwright/test";

test("enrolls and verifies a privileged passkey with a virtual authenticator", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.MEDAXIS_PASSKEY_SMOKE !== "1",
    "Requires the isolated passkey fixture.",
  );
  test.setTimeout(90_000);
  const browser = await context.newCDPSession(page);
  await browser.send("WebAuthn.enable");
  await browser.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  async function signIn() {
    await page.goto("http://localhost:5176/auth/sign-in");
    await page.getByLabel(/^Email/).fill("platform@admin-smoke.example");
    await page.getByLabel(/^Password/).fill("synthetic-admin-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Synthetic Platform Admin" }),
    ).toBeVisible();
  }
  async function platformStatus() {
    return page.evaluate(
      async () => (await fetch("/api/v1/platform/hospitals")).status,
    );
  }
  await signIn();
  expect(await platformStatus()).toBe(403);
  await page.getByLabel("Administrator enrollment code").fill("v".repeat(43));
  const enrollment = page.waitForResponse((response) =>
    response.url().endsWith("/auth/passkey/finish"),
  );
  await page.getByRole("button", { name: "Enroll passkey" }).click();
  expect((await enrollment).status()).toBe(200);
  await expect(
    page.getByText(/Passkey verified for this session/),
  ).toBeVisible();
  expect(await platformStatus()).toBe(200);
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn();
  expect(await platformStatus()).toBe(403);
  await page
    .getByRole("button", { name: "Verify passkey", exact: true })
    .click();
  await expect(
    page.getByText(/Passkey verified for this session/),
  ).toBeVisible();
  expect(await platformStatus()).toBe(200);
});
