import type { ClientSession, Types } from "mongoose";
import {
  medicineLabel,
  prescriptionInput,
  type ClinicalPrescriptionInput,
} from "@medaxis/validation";
import { auditTenant, type TenantOperation } from "../auth/tenant-operation.js";
import { ClinicalEntry, Encounter } from "../clinical/models.js";
import { conflict, missing, oid } from "./catalog.js";
import { Medicine, StockMovement } from "./models.js";

export async function validatePrescriptionProducts(
  hospitalId: Types.ObjectId,
  input: ClinicalPrescriptionInput,
  session: ClientSession,
) {
  const links = input.medications.flatMap((line) =>
    line.pharmacy ? [{ ...line.pharmacy, medication: line.medication }] : [],
  );
  if (!links.length) return;
  const products = await Medicine.find({
    hospitalId,
    _id: { $in: links.map((item) => oid(item.medicineId)) },
    active: true,
  })
    .select("genericName brandName strength unit")
    .session(session)
    .lean();
  const labels = new Map(
    products.map((product) => [String(product._id), medicineLabel(product)]),
  );
  if (
    links.some(
      (item) => labels.get(item.medicineId.toLowerCase()) !== item.medication,
    )
  )
    throw conflict(
      "Select an active pharmacy product that matches the prescription medication.",
    );
}

export async function effectivePrescription(
  access: TenantOperation,
  id: Types.ObjectId,
  session: ClientSession | null = null,
) {
  const { hospitalId } = access.tenant;
  const scope = {
    hospitalId,
    kind: "PRESCRIPTION",
    signedAt: { $type: "date" },
  } as const;
  const row = await ClinicalEntry.findOne({ ...scope, _id: id })
    .session(session)
    .lean();
  if (!row?.signedAt || !row.signerName) throw missing();
  const visitFilter = { hospitalId, _id: row.encounterId };
  // Clinical signing takes the same encounter write lock.
  const visit = session
    ? await Encounter.findOneAndUpdate(
        visitFilter,
        { $inc: { revision: 1 } },
        { session },
      )
        .select("patientName patientNumber")
        .lean()
    : await Encounter.findOne(visitFilter)
        .select("patientName patientNumber")
        .lean();
  if (!visit) throw missing();
  const chain = { ...scope, encounterId: row.encounterId };
  if (
    await ClinicalEntry.exists({ ...chain, predecessorId: id }).session(session)
  )
    throw conflict(
      "This prescription has been superseded. Use the latest signed prescription.",
    );
  let root = row._id;
  let predecessor = row.predecessorId;
  const seen = new Set([String(root)]);
  while (predecessor) {
    const key = String(predecessor);
    if (seen.has(key) || seen.size >= 100)
      throw conflict(
        "This prescription history needs review before dispensing.",
      );
    seen.add(key);
    const previous = await ClinicalEntry.findOne({ ...chain, _id: predecessor })
      .select("predecessorId")
      .session(session)
      .lean();
    if (!previous)
      throw conflict(
        "This prescription history needs review before dispensing.",
      );
    root = previous._id;
    predecessor = previous.predecessorId;
  }
  const parsed = prescriptionInput.safeParse(row.content);
  if (!parsed.success)
    throw conflict(
      "This prescription needs a signed amendment before dispensing.",
    );
  const totals = await StockMovement.aggregate<{
    _id: Types.ObjectId;
    quantity: number;
  }>([
    { $match: { hospitalId, prescriptionRoot: root, kind: "DISPENSE" } },
    { $group: { _id: "$medicineId", quantity: { $sum: "$quantity" } } },
  ]).session(session);
  const quantities = new Map(
    totals.map(({ _id, quantity }) => [String(_id), quantity]),
  );
  const medications = parsed.data.medications.map(({ pharmacy, ...line }) =>
    pharmacy
      ? {
          ...line,
          ...pharmacy,
          remaining: Math.max(
            0,
            pharmacy.quantity -
              (quantities.get(pharmacy.medicineId.toLowerCase()) ?? 0),
          ),
        }
      : line,
  );
  return {
    root,
    id: String(id),
    patientName: visit.patientName,
    patientNumber: visit.patientNumber,
    signer: row.signerName,
    signedAt: row.signedAt.toISOString(),
    instructions: parsed.data.instructions,
    medications,
  };
}

export async function dispensingView(
  access: TenantOperation,
  id: Types.ObjectId,
) {
  const { root, ...record } = await effectivePrescription(access, id);
  void root;
  await auditTenant(access, id, "PHARMACY_PRESCRIPTION_VIEWED");
  return record;
}
