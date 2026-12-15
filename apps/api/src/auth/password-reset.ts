import nodemailer from "nodemailer";
import { digest, hashPassword, mintToken } from "./crypto.js";
import { auditAuthentication } from "./audit.js";
import { User } from "./models.js";
import { HttpError } from "../http-error.js";

export type ResetDelivery = (to: string, url: string) => Promise<void>;

export function smtpResetDelivery(
  smtpUrl: string,
  from: string,
  purpose: "reset" | "invitation" | "staff" = "reset",
): ResetDelivery {
  const url = new URL(smtpUrl);
  const secure = url.protocol === "smtps:";
  const transport = nodemailer.createTransport({
    host: url.hostname,
    port: Number(url.port || (secure ? 465 : 587)),
    secure,
    requireTLS: !secure,
    ...(url.username
      ? {
          auth: {
            user: decodeURIComponent(url.username),
            pass: decodeURIComponent(url.password),
          },
        }
      : {}),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  return async (to, url) => {
    await transport.sendMail({
      from,
      to,
      subject:
        purpose !== "reset"
          ? "Your MedAxis hospital invitation"
          : "Reset your MedAxis password",
      text:
        (purpose === "invitation"
          ? "Use this link within 24 hours to activate your administrator account:\n"
          : purpose === "staff"
            ? "Use this link within 24 hours to accept your hospital staff invitation:\n"
            : "Use this link within 30 minutes to reset your password:\n") +
        url +
        "\n\nIf you did not request this, you can ignore this email.",
    });
  };
}

export async function beginPasswordReset(email: string, requestId: string) {
  const token = mintToken();
  const account = await User.findOneAndUpdate(
    { email, status: "ACTIVE" },
    {
      $set: {
        resetDigest: digest(token),
        resetExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    },
    { returnDocument: "after" },
  )
    .select("email")
    .lean();
  await auditAuthentication({
    event: "PASSWORD_RESET_REQUESTED",
    outcome: "SUCCESS",
    requestId,
  });
  return account ? { token, email: account.email } : null;
}

export async function completePasswordReset(
  token: string,
  password: string,
  requestId: string,
) {
  const filter = () => ({
    resetDigest: digest(token),
    resetExpiresAt: { $gt: new Date() },
    status: "ACTIVE" as const,
  });
  const account = await User.findOne(filter()).select("_id").lean();
  const invalid = () =>
    new HttpError(
      400,
      "RESET_INVALID",
      "The reset link is invalid or has expired.",
    );
  if (!account) {
    await auditAuthentication({
      event: "PASSWORD_RESET_COMPLETED",
      outcome: "DENIED",
      requestId,
    });
    throw invalid();
  }
  const passwordHash = await hashPassword(password);
  const result = await User.updateOne(
    { ...filter(), _id: account._id },
    {
      $set: { passwordHash },
      $unset: { resetDigest: 1, resetExpiresAt: 1 },
      $inc: { credentialVersion: 1 },
    },
  );
  await auditAuthentication({
    event: "PASSWORD_RESET_COMPLETED",
    outcome: result.modifiedCount ? "SUCCESS" : "DENIED",
    actorId: account._id,
    requestId,
  });
  if (!result.modifiedCount) throw invalid();
}
