import type { ReactNode } from "react";
import { Breadcrumbs, PageHeader } from "@/components/layout/app-layout";
import { StatusBadge } from "@/components/ui/feedback";
import type { Hospital } from "./demo-data";

export {
  LinkButton,
  Panel,
  linkFocus,
} from "@/components/layout/workspace-content";

export const platformPath = "/platform";
export const hospitalDirectoryPath = platformPath + "/hospitals";
export const createHospitalPath = hospitalDirectoryPath + "/new";
export const hospitalPath = (id: string) => hospitalDirectoryPath + "/" + id;

export function PlatformPageHeader({
  title,
  description,
  actions,
  parent,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  parent?: { label: string; to: string };
}) {
  return (
    <div className="grid gap-3">
      <Breadcrumbs
        items={[
          { label: "Platform", to: platformPath },
          ...(parent ? [parent] : []),
          { label: title },
        ]}
      />
      <PageHeader title={title} description={description} actions={actions} />
    </div>
  );
}

export function HospitalStatus({ value }: { value: Hospital["status"] }) {
  return (
    <StatusBadge tone={value === "Active" ? "success" : "danger"}>
      {value}
    </StatusBadge>
  );
}
