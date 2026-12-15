import type { Request, RequestHandler, Response, Router } from "express";
import { z, type ZodType } from "zod";
import {
  adjustmentInput,
  dispenseInput,
  medicineInput,
  medicineSettings,
  objectIdSchema,
  receiveInput,
  returnInput,
  saleInput,
  stockKind,
  supplierInput,
} from "@medaxis/validation";
import { requireTenant } from "../auth/authorization.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import type { TenantOperation } from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import {
  addMedicine,
  changeMedicine,
  listMedicines,
  listSuppliers,
  lowStock,
  oid,
  saveSupplier,
} from "./catalog.js";
import { dispensingView } from "./prescriptions.js";
import { batches, movements, postMovement } from "./stock.js";

type Protect = (
  handler: (
    req: Request,
    res: Response,
    auth: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, value: unknown) => T;
const cursor = z.strictObject({ after: objectIdSchema.optional() });
const batchQuery = cursor.extend({
  expired: z
    .literal("true")
    .transform(() => true)
    .optional(),
  medicineId: objectIdSchema.optional(),
});
const ledgerQuery = cursor.extend({
  kind: stockKind.optional(),
  batchId: objectIdSchema.optional(),
});
const clinicalAction = z.enum([
  "medical_records.create",
  "medical_records.amend",
]);

export function registerPharmacyRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
) {
  const root = "/tenant/pharmacy";
  const recordId = (req: Request) =>
    oid(validate(objectIdSchema, req.params.id));
  const scoped = (
    permission: string | ((req: Request) => string),
    handler: (
      req: Request,
      res: Response,
      access: TenantOperation,
    ) => Promise<void>,
    mutation = false,
  ) =>
    protect(async (req, res, auth) => {
      const required =
        typeof permission === "string" ? permission : permission(req);
      const tenant = await requireTenant(auth, required);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId))
        throw new HttpError(
          409,
          "PHARMACY_CONTEXT_CHANGED",
          "The active hospital changed. Review your account and try again.",
        );
      await handler(req, res, {
        tenant,
        auth,
        permission: required,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);

  router.get(
    root + "/medicines",
    scoped("inventory.view", async (req, res, access) => {
      res.json(await listMedicines(access, validate(cursor, req.query).after));
    }),
  );
  router.get(
    root + "/prescribing-catalog",
    scoped(
      (req) =>
        validate(clinicalAction, req.get("X-MedAxis-Prescribing-Action")),
      async (req, res, access) => {
        res.json(
          await listMedicines(access, validate(cursor, req.query).after, true),
        );
      },
    ),
  );
  router.post(
    root + "/medicines",
    scoped(
      "inventory.manage",
      async (req, res, access) => {
        res
          .status(201)
          .json(await addMedicine(access, validate(medicineInput, req.body)));
      },
      true,
    ),
  );
  router.patch(
    root + "/medicines/:id",
    scoped(
      "inventory.manage",
      async (req, res, access) => {
        res.json(
          await changeMedicine(
            access,
            recordId(req),
            validate(medicineSettings, req.body),
          ),
        );
      },
      true,
    ),
  );
  router.get(
    root + "/suppliers",
    scoped("inventory.manage", async (req, res, access) => {
      res.json(await listSuppliers(access, validate(cursor, req.query).after));
    }),
  );
  router.post(
    root + "/suppliers",
    scoped(
      "inventory.manage",
      async (req, res, access) => {
        res
          .status(201)
          .json(await saveSupplier(access, validate(supplierInput, req.body)));
      },
      true,
    ),
  );
  router.patch(
    root + "/suppliers/:id",
    scoped(
      "inventory.manage",
      async (req, res, access) => {
        const { active, ...definition } = validate(
          supplierInput.extend({ active: z.boolean() }),
          req.body,
        );
        res.json(
          await saveSupplier(access, definition, { id: recordId(req), active }),
        );
      },
      true,
    ),
  );
  router.get(
    root + "/batches",
    scoped("inventory.view", async (req, res, access) => {
      res.json(await batches(access, validate(batchQuery, req.query)));
    }),
  );
  router.get(
    root + "/alerts/low-stock",
    scoped("inventory.view", async (req, res, access) => {
      res.json(await lowStock(access, validate(cursor, req.query).after));
    }),
  );
  router.get(
    root + "/movements",
    scoped("inventory.view", async (req, res, access) => {
      res.json(await movements(access, validate(ledgerQuery, req.query)));
    }),
  );
  router.get(
    root + "/prescriptions/:id",
    scoped("pharmacy.dispense", async (req, res, access) => {
      res.json(await dispensingView(access, recordId(req)));
    }),
  );
  router.post(
    root + "/purchases",
    scoped(
      "inventory.manage",
      async (req, res, access) => {
        res.status(201).json(
          await postMovement(access, {
            kind: "PURCHASE",
            input: validate(receiveInput, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.post(
    root + "/sales",
    scoped(
      "pharmacy.sell",
      async (req, res, access) => {
        res.status(201).json(
          await postMovement(access, {
            kind: "SALE",
            input: validate(saleInput, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.post(
    root + "/dispenses",
    scoped(
      "pharmacy.dispense",
      async (req, res, access) => {
        res.status(201).json(
          await postMovement(access, {
            kind: "DISPENSE",
            input: validate(dispenseInput, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.post(
    root + "/returns",
    scoped(
      "pharmacy.return",
      async (req, res, access) => {
        res.status(201).json(
          await postMovement(access, {
            kind: "RETURN",
            input: validate(returnInput, req.body),
          }),
        );
      },
      true,
    ),
  );
  router.post(
    root + "/adjustments",
    scoped(
      "inventory.adjust",
      async (req, res, access) => {
        res.status(201).json(
          await postMovement(access, {
            kind: "ADJUSTMENT",
            input: validate(adjustmentInput, req.body),
          }),
        );
      },
      true,
    ),
  );
}
