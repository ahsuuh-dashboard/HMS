import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import {
  authenticatedSessionSchema,
  type AuthenticatedSessionResponse,
} from "@medaxis/validation";
import { z } from "zod";
import { apiRequest } from "@/lib/api";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass } from "@/components/ui/fields";
import { sessionKey } from "./auth-service";
const challenge = z.object({
  ticket: z.string(),
  options: z.object({ challenge: z.string() }).passthrough(),
});

export default function PasskeyPanel({
  session,
}: {
  session: AuthenticatedSessionResponse;
}) {
  const cache = useQueryClient();
  const [voucher, setVoucher] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(mode: "VERIFY" | "REGISTER") {
    setBusy(true);
    setError("");
    const post = (body: object) => ({
      method: "POST",
      body: JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
        "X-MedAxis-Request": "1",
        "X-CSRF-Token": session.csrfToken,
      },
    });
    try {
      const { ticket, options } = await apiRequest(
        "/auth/passkey/begin",
        challenge,
        post(
          mode === "REGISTER" ? { mode, voucher: voucher.trim() } : { mode },
        ),
      );
      const response =
        mode === "REGISTER"
          ? await startRegistration({
              optionsJSON:
                options as unknown as PublicKeyCredentialCreationOptionsJSON,
            })
          : await startAuthentication({
              optionsJSON: options as PublicKeyCredentialRequestOptionsJSON,
            });
      const updated = await apiRequest(
        "/auth/passkey/finish",
        authenticatedSessionSchema,
        post({ ticket, mode, response }),
      );
      await cache.cancelQueries({ queryKey: sessionKey });
      cache.setQueryData(sessionKey, updated);
      setVoucher("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Passkey verification could not be completed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-2 rounded-md border border-border bg-card p-4">
      <h2 className="font-semibold">Protect privileged access</h2>
      <p className="text-sm text-muted-foreground">
        {session.passkey?.verifiedAt
          ? "Passkey verified for this session. Sensitive changes require a verification within the last 15 minutes."
          : "Verify a passkey before accessing protected hospital or platform workflows."}
      </p>
      <div>
        <PrimaryButton loading={busy} onClick={() => void run("VERIFY")}>
          Verify passkey
        </PrimaryButton>
      </div>
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run("REGISTER");
        }}
      >
        <label className="grid gap-1 text-sm font-medium">
          Administrator enrollment code
          <input
            autoComplete="off"
            type="password"
            className={fieldClass}
            required
            minLength={43}
            maxLength={43}
            value={voucher}
            onChange={(event) => setVoucher(event.target.value)}
          />
        </label>
        <SecondaryButton type="submit" className="w-fit" disabled={busy}>
          Enroll passkey
        </SecondaryButton>
      </form>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
