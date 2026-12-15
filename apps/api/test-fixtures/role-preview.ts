import { Types } from "mongoose";
import {
  billingPermissions,
  clinicalPermissions,
  labGrants,
  medicineLabel,
  nursingPermissions,
  patientPermissions,
  pharmacyGrants,
  reportPermissions,
  schedulingPermissions,
} from "@medaxis/validation";
import {
  Membership,
  Permission,
  PlatformGrant,
  Role,
  RolePermission,
  User,
} from "../src/auth/models.js";
import { Department, StaffProfile } from "../src/workforce/models.js";
import { Patient } from "../src/patients/models.js";
import { AppointmentRecord, DoctorProfile } from "../src/scheduling/models.js";
import { ClinicalEntry, Encounter } from "../src/clinical/models.js";
import { CareAssignment } from "../src/care/models.js";
import { LabAccess, LabOrder, LabTest } from "../src/laboratory/models.js";
import {
  Medicine,
  PharmacyAccess,
  StockBatch,
  StockMovement,
  Supplier,
} from "../src/pharmacy/models.js";

export async function seedRolePreview(
  hospitalId: Types.ObjectId,
  platformId: Types.ObjectId,
  passwordHash: string,
) {
  await Permission.updateOne(
    { key: "platform.reports.view" },
    { $setOnInsert: { key: "platform.reports.view", scope: "PLATFORM" } },
    { upsert: true },
  );
  await PlatformGrant.create({
    userId: platformId,
    permission: "platform.reports.view",
  });
  const department = await Department.create({
    hospitalId,
    name: "Synthetic General Care",
    nameKey: "synthetic general care",
  });
  async function add(
    role: string,
    grants: readonly string[] = [],
    lab: readonly string[] = [],
    pharmacy: readonly string[] = [],
  ) {
    const email = role + "@medaxis.test";
    const user = await User.create({
      email,
      name: "Synthetic " + role,
      passwordHash,
      accountType: "HOSPITAL_USER",
      status: "ACTIVE",
    });
    const group = await Role.create({ hospitalId, name: "Synthetic " + role });
    const member = await Membership.create({
      hospitalId,
      userId: user._id,
      roleId: group._id,
      status: "ACTIVE",
    });
    for (const key of grants) {
      await Permission.updateOne(
        { key },
        { $setOnInsert: { key, scope: "HOSPITAL" } },
        { upsert: true },
      );
      await RolePermission.create({
        hospitalId,
        roleId: group._id,
        permission: key,
      });
    }
    if (lab.length)
      await LabAccess.create({
        hospitalId,
        membershipId: member._id,
        userId: user._id,
        permissions: [...lab],
      });
    if (pharmacy.length)
      await PharmacyAccess.create({
        hospitalId,
        membershipId: member._id,
        userId: user._id,
        permissions: [...pharmacy],
      });
    const staff =
      role === "patient"
        ? null
        : await StaffProfile.create({
            hospitalId,
            membershipId: member._id,
            displayName: user.name,
            jobTitle: role,
            email,
            kind: role === "doctor" ? "DOCTOR" : "STAFF",
            departmentId: department._id,
          });
    return { user, member, staff };
  }
  const doctor = await add("doctor", clinicalPermissions, labGrants.doctor);
  const nurse = await add("nurse", nursingPermissions);
  await add("reception", [
    ...patientPermissions,
    ...schedulingPermissions.filter((key) => key !== "doctors.manage"),
  ]);
  await add("pharmacist", [], [], pharmacyGrants.pharmacist);
  const inventory = await add("inventory", [], [], pharmacyGrants.inventory);
  await add("stock-adjuster", [], [], pharmacyGrants.adjustment);
  const technician = await add("lab-tech", [], labGrants.technician);
  await add("lab-catalog", [], labGrants.catalog);
  await add("lab-coordinator", [], labGrants.coordinator);
  await add("lab-verifier", [], labGrants.verifier);
  await add("cashier", ["billing.view", "billing.manage"]);
  await add(
    "refund",
    billingPermissions.filter((key) => key !== "billing.manage"),
  );
  await add("reporter", reportPermissions);
  const portal = await add("patient");
  if (!doctor.staff) throw new Error("Synthetic doctor profile unavailable");
  const clinician = await DoctorProfile.create({
    hospitalId,
    staffId: doctor.staff._id,
    specialization: "Synthetic General Care",
    qualifications: ["Synthetic qualification"],
    hours: Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      startMinute: 480,
      endMinute: 1080,
    })),
  });
  const patient = await Patient.create({
    hospitalId,
    patientNumber: "DEMO-1001",
    fullName: "Synthetic Patient One",
    searchName: "synthetic patient one",
    registrationKey: "role-preview-patient",
    registrationDigest: "role-preview-patient",
  });
  await LabAccess.create({
    hospitalId,
    membershipId: portal.member._id,
    userId: portal.user._id,
    patientId: patient._id,
    permissions: [...labGrants.patient],
  });
  const now = new Date();
  const appointment = await AppointmentRecord.create({
    hospitalId,
    patientId: patient._id,
    patientNumber: patient.patientNumber,
    doctorId: clinician._id,
    doctorName: doctor.user.name,
    departmentId: department._id,
    departmentName: department.name,
    startsAt: now,
    durationMinutes: 15,
    status: "COMPLETED",
    requestKey: "role-preview-appointment",
    requestDigest: "role-preview-appointment",
  });
  const visit = await Encounter.create({
    hospitalId,
    appointmentId: appointment._id,
    patientId: patient._id,
    doctorId: clinician._id,
    patientName: patient.fullName,
    patientNumber: patient.patientNumber,
    doctorName: doctor.user.name,
    startsAt: now,
    openedAt: now,
  });
  await CareAssignment.create({
    hospitalId,
    encounterId: visit._id,
    membershipId: nurse.member._id,
    active: true,
  });
  const definition = {
    code: "DEMO-LAB",
    name: "Synthetic lab test",
    specimen: "Synthetic specimen",
    unit: "",
    referenceRange: "",
  };
  const test = await LabTest.create({ hospitalId, definition });
  const lab = {
    hospitalId,
    encounterId: visit._id,
    patientId: patient._id,
    doctorId: clinician._id,
    requesterId: doctor.member._id,
    testId: test._id,
    test: definition,
    patientNumber: patient.patientNumber,
    patientName: patient.fullName,
    requestedAt: now,
    version: 0,
  };
  await LabOrder.create({
    ...lab,
    requestKey: "role-preview-lab-pending",
    stage: "IN_TESTING",
    technicianId: technician.member._id,
    accession: "DEMO-SAMPLE-1",
    collectedAt: now,
  });
  await LabOrder.create({
    ...lab,
    requestKey: "role-preview-lab-final",
    stage: "FINALIZED",
    result: "Synthetic demonstration result",
    verifiedAt: now,
    finalizedAt: now,
  });
  const medicine = await Medicine.create({
    hospitalId,
    code: "DEMO-MED",
    genericName: "Synthetic practice item",
    strength: "Demo only",
    unit: "unit",
    prescriptionRequired: true,
    salePriceMinor: 500,
    priceCurrency: "USD",
    lowStock: 5,
  });
  const supplier = await Supplier.create({
    hospitalId,
    code: "DEMO-SOURCE",
    name: "Synthetic supplier",
  });
  const batch = await StockBatch.create({
    hospitalId,
    medicineId: medicine._id,
    lot: "DEMO-LOT",
    expiry: "2099-12-31",
    available: 50,
    quarantined: 0,
  });
  await StockMovement.create({
    hospitalId,
    actorId: inventory.user._id,
    membershipId: inventory.member._id,
    batchId: batch._id,
    medicineId: medicine._id,
    medicineName: medicineLabel(medicine),
    lot: batch.lot,
    kind: "PURCHASE",
    key: "role-preview-receipt",
    digest: "role-preview-receipt",
    quantity: 50,
    availableDelta: 50,
    quarantineDelta: 0,
    availableAfter: 50,
    quarantinedAfter: 0,
    createdAt: now,
    currency: "USD",
    unitPriceMinor: 200,
    supplierId: supplier._id,
  });
  await ClinicalEntry.create({
    _id: new Types.ObjectId("000000000000000000001001"),
    hospitalId,
    encounterId: visit._id,
    kind: "PRESCRIPTION",
    authorId: doctor.user._id,
    authorName: doctor.user.name,
    signerId: doctor.user._id,
    signerName: doctor.user.name,
    authoredAt: now,
    signedAt: now,
    content: {
      medications: [
        {
          medication: medicineLabel(medicine),
          dose: "Synthetic",
          route: "Synthetic",
          frequency: "Synthetic",
          duration: "Synthetic",
          instructions: "Demo only",
          pharmacy: { medicineId: medicine._id.toString(), quantity: 3 },
        },
      ],
      instructions: "Synthetic test record",
    },
  });
}
