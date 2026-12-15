import type { Request, Response, Router, RequestHandler } from "express";
import { Types } from "mongoose";
import { objectIdSchema } from "@medaxis/validation";
import type { ZodType } from "zod";
import { requirePlatform } from "../auth/authorization.js";
import type { AuthOptions } from "../auth/routes.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { authRateLimit } from "../auth/rate-limit.js";
import { HttpError } from "../http-error.js";
import {
  acceptSchema,
  createHospitalSchema,
  idempotencySchema,
  listSchema,
  patchProfileSchema,
  settingsSchema,
  statusSchema,
  subscriptionSchema,
} from "./contracts.js";
import {
  acceptInvitation,
  assignPlan,
  getHospital,
  listHospitals,
  onboardHospital,
  reissueInvitation,
  updateProfile,
  updateSettings,
  updateStatus,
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

export function registerHospitalRoutes(
  router: Router,
  options: AuthOptions,
  authenticate: Protect,
  validate: Validate,
) {
  const base = "/platform/hospitals";
  const id = (req: Request) =>
    new Types.ObjectId(validate(objectIdSchema, req.params.id));
  const requestId = (res: Response) => String(res.getHeader("X-Request-Id"));
  const platform = (
    permission: string | string[],
    handler: (
      req: Request,
      res: Response,
      actor: { id: Types.ObjectId; requestId: string },
    ) => Promise<void>,
    mutation = false,
  ) =>
    authenticate(async (req, res, session) => {
      await requirePlatform(
        session,
        ...(typeof permission === "string" ? [permission] : permission),
      );
      await handler(req, res, {
        id: session.account._id,
        requestId: requestId(res),
      });
    }, mutation);
  function deliver(email: string, token: string, trace: string) {
    const url = new URL("/auth/accept-invitation", options.origin);
    url.hash = new URLSearchParams({ token }).toString();
    void Promise.resolve()
      .then(() => options.deliverInvitation?.(email, url.href))
      .catch(() => {
        console.error("Hospital invitation delivery failed", {
          requestId: trace,
        });
      });
  }
  router.get(
    base,
    platform("platform.hospitals.view", async (req, res) => {
      res.json(await listHospitals(validate(listSchema, req.query)));
    }),
  );
  router.post(
    base,
    platform(
      ["platform.hospitals.manage", "platform.subscriptions.manage"],
      async (req, res, actor) => {
        const created = await onboardHospital(
          validate(createHospitalSchema, req.body),
          validate(idempotencySchema, req.get("Idempotency-Key")),
          actor,
          Boolean(options.deliverInvitation),
        );
        if (!created.replayed)
          deliver(created.email, created.token, actor.requestId);
        res
          .status(created.replayed ? 200 : 201)
          .json(await getHospital(created.id));
      },
      true,
    ),
  );
  router.get(
    base + "/:id",
    platform("platform.hospitals.view", async (req, res) => {
      res.json(await getHospital(id(req)));
    }),
  );
  router.patch(
    base + "/:id",
    platform(
      "platform.hospitals.manage",
      async (req, res, actor) => {
        const hospitalId = id(req);
        await updateProfile(
          hospitalId,
          validate(patchProfileSchema, req.body),
          actor,
        );
        res.json(await getHospital(hospitalId));
      },
      true,
    ),
  );
  router.post(
    base + "/:id/status",
    platform(
      "platform.hospitals.manage",
      async (req, res, actor) => {
        const hospitalId = id(req);
        await updateStatus(
          hospitalId,
          validate(statusSchema, req.body).status,
          actor,
        );
        res.json(await getHospital(hospitalId));
      },
      true,
    ),
  );
  router.put(
    base + "/:id/subscription",
    platform(
      "platform.subscriptions.manage",
      async (req, res, actor) => {
        const hospitalId = id(req);
        await assignPlan(
          hospitalId,
          validate(subscriptionSchema, req.body).planId,
          actor,
        );
        res.json(await getHospital(hospitalId));
      },
      true,
    ),
  );
  router.put(
    base + "/:id/settings",
    platform(
      "platform.hospitals.manage",
      async (req, res, actor) => {
        const hospitalId = id(req);
        await updateSettings(
          hospitalId,
          validate(settingsSchema, req.body),
          actor,
        );
        res.json(await getHospital(hospitalId));
      },
      true,
    ),
  );
  router.post(
    base + "/:id/invitation",
    platform(
      "platform.hospitals.manage",
      async (req, res, actor) => {
        if (!options.deliverInvitation)
          throw new HttpError(
            503,
            "INVITATION_UNAVAILABLE",
            "Invitation delivery is unavailable.",
          );
        const invitation = await reissueInvitation(id(req), actor);
        deliver(invitation.email, invitation.token, actor.requestId);
        res.sendStatus(202);
      },
      true,
    ),
  );
  router.post(
    "/auth/invitations/accept",
    authRateLimit("invitation-accept", 12),
    async (req, res) => {
      const { token, password } = validate(acceptSchema, req.body);
      await acceptInvitation(token, password, requestId(res));
      res.sendStatus(204);
    },
  );
}
