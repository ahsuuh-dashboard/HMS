import type { Aggregate, PipelineStage, Types } from "mongoose";
import type { z } from "zod";
import type { reportPeriod, ReportKind } from "@medaxis/validation";
import { HttpError } from "../http-error.js";
import { Hospital, Subscription } from "../auth/models.js";
import { auditTenant, type TenantOperation } from "../auth/tenant-operation.js";
import { BillingPayment, BillingRefund } from "../billing/models.js";
import { HospitalSettings } from "../hospitals/models.js";
import { LabOrder } from "../laboratory/models.js";
import { PatientEvent } from "../patients/models.js";
import { Medicine, StockBatch } from "../pharmacy/models.js";
import { AppointmentRecord } from "../scheduling/models.js";

type Period = z.infer<typeof reportPeriod>;
type Table = { title: string; columns: string[]; rows: (string | number)[][] };
const dayMs = 86_400_000;
const reportRows = 5000;
const activeTenants = new Set<string>();

export async function reportBudget<T>(
  hospitalId: Types.ObjectId,
  work: () => Promise<T>,
) {
  const key = String(hospitalId);
  if (activeTenants.size >= 4 || activeTenants.has(key))
    throw new HttpError(
      429,
      "REPORT_BUSY",
      "A report is already running. Try again shortly.",
    );
  activeTenants.add(key);
  try {
    return await work();
  } finally {
    activeTenants.delete(key);
  }
}

async function bounded<T>(query: Aggregate<T[]>) {
  query.pipeline().push({ $limit: reportRows + 1 });
  const rows = await query
    .option({ maxTimeMS: 5000, allowDiskUse: false })
    .exec()
    .catch((error: unknown) => {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        [50, 292].includes(Number(error.code))
      )
        throw new HttpError(
          503,
          "REPORT_BUDGET",
          "The report exceeded its processing budget. Select a shorter period.",
        );
      throw error;
    });
  if (rows.length > reportRows)
    throw new HttpError(
      422,
      "REPORT_TOO_LARGE",
      "This report exceeds 5000 result rows. Narrow the report before exporting.",
    );
  return rows;
}
function dateScope(
  hospitalId: Types.ObjectId,
  field: string,
  period: Period,
  timeZone: string,
): PipelineStage[] {
  const day = {
    $dateToString: {
      format: "%Y-%m-%d",
      date: "$" + field,
      timezone: timeZone,
    },
  };
  return [
    {
      $match: {
        hospitalId,
        [field]: {
          $gte: new Date(Date.parse(period.from) - dayMs),
          $lt: new Date(Date.parse(period.to) + 2 * dayMs),
        },
      },
    },
    { $set: { businessDay: day } },
    { $match: { businessDay: { $gte: period.from, $lte: period.to } } },
  ];
}

