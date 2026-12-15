import {
  createContext,
  use,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { HospitalDraft, PlatformSettings } from "@medaxis/validation";
import {
  ToastNotifications,
  type ToastMessage,
} from "@/components/ui/overlays";
import {
  demoAudit,
  demoHospitals,
  initialSettings,
  type AuditEntry,
  type Hospital,
} from "./demo-data";

type DemoState = {
  hospitals: Hospital[];
  audit: AuditEntry[];
  settings: PlatformSettings;
};
type Change =
  | { kind: "register"; hospital: Hospital }
  | { kind: "status"; id: string; status: Hospital["status"] }
  | { kind: "settings"; settings: PlatformSettings };
type DemoAction = Change & { time: string; auditId: string };

function reduceDemo(state: DemoState, change: DemoAction): DemoState {
  const record = (action: AuditEntry["action"], target: string) => [
    {
      id: change.auditId,
      time: change.time,
      actor: "Demo operator",
      action,
      target,
    },
    ...state.audit,
  ];
  switch (change.kind) {
    case "register":
      if (state.hospitals.some((row) => row.code === change.hospital.code))
        return state;
      return {
        ...state,
        hospitals: [change.hospital, ...state.hospitals],
        audit: record("Hospital registered", change.hospital.name),
      };
    case "status": {
      const hospital = state.hospitals.find((row) => row.id === change.id);
      if (!hospital || hospital.status === change.status) return state;
      return {
        ...state,
        hospitals: state.hospitals.map((row) =>
          row.id === change.id ? { ...row, status: change.status } : row,
        ),
        audit: record(
          change.status === "Active"
            ? "Hospital activated"
            : "Hospital suspended",
          hospital.name,
        ),
      };
    }
    case "settings":
      return {
        ...state,
        settings: change.settings,
        audit: record("Settings updated", "Platform settings"),
      };
  }
}

type DemoContext = DemoState & {
  registerHospital: (draft: HospitalDraft) => string | undefined;
  setHospitalStatus: (id: string, status: Hospital["status"]) => void;
  updateSettings: (settings: PlatformSettings) => void;
};

const PlatformDemoContext = createContext<DemoContext | null>(null);

export function usePlatformDemo() {
  const context = use(PlatformDemoContext);
  if (!context) throw new Error("Platform demo provider is required.");
  return context;
}

export function PlatformDemoProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reduceDemo, {
    hospitals: demoHospitals,
    audit: demoAudit,
    settings: initialSettings,
  });
  const [messages, setMessages] = useState<ToastMessage[]>([]);
  const lastToast = useRef(0);

  function apply(change: Change, title: string, description: string) {
    dispatch({
      ...change,
      time: new Date().toISOString(),
      auditId: crypto.randomUUID(),
    });
    const id = ++lastToast.current;
    setMessages((current) => [
      ...current.slice(-2),
      { id, title, description },
    ]);
  }

  const context: DemoContext = {
    ...state,
    registerHospital(draft) {
      if (state.hospitals.some((row) => row.code === draft.code)) return;
      const id = crypto.randomUUID();
      const hospital: Hospital = {
        ...draft,
        id,
        status: "Active",
        registeredAt: new Date().toISOString(),
        users: 0,
        patients: 0,
      };
      apply(
        { kind: "register", hospital },
        "Hospital added to the demo",
        "The administrator details were included as sample data. No invitation was sent.",
      );
      return id;
    },
    setHospitalStatus(id, status) {
      apply(
        { kind: "status", id, status },
        "Demo status updated",
        "The sample hospital is now " + status.toLowerCase() + ".",
      );
    },
    updateSettings(settings) {
      apply(
        { kind: "settings", settings },
        "Demo settings applied",
        "These settings apply to this preview until it is reloaded.",
      );
    },
  };
  return (
    <PlatformDemoContext value={context}>
      <ToastNotifications
        messages={messages}
        dismiss={(id) =>
          setMessages((current) =>
            current.filter((message) => message.id !== id),
          )
        }
      >
        {children}
      </ToastNotifications>
    </PlatformDemoContext>
  );
}
