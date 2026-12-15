import {
  BadgeCheck,
  BedDouble,
  BookOpenText,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  FlaskConical,
  HeartPulse,
  Package,
  Pill,
  Receipt,
  Settings,
  ShieldCheck,
  Stethoscope,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

export const hospitalRoot = "/hospital";
export const sampleHospital = "Cedar Valley Hospital";

export type PreviewRecord = {
  id: string;
  name: string;
  reference: string;
  area: string;
  value: string;
  status: string;
};

type AddForm = {
  title: string;
  button: string;
  initialStatus: string;
  prefix: string;
  valueType?: "email" | "date" | "datetime-local";
};

type WorkspaceModule = {
  key: string;
  title: string;
  icon: LucideIcon;
  description: string;
  columns: readonly [string, string, string];
  add?: AddForm;
  records: readonly PreviewRecord[];
};

function rows(
  ...items: [string, string, string, string, string][]
): PreviewRecord[] {
  return items.map(([reference, name, area, value, status]) => ({
    id: reference,
    name,
    reference,
    area,
    value,
    status,
  }));
}

export const modules = [
  {
    key: "staff",
    title: "Staff management",
    icon: UsersRound,
    description:
      "Review workforce assignments and try adding a sample employee.",
    columns: ["Staff member", "Department", "Work email"],
    add: {
      title: "Add sample staff member",
      button: "Add staff member",
      initialStatus: "Draft",
      prefix: "EMP",
      valueType: "email",
    },
    records: rows(
      [
        "EMP-101",
        "Avery Morgan",
        "Administration",
        "avery@cedar.example",
        "Active",
      ],
      [
        "EMP-102",
        "Riley Ellis",
        "Outpatient care",
        "riley@cedar.example",
        "Active",
      ],
      [
        "EMP-103",
        "Jordan Quinn",
        "Laboratory",
        "jordan@cedar.example",
        "Active",
      ],
      [
        "EMP-104",
        "Skyler Chen",
        "Reception",
        "skyler@cedar.example",
        "Invited",
      ],
      ["EMP-105", "Casey Shah", "Pharmacy", "casey@cedar.example", "Active"],
      ["EMP-106", "Morgan Blake", "Finance", "morgan@cedar.example", "Active"],
    ),
  },
  {
    key: "roles",
    title: "Roles and permissions",
    icon: ShieldCheck,
    description: "Inspect sample role scopes and their permission assignments.",
    columns: ["Role", "Scope", "Sample permissions"],
    records: rows(
      [
        "ROLE-01",
        "Hospital Administrator",
        "Hospital operations",
        "staff.manage · roles.manage · settings.manage",
        "Active",
      ],
      [
        "ROLE-02",
        "Receptionist",
        "Front desk",
        "patients.view · patients.create · appointments.manage",
        "Active",
      ],
      [
        "ROLE-03",
        "Doctor",
        "Assigned care",
        "patients.view · medical_records.view · medical_records.create",
        "Active",
      ],
      [
        "ROLE-04",
        "Laboratory Technician",
        "Laboratory queue",
        "lab.samples.manage · lab.results.create",
        "Active",
      ],
      [
        "ROLE-05",
        "Accountant",
        "Finance",
        "billing.view · billing.manage",
        "Active",
      ],
    ),
  },
  {
    key: "departments",
    title: "Departments",
    icon: Building2,
    description:
      "Review department ownership and add a draft department to the demo.",
    columns: ["Department", "Service area", "Coordinator"],
    add: {
      title: "Add sample department",
      button: "Add department",
      initialStatus: "Draft",
      prefix: "DEP",
    },
    records: rows(
      ["DEP-101", "Outpatient care", "West wing", "Riley Ellis", "Active"],
      ["DEP-102", "Laboratory", "Diagnostics centre", "Jordan Quinn", "Active"],
      ["DEP-103", "Pharmacy", "Ground floor", "Casey Shah", "Active"],
      ["DEP-104", "Reception", "Main entrance", "Skyler Chen", "Active"],
    ),
  },
  {
    key: "doctors",
    title: "Doctors",
    icon: Stethoscope,
    description:
      "Find doctors by department or specialty and review sample availability.",
    columns: ["Doctor", "Department", "Specialty"],
    records: rows(
      [
        "DOC-101",
        "Dr. Noor Rowan",
        "Outpatient care",
        "Internal medicine",
        "Available",
      ],
      [
        "DOC-102",
        "Dr. Robin Lane",
        "Outpatient care",
        "Family medicine",
        "In clinic",
      ],
      ["DOC-103", "Dr. Taylor Reed", "Diagnostics", "Pathology", "Available"],
      [
        "DOC-104",
        "Dr. Kai Brooks",
        "Outpatient care",
        "General medicine",
        "Off duty",
      ],
    ),
  },
  {
    key: "patients",
    title: "Patients",
    icon: HeartPulse,
    description:
      "Search sample patient registration records. The directory shows administrative details.",
    columns: ["Patient", "Registration source", "Registered on"],
    add: {
      title: "Add sample patient",
      button: "Add patient",
      initialStatus: "Draft",
      prefix: "PT",
      valueType: "date",
    },
    records: rows(
      ["PT-101", "Jamie Rivera", "Front desk", "2026-12-11", "Active"],
      ["PT-102", "Alex Morgan", "Outpatient desk", "2026-12-10", "Active"],
      ["PT-103", "Drew Monroe", "Front desk", "2026-12-09", "Active"],
      ["PT-104", "Sam Bell", "Front desk", "2026-12-08", "Archived"],
    ),
  },
  {
    key: "appointments",
    title: "Appointments",
    icon: CalendarDays,
    description:
      "Review the appointment queue by patient, doctor, and booking status.",
    columns: ["Patient", "Doctor", "Scheduled for"],
    add: {
      title: "Draft sample appointment",
      button: "Draft appointment",
      initialStatus: "Draft",
      prefix: "APT",
      valueType: "datetime-local",
    },
    records: rows(
      [
        "APT-101",
        "Jamie Rivera",
        "Dr. Noor Rowan",
        "11 Dec 2026, 09:00",
        "Confirmed",
      ],
      [
        "APT-102",
        "Alex Morgan",
        "Dr. Robin Lane",
        "11 Dec 2026, 09:30",
        "Checked in",
      ],
      [
        "APT-103",
        "Drew Monroe",
        "Dr. Noor Rowan",
        "11 Dec 2026, 10:15",
        "Scheduled",
      ],
      [
        "APT-104",
        "Sam Bell",
        "Dr. Robin Lane",
        "11 Dec 2026, 11:00",
        "Cancelled",
      ],
      [
        "APT-105",
        "Blair Flynn",
        "Dr. Kai Brooks",
        "12 Dec 2026, 10:00",
        "Scheduled",
      ],
    ),
  },
  {
    key: "medical-records",
    title: "Medical records",
    icon: ClipboardList,
    description:
      "Track documentation completion with encounter references and operational status.",
    columns: ["Document category", "Care unit", "Last updated"],
    records: rows(
      [
        "ENC-201",
        "Outpatient visit summary",
        "Outpatient care",
        "11 Dec 2026",
        "In progress",
      ],
      [
        "ENC-202",
        "Discharge documentation",
        "Inpatient care",
        "11 Dec 2026",
        "Completed",
      ],
      [
        "ENC-203",
        "Follow-up documentation",
        "Outpatient care",
        "10 Dec 2026",
        "Pending review",
      ],
    ),
  },
  {
    key: "laboratory",
    title: "Laboratory",
    icon: FlaskConical,
    description: "Monitor sample queue workload and turnaround status.",
    columns: ["Work queue", "Section", "Outstanding samples"],
    records: rows(
      ["LAB-101", "Morning collection", "Haematology", "8", "In progress"],
      [
        "LAB-102",
        "Routine processing",
        "Clinical chemistry",
        "6",
        "Pending review",
      ],
      ["LAB-103", "Completed batch", "Specimen collection", "0", "Completed"],
    ),
  },
  {
    key: "pharmacy",
    title: "Pharmacy",
    icon: Pill,
    description: "Review operational dispensing and stock review queues.",
    columns: ["Queue", "Service point", "Open items"],
    records: rows(
      [
        "PH-101",
        "Dispensing review",
        "Outpatient pharmacy",
        "6",
        "In progress",
      ],
      ["PH-102", "Batch verification", "Main pharmacy", "3", "Pending review"],
      ["PH-103", "End-of-shift checks", "Main pharmacy", "0", "Completed"],
    ),
  },
  {
    key: "inventory",
    title: "Inventory",
    icon: Package,
    description:
      "Review sample supplies, storage areas, and stock availability.",
    columns: ["Item", "Storage area", "On hand"],
    records: rows(
      [
        "STK-101",
        "Nitrile examination gloves",
        "Central stores",
        "420 boxes",
        "In stock",
      ],
      [
        "STK-102",
        "Sterile dressing packs",
        "Outpatient stores",
        "14 packs",
        "Low stock",
      ],
      [
        "STK-103",
        "Specimen transport bags",
        "Diagnostics stores",
        "0 boxes",
        "Out of stock",
      ],
      [
        "STK-104",
        "Protective face shields",
        "Central stores",
        "80 units",
        "In stock",
      ],
    ),
  },
  {
    key: "billing",
    title: "Billing",
    icon: Receipt,
    description:
      "Review synthetic invoice amounts and collection status by service area.",
    columns: ["Invoice category", "Service area", "Amount (USD)"],
    records: rows(
      ["INV-101", "Consultation invoice", "Outpatient care", "120.00", "Paid"],
      ["INV-102", "Diagnostics invoice", "Laboratory", "75.00", "Open"],
      [
        "INV-103",
        "Combined visit charges",
        "Outpatient care",
        "240.00",
        "Partially paid",
      ],
    ),
  },
  {
    key: "reports",
    title: "Reports",
    icon: ChartNoAxesCombined,
    description:
      "Inspect sample operational report snapshots and their reporting periods.",
    columns: ["Report", "Period", "Metric"],
    records: rows(
      [
        "REP-101",
        "Appointment activity",
        "11 Dec 2026",
        "4 scheduled or completed",
        "Available",
      ],
      [
        "REP-102",
        "Department roster",
        "December 2026",
        "4 departments",
        "Available",
      ],
      [
        "REP-103",
        "Stock exceptions",
        "11 Dec 2026",
        "2 exceptions",
        "Available",
      ],
    ),
  },
] as const satisfies readonly WorkspaceModule[];

export type HospitalModule = WorkspaceModule;
export type ModuleKey = (typeof modules)[number]["key"];
export type Capability =
  | "dashboard"
  | ModuleKey
  | "settings"
  | "draft-appointments"
  | "draft-patients";

export const sidebarItems = [
  { key: "dashboard", title: "Dashboard", icon: BedDouble, href: hospitalRoot },
  ...modules.map((module) => ({
    key: module.key,
    title: module.title,
    icon: module.icon,
    href: hospitalRoot + "/" + module.key,
  })),
  {
    key: "settings",
    title: "Hospital settings",
    icon: Settings,
    href: hospitalRoot + "/settings",
  },
] as const;

const frontDesk = [
  "dashboard",
  "doctors",
  "patients",
  "appointments",
  "draft-appointments",
  "draft-patients",
] as const;
const operations = [
  "dashboard",
  ...modules.map(({ key }) => key),
  "settings",
] as const;
export const profiles = {
  operations: {
    name: "Hospital administrator",
    capabilities: new Set<Capability>(operations),
  },
  frontDesk: {
    name: "Front desk",
    capabilities: new Set<Capability>(frontDesk),
  },
};

export type Profile = keyof typeof profiles;

export const statusTones: Record<string, "success" | "warning" | "danger"> = {
  Active: "success",
  Available: "success",
  "In stock": "success",
  Paid: "success",
  Completed: "success",
  "Checked in": "success",
  Confirmed: "success",
  Invited: "warning",
  "In progress": "warning",
  "Pending review": "warning",
  "Low stock": "warning",
  Open: "warning",
  "Partially paid": "warning",
  Cancelled: "danger",
  "Out of stock": "danger",
};

export const dashboardLinks = {
  appointments: CalendarDays,
  inventory: Package,
  reports: BookOpenText,
  staff: BadgeCheck,
} as const;
