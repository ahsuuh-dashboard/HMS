import express, {
  type Request,
  type Response,
  type Router,
  type RequestHandler,
} from "express";
import { z, type ZodType } from "zod";
import {
  clinicalAttachmentType,
  encounterInput,
  noteInput,
  objectIdSchema,
  prescriptionInput,
} from "@medaxis/validation";
import { requireTenant } from "../auth/authorization.js";
import { authRateLimit } from "../auth/rate-limit.js";
import type { AuthOptions } from "../auth/routes.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import type { TenantOperation } from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import {
  attachmentLimit,
  downloadAttachment,
  uploadAttachment,
} from "./attachments.js";
import {
  addEntry,
  clinicalId,
  clinicalQueue,
  clinicalVisits,
  openVisit,
  printPrescription,
  signEntry,
  visitDetail,
} from "./service.js";
type Protect = (
  handler: (
    req: Request,
    res: Response,
    session: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, value: unknown) => T;
const page = z.strictObject({
  after: objectIdSchema.optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
    .transform(Number)
    .optional(),
});
const visitQuery = page.extend({ patientId: objectIdSchema.optional() });
const detailQuery = z.strictObject({
  entriesAfter: objectIdSchema.optional(),
  filesAfter: objectIdSchema.optional(),
});
const amend = z.strictObject({
  predecessorId: objectIdSchema,
  reason: z.string().trim().min(1).max(800),
});
const encFilename = z
  .string()
  .min(1)
  .max(720)
  .transform((value, ctx) => {
    try {
      return decodeURIComponent(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid filename." });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine(
        (value) =>
          !/[\\/:*?"<>|]/u.test(value) &&
          !Array.from(value).some(
            (character) =>
              character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
          ) &&
          !value.startsWith("."),
      ),
  );

export function registerClinicalRoutes(
  router: Router,
  options: AuthOptions,
  protect: Protect,
  validate: Validate,
) {
  const root = "/tenant/clinical";
  const id = (req: Request, key = "id") =>
    clinicalId(validate(objectIdSchema, req.params[key]));
  const scoped = (
    permission: string,
    handler: (
      req: Request,
      res: Response,
      access: TenantOperation,
    ) => Promise<void>,
    mutation = false,
  ) =>
    protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId))
        throw new HttpError(
          409,
          "CLINICAL_CONTEXT_CHANGED",
          "The active hospital changed. Review your account and try again.",
        );
      await handler(req, res, {
        tenant,
        auth,
        permission,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);
  router.get(
    root + "/queue",
    scoped("medical_records.view", async (req, res, access) => {
      res.json(await clinicalQueue(access, validate(page, req.query)));
    }),
  );
  router.get(
    root + "/visits",
    scoped("medical_records.view", async (req, res, access) => {
      res.json(await clinicalVisits(access, validate(visitQuery, req.query)));
    }),
  );
  router.post(
    root + "/visits",
    scoped(
      "medical_records.create",
      async (req, res, access) => {
        const result = await openVisit(
          access,
          clinicalId(validate(encounterInput, req.body).appointmentId),
        );
        res.status(result.created ? 201 : 200).json(result.visit);
      },
      true,
    ),
  );
  router.get(
    root + "/visits/:id",
    scoped("medical_records.view", async (req, res, access) => {
      res.json(
        await visitDetail(access, id(req), validate(detailQuery, req.query)),
      );
    }),
  );
  for (const kind of ["NOTE", "PRESCRIPTION"] as const) {
    const resource = kind === "NOTE" ? "notes" : "prescriptions";
    const schema = kind === "NOTE" ? noteInput : prescriptionInput;
    function content(body: unknown) {
      return kind === "NOTE"
        ? ({ kind, content: validate(noteInput, body) } as const)
        : ({ kind, content: validate(prescriptionInput, body) } as const);
    }
    router.post(
      root + "/visits/:id/" + resource,
      scoped(
        "medical_records.create",
        async (req, res, access) => {
          res
            .status(201)
            .json(await addEntry(access, id(req), content(req.body)));
        },
        true,
      ),
    );
    router.post(
      root + "/visits/:id/" + resource + "/amendments",
      scoped(
        "medical_records.amend",
        async (req, res, access) => {
          const { predecessorId, reason, revision } = validate(
            amend.extend({ revision: schema }),
            req.body,
          );
          res.status(201).json(
            await addEntry(access, id(req), content(revision), {
              predecessorId: clinicalId(predecessorId),
              reason,
            }),
          );
        },
        true,
      ),
    );
  }
  router.post(
    root + "/visits/:id/entries/:entryId/sign",
    scoped(
      "medical_records.sign",
      async (req, res, access) => {
        res.json(await signEntry(access, id(req), id(req, "entryId")));
      },
      true,
    ),
  );
  router.get(
    root + "/visits/:id/prescriptions/:entryId/print",
    scoped("medical_records.view", async (req, res, access) => {
      res.json(await printPrescription(access, id(req), id(req, "entryId")));
    }),
  );
  router.post(
    root + "/visits/:id/attachments",
    authRateLimit("clinical-upload", 30),
    express.raw({
      type: "application/octet-stream",
      limit: attachmentLimit,
      inflate: false,
    }),
    scoped(
      "medical_records.attachments.manage",
      async (req, res, access) => {
        const bytes: unknown = req.body;
        if (!Buffer.isBuffer(bytes))
          throw new HttpError(
            415,
            "INVALID_ATTACHMENT",
            "Upload attachment bytes as application/octet-stream.",
          );
        const filename = validate(encFilename, req.get("X-Clinical-Filename"));
        const mediaType = validate(
          clinicalAttachmentType,
          req.get("X-Clinical-Media-Type"),
        );
        res
          .status(201)
          .json(
            await uploadAttachment(
              access,
              id(req),
              filename,
              mediaType,
              bytes,
              options.clinicalAttachments,
            ),
          );
      },
      true,
    ),
  );
  router.get(
    root + "/visits/:id/attachments/:fileId",
    scoped("medical_records.view", async (req, res, access) => {
      const file = await downloadAttachment(
        access,
        id(req),
        id(req, "fileId"),
        options.clinicalAttachments,
      );
      res
        .set("X-Content-Type-Options", "nosniff")
        .attachment(file.name)
        .type(file.mediaType)
        .send(file.bytes);
    }),
  );
}
