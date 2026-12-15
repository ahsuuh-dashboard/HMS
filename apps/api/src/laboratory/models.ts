import { Schema, model, type Types } from "mongoose";
import {
  labStages,
  type LabStage,
  type LabTestInput,
} from "@medaxis/validation";

const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const text = { type: String, required: true, immutable: true } as const;
const testFields = new Schema<LabTestInput>(
  {
    code: text,
    name: text,
    specimen: text,
    unit: { type: String, default: "", immutable: true },
    referenceRange: { type: String, default: "", immutable: true },
  },
  { _id: false },
);
export const LabTest = model(
  "LabTest",
  new Schema({
    hospitalId: id,
    definition: { type: testFields, required: true, immutable: true },
    active: { type: Boolean, default: true, required: true },
    orderVersion: { type: Number, default: 0, select: false },
  })
    .index({ hospitalId: 1, "definition.code": 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 }),
);

export type Order = {
  _id: Types.ObjectId;
  hospitalId: Types.ObjectId;
  encounterId: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  requesterId: Types.ObjectId;
  requestKey: string;
  testId: Types.ObjectId;
  test: LabTestInput;
  patientNumber: string;
  patientName: string;
  stage: LabStage;
  version: number;
  requestedAt: Date;
  technicianId?: Types.ObjectId;
  accession?: string;
  collectedAt?: Date;
  collectorId?: Types.ObjectId;
  result?: string;
  resultAuthorId?: Types.ObjectId;
  resultedAt?: Date;
  verifierId?: Types.ObjectId;
  verifiedAt?: Date;
  finalizedAt?: Date;
  finalizerId?: Types.ObjectId;
  reportHospitalName?: string;
};
export const LabOrder = model(
  "LabOrder",
  new Schema<Order>({
    hospitalId: id,
    encounterId: id,
    patientId: id,
    doctorId: id,
    requesterId: id,
    requestKey: text,
    testId: id,
    patientName: text,
    patientNumber: text,
    test: { type: testFields, required: true, immutable: true },
    stage: { type: String, enum: labStages, required: true },
    version: { type: Number, required: true },
    requestedAt: { type: Date, required: true, immutable: true },
    technicianId: Schema.Types.ObjectId,
    accession: String,
    collectedAt: Date,
    collectorId: Schema.Types.ObjectId,
    result: String,
    resultAuthorId: Schema.Types.ObjectId,
    resultedAt: Date,
    verifierId: Schema.Types.ObjectId,
    verifiedAt: Date,
    finalizedAt: Date,
    finalizerId: Schema.Types.ObjectId,
    reportHospitalName: String,
  })
    .index({ hospitalId: 1, requesterId: 1, requestKey: 1 }, { unique: true })
    .index(
      { hospitalId: 1, accession: 1 },
      {
        unique: true,
        partialFilterExpression: { accession: { $type: "string" } },
      },
    )
    .index({ hospitalId: 1, _id: -1 })
    .index({ hospitalId: 1, technicianId: 1, _id: -1 })
    .index({ hospitalId: 1, doctorId: 1, _id: -1 })
    .index({ hospitalId: 1, patientId: 1, stage: 1, _id: -1 }),
);

export const LabAccess = model(
  "LabAccess",
  new Schema({
    hospitalId: id,
    membershipId: id,
    userId: id,
    permissions: { type: [String], required: true },
    patientId: Schema.Types.ObjectId,
    useVersion: { type: Number, default: 0, select: false },
  })
    .index({ hospitalId: 1, membershipId: 1 }, { unique: true })
    .index(
      { hospitalId: 1, patientId: 1 },
      {
        unique: true,
        partialFilterExpression: { patientId: { $type: "objectId" } },
      },
    ),
);

export async function initializeLabModels() {
  await Promise.all([LabOrder.init(), LabTest.init(), LabAccess.init()]);
}
