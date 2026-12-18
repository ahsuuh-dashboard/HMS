import { createHash } from "node:crypto";
import { Schema, model } from "mongoose";
import { z } from "zod";
import { publicBookingInput, type publicService } from "@medaxis/validation";
import { Hospital } from "../auth/models.js";
import { HttpError } from "../http-error.js";
import {
  audit,
  duplicate,
  missing,
  oid,
  pageOf,
  paginate,
  write,
  type Page,
  type SchedulingAccess,
} from "./context.js";

export type PublicBookingConfig = {
  hospitalCode: string;
  services: z.infer<typeof publicService>[];
};

export const BookingRequest = model(
  "BookingRequest",
  new Schema(
    {
      hospitalId: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      key: { type: String, required: true },
      fingerprint: { type: String, required: true },
      service: { type: String, required: true },
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, required: true },
      closedAt: { type: Date, default: null },
    },
    { timestamps: true },
  )
    .index({ hospitalId: 1, key: 1 }, { unique: true })
    .index({ hospitalId: 1, closedAt: 1, _id: -1 }),
);

export const bookingUnavailable = () =>
  new HttpError(
    503,
    "BOOKING_UNAVAILABLE",
    "Online requests are currently unavailable.",
  );

export async function publicBookingHospital(config: PublicBookingConfig) {
  const hospital = await Hospital.findOne({
    code: config.hospitalCode,
    status: "ACTIVE",
  })
    .select("name")
    .lean();
  if (!hospital) throw bookingUnavailable();
  return hospital;
}

export async function requestBooking(
  config: PublicBookingConfig,
  input: z.output<typeof publicBookingInput>,
  key: string,
) {
  if (!config.services.includes(input.service))
    throw new HttpError(
      422,
      "SERVICE_UNAVAILABLE",
      "Choose an available service.",
    );
  const hospital = await publicBookingHospital(config);
  const scope = { hospitalId: hospital._id, key };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  const request = await BookingRequest.findOneAndUpdate(
    scope,
    {
      $setOnInsert: { ...scope, ...input, fingerprint, createdAt: new Date() },
    },
    { upsert: true, returnDocument: "after", timestamps: false },
  )
    .lean()
    .catch(async (error: unknown) => {
      if (!duplicate(error)) throw error;
      return BookingRequest.findOne(scope).lean();
    });
  if (!request || request.fingerprint !== fingerprint)
    throw new HttpError(
      409,
      "REQUEST_KEY_CONFLICT",
      "Start a new request before changing these details.",
    );
  return { reference: String(request._id) };
}

export async function listBookingRequests(
  access: SchedulingAccess,
  query: Page,
) {
  const { limit, filter } = paginate(query);
  const rows = await BookingRequest.find({
    hospitalId: access.tenant.hospitalId,
    closedAt: null,
    ...filter,
  })
    .select("service name email phone createdAt")
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  await audit(access, access.tenant.hospitalId, "booking-requests.view");
  return pageOf(
    rows,
    limit,
    ({ _id, service, name, email, phone, createdAt }) => ({
      reference: String(_id),
      service,
      name,
      email,
      phone,
      receivedAt: createdAt.toISOString(),
    }),
  );
}

export function closeBookingRequest(access: SchedulingAccess, id: string) {
  return write(access, async (session) => {
    const _id = oid(id);
    const scope = { _id, hospitalId: access.tenant.hospitalId };
    const update = await BookingRequest.updateOne(
      { ...scope, closedAt: null },
      { $set: { closedAt: new Date() } },
      { session },
    );
    if (update.modifiedCount)
      await audit(access, _id, "booking-requests.close", session);
    else if (!(await BookingRequest.exists(scope).session(session)))
      throw missing();
    return { reference: id };
  });
}
