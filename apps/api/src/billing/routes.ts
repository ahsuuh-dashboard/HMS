import type { Request, Response, RequestHandler, Router } from "express";
import { z, type ZodType } from "zod";
import {
  chargeKind,
  invoiceInput,
  objectIdSchema,
  paymentInput,
  refundInput,
} from "@medaxis/validation";
import { requireTenant } from "../auth/authorization.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import type { TenantOperation } from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import * as billing from "./service.js";

type Protect = (
  handler: (
    req: Request,
    res: Response,
    auth: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, input: unknown) => T;
const page = z.strictObject({
  after: objectIdSchema.optional(),
  patientId: objectIdSchema.optional(),
});
const detail = z.strictObject({
  paymentAfter: objectIdSchema.optional(),
  refundAfter: objectIdSchema.optional(),
});
export function registerBillingRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
) {
  const base = "/tenant/billing";
  const id = (req: Request, field = "id") =>
    billing.oid(validate(objectIdSchema, req.params[field]));
  function scoped(
    permission: "billing.view" | "billing.manage" | "billing.refund",
    handler: (
      req: Request,
      res: Response,
      access: TenantOperation,
    ) => Promise<void>,
    mutation = false,
  ) {
    return protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId))
        throw new HttpError(
          409,
          "BILLING_CONTEXT_CHANGED",
          "The active hospital changed. Review your account and retry.",
        );
      await handler(req, res, {
        tenant,
        auth,
        permission,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);
  }
  router.get(
    base + "/invoices",
    scoped("billing.view", async (req, res, access) => {
      const { after, patientId } = validate(page, req.query);
      res.json(await billing.invoices(access, after, patientId));
    }),
  );
  router.get(
    base + "/patient",
    scoped("billing.manage", async (req, res, access) => {
      const { number } = validate(
        z.strictObject({
          number: z.string().trim().toUpperCase().min(1).max(64),
        }),
        req.query,
      );
      res.json(await billing.patientLookup(access, number));
    }),
  );
  router.get(
    base + "/patients/:id/sources",
    scoped("billing.manage", async (req, res, access) => {
      const { kind, after } = validate(
        z.strictObject({ kind: chargeKind, after: objectIdSchema.optional() }),
        req.query,
      );
      res.json(await billing.sources(access, id(req), kind, after));
    }),
  );
  router.post(
    base + "/invoices",
    scoped(
      "billing.manage",
      async (req, res, access) => {
        res
          .status(201)
          .json(await billing.issue(access, validate(invoiceInput, req.body)));
      },
      true,
    ),
  );
  router.get(
    base + "/invoices/:id",
    scoped("billing.view", async (req, res, access) => {
      const { paymentAfter, refundAfter } = validate(detail, req.query);
      res.json(
        await billing.detail(access, id(req), paymentAfter, refundAfter),
      );
    }),
  );
  router.post(
    base + "/invoices/:id/payments",
    scoped(
      "billing.manage",
      async (req, res, access) => {
        res
          .status(201)
          .json(
            await billing.recordPayment(
              access,
              id(req),
              validate(paymentInput, req.body),
            ),
          );
      },
      true,
    ),
  );
  router.post(
    base + "/invoices/:id/refunds",
    scoped(
      "billing.refund",
      async (req, res, access) => {
        res
          .status(201)
          .json(
            await billing.recordRefund(
              access,
              id(req),
              validate(refundInput, req.body),
            ),
          );
      },
      true,
    ),
  );
  router.get(
    base + "/invoices/:id/payments/:paymentId/receipt",
    scoped("billing.view", async (req, res, access) => {
      res.json(await billing.receipt(access, id(req), id(req, "paymentId")));
    }),
  );
  router.get(
    base + "/revenue",
    scoped("billing.view", async (req, res, access) => {
      const { date } = validate(
        z.strictObject({ date: z.iso.date().optional() }),
        req.query,
      );
      res.json(await billing.revenue(access, date));
    }),
  );
}
