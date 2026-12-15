import type { HospitalDraft, PlatformSettings } from "@medaxis/validation";
export type Hospital = HospitalDraft & {
  id: string;
  status: "Active" | "Suspended";
  registeredAt: string;
  users: number;
  patients: number;
};
export type PlatformUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: "Active" | "Invited";
};
export type AuditEntry = {
  id: string;
  action:
    | "Hospital registered"
    | "Hospital suspended"
    | "Hospital activated"
    | "Settings updated"
    | "Platform user invited";
  target: string;
  actor: string;
  time: string;
};

export const plans = {
  essential: {
    name: "Essential",
    summary: "Core workflows for smaller facilities.",
    features: [
      "Patient registration and appointments",
      "Staff and role management",
      "Standard operational reporting",
    ],
  },
  professional: {
    name: "Professional",
    summary: "Extended workflows for multi-department hospitals.",
    features: [
      "Clinical and laboratory workflows",
      "Pharmacy and inventory",
      "Expanded operational reporting",
    ],
  },
  enterprise: {
    name: "Enterprise",
    summary: "Configuration for larger hospital organizations.",
    features: [
      "Organization-specific configuration",
      "Advanced reporting options",
      "Dedicated onboarding coordination",
    ],
  },
} satisfies Record<
  HospitalDraft["planId"],
  { name: string; summary: string; features: string[] }
>;

const rows = [
  [
    "Cedar Valley Hospital",
    "Cedar Valley",
    "professional",
    "Active",
    "2026-12-09",
    94,
    5280,
  ],
  [
    "Harborview Medical Centre",
    "West Harbor",
    "enterprise",
    "Active",
    "2026-12-04",
    172,
    9200,
  ],
  [
    "Meadowbrook Clinic",
    "Meadowbrook",
    "essential",
    "Active",
    "2026-12-01",
    32,
    846,
  ],
  [
    "Northgate Community Hospital",
    "Northgate",
    "professional",
    "Active",
    "2026-11-24",
    76,
    3660,
  ],
  [
    "Riverside Care Centre",
    "Riverside",
    "essential",
    "Suspended",
    "2026-11-19",
    23,
    710,
  ],
  [
    "Elmwood General Hospital",
    "Elmwood",
    "enterprise",
    "Active",
    "2026-11-12",
    152,
    8420,
  ],
  [
    "Pinecrest Medical Centre",
    "Pinecrest",
    "professional",
    "Active",
    "2026-11-03",
    66,
    2800,
  ],
  [
    "Willow Park Clinic",
    "Willow Park",
    "essential",
    "Active",
    "2026-10-25",
    27,
    960,
  ],
  [
    "Summit Point Hospital",
    "Summit Point",
    "enterprise",
    "Active",
    "2026-10-17",
    184,
    11032,
  ],
  [
    "Greenfield Community Hospital",
    "Greenfield",
    "professional",
    "Active",
    "2026-10-05",
    79,
    4620,
  ],
  [
    "Stonebridge Health Centre",
    "Stonebridge",
    "essential",
    "Suspended",
    "2026-09-19",
    35,
    1820,
  ],
  [
    "Oakridge Medical Centre",
    "Oakridge",
    "professional",
    "Active",
    "2026-09-07",
    51,
    3370,
  ],
  [
    "Maple Grove Hospital",
    "Maple Grove",
    "professional",
    "Active",
    "2026-08-21",
    112,
    6455,
  ],
  [
    "Brightwater Clinic",
    "Brightwater",
    "essential",
    "Active",
    "2026-08-03",
    42,
    1360,
  ],
  [
    "Lakewood Memorial Hospital",
    "Lakewood",
    "enterprise",
    "Active",
    "2026-07-12",
    123,
    7001,
  ],
] as const;

export const demoHospitals: Hospital[] = rows.map(
  ([name, city, planId, status, date, users, patients], index) => ({
    id: "hospital-" + (index + 1),
    name,
    code:
      name
        .split(" ")
        .slice(0, 3)
        .map((word) => word[0])
        .join("") +
      "-" +
      String(index + 1).padStart(2, "0"),
    contactName: "Jordan Ellis",
    email: "contact" + (index + 1) + "@hospital.example",
    phone: "+1 (202) 555-01" + String(index + 1).padStart(2, "0"),
    address: String(20 + index) + " Sample Avenue",
    city,
    planId,
    adminName: "Avery Morgan",
    adminEmail: "administrator" + (index + 1) + "@hospital.example",
    status,
    registeredAt: date + "T12:00:00.000Z",
    users,
    patients,
  }),
);

export const demoUsers: PlatformUser[] = [
  {
    id: "user-1",
    name: "Morgan Vale",
    email: "morgan@medaxis.example",
    role: "Platform owner",
    status: "Active",
  },
  {
    id: "user-2",
    name: "Samira Chen",
    email: "samira@medaxis.example",
    role: "Platform administrator",
    status: "Active",
  },
  {
    id: "user-3",
    name: "Theo Quinn",
    email: "theo@medaxis.example",
    role: "Platform auditor",
    status: "Active",
  },
  {
    id: "user-4",
    name: "Ari Patel",
    email: "ari@medaxis.example",
    role: "Platform administrator",
    status: "Invited",
  },
];

export const demoAudit: AuditEntry[] = [
  {
    id: "audit-1",
    action: "Hospital registered",
    target: "Cedar Valley Hospital",
    actor: "Morgan Vale",
    time: "2026-12-09T12:00:00.000Z",
  },
  {
    id: "audit-2",
    action: "Hospital suspended",
    target: "Riverside Care Centre",
    actor: "Samira Chen",
    time: "2026-12-07T13:15:00.000Z",
  },
  {
    id: "audit-3",
    action: "Platform user invited",
    target: "Ari Patel",
    actor: "Morgan Vale",
    time: "2026-12-05T10:40:00.000Z",
  },
  {
    id: "audit-4",
    action: "Hospital registered",
    target: "Harborview Medical Centre",
    actor: "Morgan Vale",
    time: "2026-12-04T12:00:00.000Z",
  },
  {
    id: "audit-5",
    action: "Hospital registered",
    target: "Meadowbrook Clinic",
    actor: "Samira Chen",
    time: "2026-12-01T12:00:00.000Z",
  },
];

export const initialSettings: PlatformSettings = {
  name: "MedAxis",
  supportEmail: "support@medaxis.example",
  timeZone: "UTC",
};

export function formatDate(value: string, timeZone = "UTC", withTime = false) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone,
  }).format(new Date(value));
}

export function registrationTrend(hospitals: readonly Hospital[]) {
  const latest = hospitals.reduce(
    (current, hospital) =>
      hospital.registeredAt > current ? hospital.registeredAt : current,
    "2026-12-01",
  );
  const end = new Date(latest);
  const counts = new Map<string, number>();
  for (const hospital of hospitals) {
    const month = hospital.registeredAt.slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  const monthFormatter = new Intl.DateTimeFormat("en", {
    month: "short",
    timeZone: "UTC",
  });
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 5 + index, 1),
    );
    const key = date.toISOString().slice(0, 7);
    return {
      key,
      label: monthFormatter.format(date),
      count: counts.get(key) ?? 0,
    };
  });
}