async function registrations(
  id: Types.ObjectId,
  period: Period,
  tz: string,
): Promise<Table> {
  const rows = await bounded(
    PatientEvent.aggregate<{ _id: string; count: number }>([
      ...dateScope(id, "occurredAt", period, tz),
      { $match: { event: "REGISTERED" } },
      { $group: { _id: "$businessDay", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  );
  return {
    title: "Daily patient registrations",
    columns: ["Business date", "Registrations"],
    rows: rows.map((row) => [row._id, row.count]),
  };
}
async function appointments(
  id: Types.ObjectId,
  period: Period,
  tz: string,
): Promise<Table> {
  const rows = await bounded(
    AppointmentRecord.aggregate<{
      _id: { doctor: Types.ObjectId; status: string };
      name: string;
      count: number;
    }>([
      ...dateScope(id, "startsAt", period, tz),
      { $sort: { startsAt: -1 } },
      {
        $group: {
          _id: { doctor: "$doctorId", status: "$status" },
          name: { $first: "$doctorName" },
          count: { $sum: 1 },
        },
      },
      { $sort: { name: 1, "_id.status": 1 } },
    ]),
  );
  return {
    title: "Appointments by doctor",
    columns: ["Doctor", "Appointment status", "Appointments"],
    rows: rows.map((row) => [row.name, row._id.status, row.count]),
  };
}
async function revenue(id: Types.ObjectId, period: Period): Promise<Table> {
  const match = {
    hospitalId: id,
    businessDate: { $gte: period.from, $lte: period.to },
  };
  const rows = await bounded(
    BillingPayment.aggregate<{
      _id: { date: string; currency: string };
      payments: number;
      refunds: number;
    }>([
      { $match: match },
      {
        $project: {
          businessDate: 1,
          currency: 1,
          payments: "$amountMinor",
          refunds: { $literal: 0 },
        },
      },
      {
        $unionWith: {
          coll: BillingRefund.collection.name,
          pipeline: [
            { $match: match },
            {
              $project: {
                businessDate: 1,
                currency: 1,
                payments: { $literal: 0 },
                refunds: "$amountMinor",
              },
            },
          ],
        },
      },
      {
        $group: {
          _id: { date: "$businessDate", currency: "$currency" },
          payments: { $sum: "$payments" },
          refunds: { $sum: "$refunds" },
        },
      },
      { $sort: { "_id.date": 1, "_id.currency": 1 } },
    ]),
  );
  return {
    title: "Daily revenue",
    columns: [
      "Business date",
      "Currency",
      "Payments (minor units)",
      "Refunds (minor units)",
      "Net (minor units)",
    ],
    rows: rows.map(({ _id, payments, refunds }) => [
      _id.date,
      _id.currency,
      payments,
      refunds,
      payments - refunds,
    ]),
  };
}
async function laboratory(
  id: Types.ObjectId,
  period: Period,
  tz: string,
): Promise<Table> {
  const rows = await bounded(
    LabOrder.aggregate<{
      _id: { code: string; stage: string };
      test: string;
      count: number;
    }>([
      ...dateScope(id, "requestedAt", period, tz),
      { $sort: { requestedAt: -1 } },
      {
        $group: {
          _id: { code: "$test.code", stage: "$stage" },
          test: { $first: "$test.name" },
          count: { $sum: 1 },
        },
      },
      { $sort: { test: 1, "_id.stage": 1 } },
    ]),
  );
  return {
    title: "Laboratory workload",
    columns: ["Test", "Current stage", "Requests"],
    rows: rows.map((row) => [row.test, row._id.stage, row.count]),
  };
}
export function stockTotals(
  hospitalId: Types.ObjectId,
  date: string,
): PipelineStage[] {
  return [
    {
      $lookup: {
        from: StockBatch.collection.name,
        localField: "_id",
        foreignField: "medicineId",
        pipeline: [
          { $match: { hospitalId } },
          {
            $group: {
              _id: null,
              available: {
                $sum: { $cond: [{ $gte: ["$expiry", date] }, "$available", 0] },
              },
              expired: {
                $sum: { $cond: [{ $lt: ["$expiry", date] }, "$available", 0] },
              },
              quarantined: { $sum: "$quarantined" },
            },
          },
        ],
        as: "totals",
      },
    },
    {
      $set: {
        available: { $ifNull: [{ $first: "$totals.available" }, 0] },
        expired: { $ifNull: [{ $first: "$totals.expired" }, 0] },
        quarantined: { $ifNull: [{ $first: "$totals.quarantined" }, 0] },
      },
    },
  ];
}
async function stock(hospitalId: Types.ObjectId, date: string): Promise<Table> {
  const rows = await bounded(
    Medicine.aggregate<{
      code: string;
      genericName: string;
      brandName: string;
      active: boolean;
      available: number;
      expired: number;
      quarantined: number;
      lowStock: number;
    }>([
      { $match: { hospitalId } },
      ...stockTotals(hospitalId, date),
      { $sort: { code: 1 } },
    ]),
  );
  return {
    title: "Current medicine stock",
    columns: [
      "Code",
      "Medicine",
      "Status",
      "Unexpired units",
      "Expired units",
      "Quarantined units",
      "Low-stock threshold",
    ],
    rows: rows.map((row) => [
      row.code,
      [row.genericName, row.brandName].filter(Boolean).join(" · "),
      row.active ? "Active" : "Retired",
      row.available,
      row.expired,
      row.quarantined,
      row.lowStock,
    ]),
  };
}
async function performance(
  id: Types.ObjectId,
  period: Period,
  tz: string,
): Promise<Table> {
  const [p, a, l] = await Promise.all([
    registrations(id, period, tz),
    appointments(id, period, tz),
    laboratory(id, period, tz),
  ]);
  const sum = (rows: Table["rows"], index: number) =>
    rows.reduce((total, row) => total + Number(row[index]), 0);
  return {
    title: "Hospital performance",
    columns: ["Indicator", "Count"],
    rows: [
      ["Patient registrations", sum(p.rows, 1)],
      ["Appointments scheduled in the period", sum(a.rows, 2)],
      [
        "Completed appointments scheduled in the period",
        sum(
          a.rows.filter((row) => row[1] === "COMPLETED"),
          2,
        ),
      ],
      ["Lab requests", sum(l.rows, 2)],
      [
        "Finalized lab requests from the period",
        sum(
          l.rows.filter((row) => row[1] === "FINALIZED"),
          2,
        ),
      ],
    ],
  };
}
export function businessDate(now: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export async function hospitalReport(
  access: TenantOperation,
  kind: ReportKind,
  supplied?: Period,
  exportCsv = false,
) {
  const id = access.tenant.hospitalId;
  const settings = await HospitalSettings.findOne({ hospitalId: id })
    .select("timeZone")
    .lean();
  const timeZone = settings?.timeZone ?? "UTC";
  const today = businessDate(new Date(), timeZone);
  const period = supplied ?? {
    from: new Date(Date.parse(today) - 6 * dayMs).toISOString().slice(0, 10),
    to: today,
  };
  const tables = {
    registrations: () => registrations(id, period, timeZone),
    appointments: () => appointments(id, period, timeZone),
    revenue: () => revenue(id, period),
    laboratory: () => laboratory(id, period, timeZone),
    stock: () => stock(id, today),
    performance: () => performance(id, period, timeZone),
  };
  const table = await tables[kind]();
  await auditTenant(
    access,
    id,
    exportCsv ? "REPORT_EXPORTED" : "REPORT_VIEWED",
  );
  return {
    ...table,
    ...(kind === "stock" ? { from: today, to: today } : period),
    timeZone,
  };
}
export async function platformReport() {
  const now = new Date();
  const date = businessDate(now, "UTC");
  const [active, suspended, plans] = await Promise.all([
    Hospital.countDocuments({ status: "ACTIVE" }),
    Hospital.countDocuments({ status: "SUSPENDED" }),
    Subscription.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          status: "ACTIVE",
          startsAt: { $lte: now },
          $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
        },
      },
      { $group: { _id: "$planCode", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  return {
    title: "Platform hospital statistics",
    from: date,
    to: date,
    timeZone: "UTC",
    columns: ["Indicator", "Count"],
    rows: [
      ["Active hospitals", active],
      ["Suspended hospitals", suspended],
      ...plans.map((plan) => [
        "Active " + plan._id + " subscriptions",
        plan.count,
      ]),
    ],
  };
}
export function csv(table: Table) {
  const cell = (value: string | number) => {
    if (typeof value === "number") return String(value);
    const safe =
      /^[\s\uFEFF]*[=+\-@]/u.test(value) || /^[\t\r\n]/u.test(value)
        ? "'" + value
        : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return (
    [table.columns, ...table.rows]
      .map((row) => row.map(cell).join(","))
      .join("\r\n") + "\r\n"
  );
}
