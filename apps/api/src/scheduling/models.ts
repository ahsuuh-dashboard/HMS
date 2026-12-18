import { Schema, model } from "mongoose";
import { appointmentStatus } from "@medaxis/validation";
import { BookingRequest } from "./public-booking.js";
const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const text = { type: String, required: true } as const;
const rule = new Schema(
  {
    weekday: { type: Number, required: true },
    startMinute: { type: Number, required: true },
    endMinute: { type: Number, required: true },
  },
  { _id: false },
);
export const DoctorProfile = model(
  "DoctorProfile",
  new Schema(
    {
      hospitalId: id,
      staffId: id,
      specialization: text,
      qualifications: { type: [String], required: true },
      hours: { type: [rule], default: [] },
      revision: { type: Number, default: 0, select: false },
    },
    { timestamps: true },
  )
    .index({ hospitalId: 1, staffId: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 }),
);
export const AppointmentRecord = model(
  "Appointment",
  new Schema(
    {
      hospitalId: id,
      patientId: id,
      patientNumber: text,
      doctorId: { type: Schema.Types.ObjectId, required: true },
      doctorName: text,
      departmentId: { type: Schema.Types.ObjectId, required: true },
      departmentName: text,
      startsAt: { type: Date, required: true },
      durationMinutes: { type: Number, required: true },
      status: { type: String, enum: appointmentStatus.options, required: true },
      version: { type: Number, default: 0, required: true },
      requestKey: { ...text, immutable: true, select: false },
      requestDigest: { ...text, immutable: true, select: false },
    },
    { timestamps: true },
  )
    .index({ hospitalId: 1, requestKey: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 })
    .index({ hospitalId: 1, startsAt: 1 })
    .index({ hospitalId: 1, doctorId: 1, startsAt: 1 }),
);
export const SlotReservation = model(
  "SlotReservation",
  new Schema({
    hospitalId: id,
    doctorId: { type: Schema.Types.ObjectId, required: true },
    patientId: id,
    appointmentId: id,
    startsAt: { type: Date, required: true },
  })
    .index({ hospitalId: 1, doctorId: 1, startsAt: 1 }, { unique: true })
    .index({ hospitalId: 1, patientId: 1, startsAt: 1 }, { unique: true })
    .index({ hospitalId: 1, appointmentId: 1 }),
);
export const AppointmentEvent = model(
  "AppointmentEvent",
  new Schema({
    hospitalId: id,
    appointmentId: id,
    actorId: id,
    event: {
      type: String,
      enum: ["BOOKED", "RESCHEDULED", "STATUS_CHANGED"],
      required: true,
    },
    status: { type: String, enum: appointmentStatus.options, required: true },
    startsAt: { type: Date, required: true },
    occurredAt: { type: Date, required: true },
  }).index({ hospitalId: 1, appointmentId: 1, _id: -1 }),
);
export async function initializeSchedulingModels() {
  await Promise.all([
    DoctorProfile.init(),
    AppointmentRecord.init(),
    SlotReservation.init(),
    AppointmentEvent.init(),
    BookingRequest.init(),
  ]);
}
