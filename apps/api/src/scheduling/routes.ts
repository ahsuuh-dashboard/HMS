import type { Request, Response, Router, RequestHandler } from "express";
import { z, type ZodType } from "zod";
import {
  appointmentStatus,
  bookInput,
  createDoctorInput,
  doctorInput,
  doctorScheduleInput,
  objectIdSchema,
  publicBookingInput,
  rescheduleInput,
  transitionInput,
} from "@medaxis/validation";
import { requireTenant } from "../auth/authorization.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { HttpError } from "../http-error.js";
import { idempotencySchema } from "../hospitals/contracts.js";
import {
  appointment,
  appointmentHistory,
  appointments,
  book,
  reschedule,
  transition,
} from "./appointments.js";
import {
  availability,
  candidates,
  createDoctor,
  doctor,
  doctors,
  updateDoctor,
} from "./doctors.js";
import { missing, oid, type SchedulingAccess } from "./context.js";
import { AppointmentRecord } from "./models.js";
import { authRateLimit } from "../auth/rate-limit.js";
import {
  bookingUnavailable,
  closeBookingRequest,
  listBookingRequests,
  publicBookingHospital,
  requestBooking,
  type PublicBookingConfig,
} from "./public-booking.js";
type Protect = (
  handler: (
    req: Request,
    res: Response,
    auth: AuthenticatedSession,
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
const appointmentQuery = page.extend({
  date: z.iso.date().optional(),
  status: appointmentStatus.optional(),
  doctorId: objectIdSchema.optional(),
});
const availabilityQuery = z.strictObject({
  departmentId: objectIdSchema,
  date: z.iso.date(),
  durationMinutes: z
    .string()
    .regex(/^(?:15|30|45|60|75|90|105|120)$/)
    .transform(Number),
  appointmentId: objectIdSchema.optional(),
});

export function registerSchedulingRoutes(
  router: Router,
  protect: Protect,
  validate: Validate,
  publicBooking?: PublicBookingConfig,
) {
  const doctorPath = "/tenant/doctors";
  const appointmentPath = "/tenant/appointments";
  const id = (req: Request) => oid(validate(objectIdSchema, req.params.id));
  const scoped = (
    permission: string,
    handler: (
      req: Request,
      res: Response,
      access: SchedulingAccess,
    ) => Promise<void>,
    mutation = false,
  ) =>
    protect(async (req, res, auth) => {
      const tenant = await requireTenant(auth, permission);
      if (req.get("X-MedAxis-Membership") !== String(tenant.membershipId))
        throw new HttpError(
          409,
          "SCHEDULING_CONTEXT_CHANGED",
          "The active hospital changed. Review the active membership and retry.",
        );
      await handler(req, res, {
        tenant,
        auth,
        permission,
        requestId: String(res.getHeader("X-Request-Id")),
      });
    }, mutation);
  router.get(
    "/public/booking",
    authRateLimit("booking-catalog-ip", 120),
    async (_req, res) => {
      if (!publicBooking) throw bookingUnavailable();
      const hospital = await publicBookingHospital(publicBooking);
      res.json({
        hospitalName: hospital.name,
        services: publicBooking.services,
      });
    },
  );
  router.post(
    "/public/booking",
    authRateLimit("booking-submit-ip", 8),
    async (req, res) => {
      if (!publicBooking) throw bookingUnavailable();
      const input = validate(publicBookingInput, req.body);
      const key = validate(idempotencySchema, req.get("Idempotency-Key"));
      res.status(202).json(await requestBooking(publicBooking, input, key));
    },
  );
  router.get(
    "/tenant/booking-requests",
    scoped("appointments.create", async (req, res, access) => {
      res.json(await listBookingRequests(access, validate(page, req.query)));
    }),
  );
  router.post(
    "/tenant/booking-requests/:id/close",
    scoped(
      "appointments.create",
      async (req, res, access) => {
        res.json(
          await closeBookingRequest(
            access,
            validate(objectIdSchema, req.params.id),
          ),
        );
      },
      true,
    ),
  );
  router.get(
    doctorPath,
    scoped("doctors.view", async (req, res, access) => {
      res.json(await doctors(access, validate(page, req.query)));
    }),
  );
  router.get(
    doctorPath + "/candidates",
    scoped("doctors.manage", async (req, res, access) => {
      res.json(await candidates(access, validate(page, req.query)));
    }),
  );
  router.get(
    doctorPath + "/:id",
    scoped("doctors.view", async (req, res, access) => {
      res.json(await doctor(access, id(req)));
    }),
  );
  router.post(
    doctorPath,
    scoped(
      "doctors.manage",
      async (req, res, access) => {
        res
          .status(201)
          .json(
            await createDoctor(access, validate(createDoctorInput, req.body)),
          );
      },
      true,
    ),
  );
  router.patch(
    doctorPath + "/:id",
    scoped(
      "doctors.manage",
      async (req, res, access) => {
        res.json(
          await updateDoctor(access, id(req), validate(doctorInput, req.body)),
        );
      },
      true,
    ),
  );
  router.put(
    doctorPath + "/:id/availability",
    scoped(
      "doctors.manage",
      async (req, res, access) => {
        res.json(
          await updateDoctor(
            access,
            id(req),
            validate(doctorScheduleInput, req.body),
          ),
        );
      },
      true,
    ),
  );
  router.get(
    doctorPath + "/:id/availability",
    scoped("doctors.view", async (req, res, access) => {
      const { departmentId, date, durationMinutes, appointmentId } = validate(
        availabilityQuery,
        req.query,
      );
      const excluded = appointmentId ? oid(appointmentId) : undefined;
      if (excluded) {
        await requireTenant(access.auth, "appointments.manage");
        if (
          !(await AppointmentRecord.exists({
            _id: excluded,
            hospitalId: access.tenant.hospitalId,
            status: { $in: ["SCHEDULED", "CONFIRMED"] },
          }))
        )
          throw missing();
      }
      res.json(
        await availability(
          access,
          id(req),
          oid(departmentId),
          date,
          durationMinutes,
          excluded,
        ),
      );
    }),
  );
  router.get(
    appointmentPath,
    scoped("appointments.view", async (req, res, access) => {
      res.json(
        await appointments(access, validate(appointmentQuery, req.query)),
      );
    }),
  );
  router.post(
    appointmentPath,
    scoped(
      "appointments.create",
      async (req, res, access) => {
        const result = await book(
          access,
          validate(bookInput, req.body),
          validate(idempotencySchema, req.get("Idempotency-Key")),
        );
        res.status(result.replay ? 200 : 201).json(result.item);
      },
      true,
    ),
  );
  router.get(
    appointmentPath + "/:id",
    scoped("appointments.view", async (req, res, access) => {
      res.json(await appointment(access, id(req)));
    }),
  );
  router.get(
    appointmentPath + "/:id/history",
    scoped("appointments.view", async (req, res, access) => {
      res.json(
        await appointmentHistory(access, id(req), validate(page, req.query)),
      );
    }),
  );
  router.post(
    appointmentPath + "/:id/reschedule",
    scoped(
      "appointments.manage",
      async (req, res, access) => {
        const { version, ...input } = validate(rescheduleInput, req.body);
        res.json(await reschedule(access, id(req), input, version));
      },
      true,
    ),
  );
  router.post(
    appointmentPath + "/:id/transitions",
    scoped(
      "appointments.manage",
      async (req, res, access) => {
        const { status, version } = validate(transitionInput, req.body);
        res.json(await transition(access, id(req), status, version));
      },
      true,
    ),
  );
}
