import { once } from "node:events";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { connectDatabase, isDatabaseReady } from "./database.js";
import { initializeAuthModels } from "./auth/models.js";
import { initializePasskeys } from "./auth/passkey-models.js";
import { smtpResetDelivery } from "./auth/password-reset.js";
import { initializeHospitalModels } from "./hospitals/models.js";
import { initializeWorkforceModels } from "./workforce/models.js";
import { initializePatientModels } from "./patients/models.js";
import { initializeSchedulingModels } from "./scheduling/models.js";
import { initializeLabModels } from "./laboratory/models.js";
import { initializeReportingModels } from "./reporting/models.js";
import { startNotifications } from "./reporting/worker.js";
import { initializeCareModels } from "./care/models.js";
import { initializeBillingModels } from "./billing/models.js";
import { initializePharmacyModels } from "./pharmacy/models.js";
import { initializeClinicalModels } from "./clinical/models.js";
import { localClamd } from "./clinical/attachments.js";

async function start() {
  const config = loadConfig(process.env);
  if (config.MONGODB_URI) {
    try {
      await connectDatabase(config.MONGODB_URI);
      await initializeAuthModels();
      await initializePasskeys();
      await initializeHospitalModels();
      await initializeWorkforceModels();
      await initializePatientModels();
      await initializeSchedulingModels();
      await initializeClinicalModels();
      await initializeLabModels();
      await initializePharmacyModels();
      await initializeBillingModels();
      await initializeCareModels();
      await initializeReportingModels();
    } catch {
      throw new Error(
        "MongoDB connection failed. Check MONGODB_URI and database availability.",
      );
    }
  }

  const delivery =
    config.SMTP_URL && config.SMTP_FROM
      ? smtpResetDelivery(config.SMTP_URL, config.SMTP_FROM)
      : undefined;
  const server = createApp(
    isDatabaseReady,
    {
      origin: config.PUBLIC_ORIGIN ?? "http://127.0.0.1:5173",
      secureCookies:
        config.NODE_ENV === "production" ||
        config.PUBLIC_ORIGIN?.startsWith("https://") === true,
      available: () => mongoose.connection.readyState === 1,
      requirePrivilegedPasskey:
        config.NODE_ENV === "production" ||
        config.REQUIRE_PRIVILEGED_PASSKEY === "true",
      ...(config.CLINICAL_ATTACHMENT_KEY ||
      config.CLINICAL_ATTACHMENT_ACTIVE_KEY
        ? {
            clinicalAttachments: {
              requireActiveKey: config.NODE_ENV === "production",
              ...(config.CLINICAL_ATTACHMENT_KEY
                ? { key: Buffer.from(config.CLINICAL_ATTACHMENT_KEY, "base64") }
                : {}),
              ...(config.CLINICAL_ATTACHMENT_ACTIVE_KEY &&
              config.CLINICAL_ATTACHMENT_KEYS
                ? {
                    active: {
                      id: config.CLINICAL_ATTACHMENT_ACTIVE_KEY,
                      keys: new Map(
                        Object.entries(config.CLINICAL_ATTACHMENT_KEYS).map(
                          ([id, encoded]) => [
                            id,
                            Buffer.from(encoded, "base64"),
                          ],
                        ),
                      ),
                    },
                  }
                : {}),
              ...(config.CLINICAL_CLAMD_PORT
                ? { scan: localClamd(config.CLINICAL_CLAMD_PORT) }
                : {}),
            },
          }
        : {}),
      ...(delivery && config.SMTP_URL && config.SMTP_FROM
        ? {
            deliverReset: delivery,
            deliverInvitation: smtpResetDelivery(
              config.SMTP_URL,
              config.SMTP_FROM,
              "invitation",
            ),
            deliverStaffInvitation: smtpResetDelivery(
              config.SMTP_URL,
              config.SMTP_FROM,
              "staff",
            ),
          }
        : {}),
    },
    config.TRUST_PROXY_HOPS,
  ).listen(config.API_PORT, config.API_HOST);
  await once(server, "listening");
  console.info("API listening on " + config.API_HOST + ":" + config.API_PORT);

  const stopNotifications = startNotifications(
    () => mongoose.connection.readyState === 1,
  );
  function shutdown() {
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    server.close(() => {
      void stopNotifications()
        .then(() => mongoose.disconnect())
        .then(
          () => clearTimeout(deadline),
          () => process.exit(1),
        );
    });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void start().catch(async (error: unknown) => {
  console.error(
    error instanceof Error && !("code" in error)
      ? error.message
      : "API startup failed.",
  );
  process.exitCode = 1;
  await mongoose.disconnect();
});
