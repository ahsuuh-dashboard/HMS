import type { Request, RequestHandler, Response, Router } from "express";
import { Types, type QueryFilter, type InferSchemaType } from "mongoose";
import { z, type ZodType } from "zod";
import { objectIdSchema, reportKinds, reportPeriod } from "@medaxis/validation";
import {
  requirePlatform,
  requireTenant,
  resolveTenant,
} from "../auth/authorization.js";
import { auditPlatform } from "../auth/audit.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { HttpError } from "../http-error.js";
import { Notification } from "./models.js";
import {
  csv,
  hospitalReport,
  platformReport,
  reportBudget,
} from "./reports.js";

type Protect = (
  handler: (
    req: Request,
    res: Response,
    auth: AuthenticatedSession,
  ) => Promise<void>,
  mutation?: boolean,
) => RequestHandler;
type Validate = <T>(schema: ZodType<T>, input: unknown) => T;
type Alert = InferSchemaType<typeof Notification.schema>;
const cursor = z.strictObject({ after: objectIdSchema.optional() });
const empty = z.strictObject({});
const size = 25;
export function registerReportingRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
) {
  const requestId = (res: Response) => String(res.getHeader("X-Request-Id"));
  const guard = (req: Request, membershipId: Types.ObjectId) => {
    if (req.get("X-MedAxis-Membership") !== String(membershipId))
      throw new HttpError(
        409,
        "REPORT_CONTEXT_CHANGED",
        "The active hospital changed. Review your account and retry.",
      );
  };
  function tenantReport(exportCsv: boolean) {
    return protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, "reports.view");
      guard(req, tenant.membershipId);
      if (exportCsv && !tenant.permissions.includes("reports.export"))
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Report export permission is required.",
        );
      const kind = validate(reportKinds, req.params.kind);
      const period = Object.keys(req.query).length
        ? validate(reportPeriod, req.query)
        : undefined;
      const table = await reportBudget(tenant.hospitalId, () =>
        hospitalReport(
          {
            tenant,
            auth,
            permission: exportCsv ? "reports.export" : "reports.view",
            requestId: requestId(res),
          },
          kind,
          period,
          exportCsv,
        ),
      );
      if (exportCsv)
        res
          .set("X-Content-Type-Options", "nosniff")
          .attachment("medaxis-" + kind + ".csv")
          .type("text/csv")
          .send(csv(table));
      else res.json(table);
    });
  }
  router.get("/tenant/reports/:kind", tenantReport(false));
  router.get("/tenant/reports/:kind/export.csv", tenantReport(true));
  router.get(
    "/platform/reports",
    protect(async (req, res, auth) => {
      validate(empty, req.query);
      await requirePlatform(auth, "platform.reports.view");
      const table = await platformReport();
      await auditPlatform({
        event: "PLATFORM_REPORT_VIEWED",
        outcome: "SUCCESS",
        actorId: auth.account._id,
        requestId: requestId(res),
      });
      res.json(table);
    }),
  );
  async function scope(
    req: Request,
    auth: AuthenticatedSession,
    platform: boolean,
  ): Promise<QueryFilter<Alert>> {
    const recipientId = auth.account._id;
    if (platform) {
      const permissions = await requirePlatform(auth, "platform.reports.view");
      return {
        recipientId,
        scope: "PLATFORM",
        permission: { $in: permissions },
      };
    }
    const tenant = await resolveTenant(auth.account, auth.record.membershipId);
    if (!tenant)
      throw new HttpError(
        403,
        "TENANT_REQUIRED",
        "Select an active hospital membership.",
      );
    guard(req, tenant.membershipId);
    return {
      recipientId,
      scope: "TENANT",
      hospitalId: tenant.hospitalId,
      membershipId: tenant.membershipId,
      permission: { $in: tenant.permissions },
    };
  }
  for (const platform of [false, true]) {
    const path = platform ? "/platform/notifications" : "/tenant/notifications";
    router.get(
      path,
      protect(async (req, res, auth) => {
        const filter = await scope(req, auth, platform);
        const { after } = validate(cursor, req.query);
        const rows = await Notification.find({
          ...filter,
          ...(after ? { _id: { $lt: new Types.ObjectId(after) } } : {}),
        })
          .sort({ _id: -1 })
          .limit(size + 1)
          .select("kind message hospitalName createdAt readAt")
          .lean();
        res.json({
          items: rows.slice(0, size).map((row) => ({
            id: String(row._id),
            kind: row.kind,
            message: row.message,
            hospitalName: row.hospitalName,
            createdAt: row.createdAt.toISOString(),
            readAt: row.readAt?.toISOString() ?? null,
          })),
          nextCursor:
            rows.length > size
              ? (rows[size - 1]?._id.toString() ?? null)
              : null,
        });
      }),
    );
    router.patch(
      path + "/:id/read",
      protect(async (req, res, auth) => {
        validate(empty, req.body);
        const filter = {
          ...(await scope(req, auth, platform)),
          _id: new Types.ObjectId(validate(objectIdSchema, req.params.id)),
        };
        const updated = await Notification.updateOne(
          { ...filter, readAt: { $exists: false } },
          { $set: { readAt: new Date() } },
        );
        if (!updated.matchedCount && !(await Notification.exists(filter)))
          throw new HttpError(
            404,
            "NOTIFICATION_NOT_FOUND",
            "Notification unavailable.",
          );
        res.sendStatus(204);
      }, true),
    );
  }
}
