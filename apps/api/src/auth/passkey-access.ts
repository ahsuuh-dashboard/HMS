import mongoose, { Types } from "mongoose";
import { randomUUID } from "node:crypto";
import { objectIdSchema } from "@medaxis/validation";
import { z } from "zod";
import { loadConfig } from "../config.js";
import { connectDatabase } from "../database.js";
import { digest } from "./crypto.js";
import { AuthenticationAudit, Session, User } from "./models.js";
import {
  initializePasskeys,
  Passkey,
  PasskeyVoucher,
} from "./passkey-models.js";

async function issue() {
  const [mode, user] = process.argv.slice(2);
  if (mode !== "enroll" && mode !== "recover")
    throw new Error("Choose enroll or recover.");
  const userId = new Types.ObjectId(objectIdSchema.parse(user));
  const code = z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .parse(process.env.MEDAXIS_PASSKEY_VOUCHER);
  const { MONGODB_URI } = loadConfig(process.env);
  if (!MONGODB_URI) throw new Error("MongoDB is required.");
  await connectDatabase(MONGODB_URI);
  await initializePasskeys();
  await mongoose.connection.transaction(async (session) => {
    const locked = await User.updateOne(
      { _id: userId, status: "ACTIVE" },
      { $inc: { credentialVersion: 1 } },
      { session },
    );
    if (!locked.matchedCount) throw new Error("Account unavailable.");
    if (mode === "recover") await Passkey.deleteMany({ userId }, { session });
    await Session.deleteMany({ userId }, { session });
    await PasskeyVoucher.updateOne(
      { userId },
      {
        $set: {
          codeDigest: digest("passkey-enrollment:" + code),
          expiresAt: new Date(Date.now() + 15 * 60_000),
        },
      },
      { session, upsert: true },
    );
    await new AuthenticationAudit({
      targetId: userId,
      event:
        mode === "recover"
          ? "PASSKEY_RECOVERY_AUTHORIZED"
          : "PASSKEY_ENROLLMENT_AUTHORIZED",
      outcome: "SUCCESS",
      requestId: randomUUID(),
      occurredAt: new Date(),
    }).save({ session });
  });
}
void issue()
  .then(() => console.info("Passkey enrollment authorized for 15 minutes."))
  .catch(() => {
    console.error(
      "Passkey enrollment authorization failed. Check the account, voucher, and database.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
