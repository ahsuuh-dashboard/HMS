import mongoose from "mongoose";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { HttpError } from "../http-error.js";
import { digest, mintToken } from "./crypto.js";
import { AuthenticationAudit, Session, User } from "./models.js";
import { Passkey, PasskeyChallenge, PasskeyVoucher } from "./passkey-models.js";
import type { AuthenticatedSession } from "./sessions.js";

const now = () => new Date();
const stale = () =>
  new HttpError(
    403,
    "PASSKEY_INVALID",
    "Passkey verification failed. Start a new verification.",
  );
const notEnrolled = () =>
  new HttpError(
    409,
    "PASSKEY_NOT_ENROLLED",
    "Enroll a passkey with a code from your administrator.",
  );
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const beginPasskeyInput = z.strictObject({
  mode: z.enum(["REGISTER", "VERIFY"]),
  voucher: token.optional(),
});
const binary = z
  .string()
  .min(1)
  .max(24000)
  .regex(/^[A-Za-z0-9_-]+$/);
const envelope = z.object({
  id: binary,
  rawId: binary,
  type: z.literal("public-key"),
  clientExtensionResults: z.object({}).default({}),
});
const registration = envelope.extend({
  response: z.object({ clientDataJSON: binary, attestationObject: binary }),
});
const authentication = envelope.extend({
  response: z.object({
    clientDataJSON: binary,
    authenticatorData: binary,
    signature: binary,
    userHandle: binary.optional(),
  }),
});
export const finishPasskeyInput = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("REGISTER"),
    ticket: token,
    response: registration,
  }),
  z.strictObject({
    mode: z.literal("VERIFY"),
    ticket: token,
    response: authentication,
  }),
]);

export async function beginPasskey(
  auth: AuthenticatedSession,
  input: z.infer<typeof beginPasskeyInput>,
  origin: string,
) {
  const rpID = new URL(origin).hostname;
  const userId = auth.account._id;
  let voucherDigest: string | undefined;
  const existing = await Passkey.find({ userId }).select("credentialId").lean();
  if (input.mode === "REGISTER") {
    if (!input.voucher) throw notEnrolled();
    voucherDigest = digest("passkey-enrollment:" + input.voucher);
    if (
      !(await PasskeyVoucher.exists({
        userId,
        codeDigest: voucherDigest,
        expiresAt: { $gt: now() },
      }))
    )
      throw stale();
  } else if (!existing.length) throw notEnrolled();
  const allowed = existing.map((credential) => ({
    id: credential.credentialId,
  }));
  const options =
    input.mode === "VERIFY"
      ? await generateAuthenticationOptions({
          rpID,
          allowCredentials: allowed,
          userVerification: "required",
        })
      : await generateRegistrationOptions({
          rpName: "MedAxis",
          rpID,
          userName: auth.account.email,
          userDisplayName: auth.account.name,
          userID: new Uint8Array(Buffer.from(String(userId), "hex")),
          attestationType: "none",
          authenticatorSelection: {
            residentKey: "preferred",
            userVerification: "required",
          },
          excludeCredentials: allowed,
        });
  const ticket = mintToken();
  await new PasskeyChallenge({
    userId,
    sessionId: auth.record._id,
    sessionDigest: auth.record.tokenDigest,
    ticketDigest: digest(ticket),
    challenge: options.challenge,
    mode: input.mode,
    voucherDigest,
    expiresAt: new Date(Date.now() + 5 * 60_000),
  }).save();
  return { ticket, options };
}

export async function finishPasskey(
  auth: AuthenticatedSession,
  input: z.infer<typeof finishPasskeyInput>,
  origin: string,
  requestId: string,
) {
  const userId = auth.account._id;
  const challenge = await PasskeyChallenge.findOneAndDelete({
    userId,
    sessionId: auth.record._id,
    sessionDigest: auth.record.tokenDigest,
    ticketDigest: digest(input.ticket),
    mode: input.mode,
    expiresAt: { $gt: now() },
  }).lean();
  if (!challenge) throw stale();
  const expected = {
    expectedChallenge: challenge.challenge,
    expectedOrigin: origin,
    expectedRPID: new URL(origin).hostname,
    requireUserVerification: true,
  };
  const replacement = mintToken();
  return mongoose.connection.transaction(async (session) => {
    if (
      !(await User.exists({
        _id: userId,
        status: "ACTIVE",
        credentialVersion: auth.account.credentialVersion,
      }).session(session))
    )
      throw stale();
    if (input.mode === "REGISTER") {
      if (!challenge.voucherDigest) throw stale();
      const voucher = await PasskeyVoucher.deleteOne({
        userId,
        codeDigest: challenge.voucherDigest,
        expiresAt: { $gt: now() },
      }).session(session);
      if (!voucher.deletedCount) throw stale();
      const result = await verifyRegistrationResponse({
        ...expected,
        response: input.response as RegistrationResponseJSON,
      }).catch(() => {
        throw stale();
      });
      if (!result.verified) throw stale();
      const { id, publicKey, counter } = result.registrationInfo.credential;
      await new Passkey({
        userId,
        credentialId: id,
        publicKey: Buffer.from(publicKey),
        counter,
        createdAt: now(),
      }).save({ session });
    } else {
      const passkey = await Passkey.findOne({
        userId,
        credentialId: input.response.id,
      }).session(session);
      if (!passkey) throw stale();
      const result = await verifyAuthenticationResponse({
        ...expected,
        response: input.response as AuthenticationResponseJSON,
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(passkey.publicKey),
          counter: passkey.counter,
        },
      }).catch(() => {
        throw stale();
      });
      if (!result.verified) throw stale();
      passkey.counter = result.authenticationInfo.newCounter;
      await passkey.save({ session });
    }
    const verifiedAt = now();
    const changed = await Session.updateOne(
      {
        _id: auth.record._id,
        userId,
        tokenDigest: auth.record.tokenDigest,
        credentialVersion: auth.account.credentialVersion,
        expiresAt: { $gt: verifiedAt },
      },
      {
        $set: {
          tokenDigest: digest(replacement),
          passkeyVerifiedAt: verifiedAt,
        },
      },
      { session },
    );
    if (!changed.matchedCount) throw stale();
    await new AuthenticationAudit({
      event: "PASSKEY_VERIFIED",
      actorId: userId,
      outcome: "SUCCESS",
      requestId,
      occurredAt: verifiedAt,
    }).save({ session });
    return {
      token: replacement,
      expiresAt: auth.record.expiresAt,
      passkeyVerifiedAt: verifiedAt,
    };
  });
}
