import type { ReactNode } from "react";
import { Breadcrumbs, PageHeader } from "@/components/layout/app-layout";
import { StatusBadge } from "@/components/ui/feedback";
import { hospitalRoot, statusTones } from "./hospital-data";

export function HospitalPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="grid gap-3">
      <Breadcrumbs
        items={[{ label: "Hospital", to: hospitalRoot }, { label: title }]}
      />
      <PageHeader title={title} description={description} actions={actions} />
    </div>
  );
}

export function RecordStatus({ status }: { status: string }) {
  const tone = statusTones[status];
  return <StatusBadge {...(tone ? { tone } : {})}>{status}</StatusBadge>;
}
