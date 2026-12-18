import { z } from "zod";
import { publicService } from "@medaxis/validation";
const keyId = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
const attachmentKey = z
  .string()
  .regex(/^[A-Za-z0-9+/]{43}=$/)
  .refine((value) => Buffer.from(value, "base64").toString("base64") === value);
const keyring = z
  .string()
  .max(16000)
  .transform((value, context): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      context.addIssue({ code: "custom", message: "Invalid keyring" });
      return z.NEVER;
    }
  })
  .pipe(z.record(keyId, attachmentKey));

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    API_HOST: z.string().trim().min(1).default("127.0.0.1"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    PUBLIC_ORIGIN: z
      .url()
      .refine((value) => {
        const url = new URL(value);
        return (
          ["https:", "http:"].includes(url.protocol) && value === url.origin
        );
      })
      .optional(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    PUBLIC_BOOKING_HOSPITAL_CODE: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .toUpperCase()
      .optional(),
    PUBLIC_BOOKING_SERVICES: z
      .string()
      .transform((value) => [
        ...new Set(value.split(",").map((item) => item.trim())),
      ])
      .pipe(z.array(publicService).min(1))
      .optional(),
    SMTP_URL: z
      .url()
      .refine((value) => {
        const url = new URL(value);
        return (
          ["smtp:", "smtps:"].includes(url.protocol) && Boolean(url.hostname)
        );
      })
      .optional(),
    SMTP_FROM: z.email().optional(),
    CLINICAL_ATTACHMENT_KEY: attachmentKey.optional(),
    CLINICAL_ATTACHMENT_KEYS: keyring.optional(),
    CLINICAL_ATTACHMENT_ACTIVE_KEY: keyId.optional(),
    REQUIRE_PRIVILEGED_PASSKEY: z.enum(["true", "false"]).optional(),
    CLINICAL_CLAMD_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(?:\+srv)?:\/\/[^/\s][^\s]*$/)
      .optional(),
  })
  .refine(
    (env) =>
      Boolean(env.PUBLIC_BOOKING_HOSPITAL_CODE) ===
      Boolean(env.PUBLIC_BOOKING_SERVICES),
    { path: ["PUBLIC_BOOKING_SERVICES"] },
  )
  .refine(
    (env) => env.NODE_ENV !== "production" || env.MONGODB_URI !== undefined,
    {
      path: ["MONGODB_URI"],
    },
  )
  .refine(
    (env) =>
      env.NODE_ENV !== "production" ||
      env.PUBLIC_ORIGIN?.startsWith("https://"),
    { path: ["PUBLIC_ORIGIN"] },
  )
  .refine((env) => Boolean(env.SMTP_URL) === Boolean(env.SMTP_FROM), {
    path: ["SMTP_URL", "SMTP_FROM"],
  })
  .refine(
    (env) =>
      !env.CLINICAL_CLAMD_PORT ||
      Boolean(
        env.CLINICAL_ATTACHMENT_ACTIVE_KEY || env.CLINICAL_ATTACHMENT_KEY,
      ),
    { path: ["CLINICAL_ATTACHMENT_KEY"] },
  )
  .refine(
    (env) =>
      (!env.CLINICAL_ATTACHMENT_KEYS && !env.CLINICAL_ATTACHMENT_ACTIVE_KEY) ||
      Boolean(
        env.CLINICAL_ATTACHMENT_KEYS &&
        env.CLINICAL_ATTACHMENT_ACTIVE_KEY &&
        Object.hasOwn(
          env.CLINICAL_ATTACHMENT_KEYS,
          env.CLINICAL_ATTACHMENT_ACTIVE_KEY,
        ),
      ),
    { path: ["CLINICAL_ATTACHMENT_ACTIVE_KEY"] },
  )
  .refine(
    (env) =>
      env.NODE_ENV !== "production" ||
      env.REQUIRE_PRIVILEGED_PASSKEY !== "false",
    { path: ["REQUIRE_PRIVILEGED_PASSKEY"] },
  );

export function loadConfig(environment: NodeJS.ProcessEnv) {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
    ];
    throw new Error(
      "Invalid environment configuration for " + fields.join(", "),
    );
  }
  return result.data;
}
