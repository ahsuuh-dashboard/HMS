import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { LinkButton, Panel } from "@/components/layout/workspace-content";
import { LoadingSkeleton } from "@/components/ui/feedback";
import { serviceName } from "@/features/public-care/booking-api";
import { Problem } from "./shared";
import {
  closeBookingRequest,
  fetchBookingRequests,
  scheduleKey,
  type ScheduleAccess,
} from "./scheduling-api";

export function BookingRequests({ access }: { access: ScheduleAccess }) {
  const [cursor, setCursor] = useState("");
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const key = [...scheduleKey(access), "booking-requests"];
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...key, cursor],
    queryFn: ({ signal }) => fetchBookingRequests(access, cursor, signal),
  });
  const close = useMutation({
    mutationFn: (reference: string) => closeBookingRequest(access, reference),
    onSuccess: async () => {
      setSelected("");
      setNotice("Request closed.");
      await client.invalidateQueries({ queryKey: key });
    },
  });

  return (
    <Panel title="Online booking requests">
      <p className="mb-4 text-sm text-muted-foreground">
        Follow up using the contact details below. Create an appointment in
        Scheduling after agreeing on a time, then close the request.
      </p>
      {["appointments.view", "doctors.view", "patients.view"].every(
        (permission) => access.permissions.includes(permission),
      ) && (
        <div className="mb-4">
          <LinkButton to="/scheduling/appointments/new">
            Create appointment
          </LinkButton>
        </div>
      )}
      {notice && (
        <p role="status" className="mb-3 text-sm text-primary">
          {notice}
        </p>
      )}
      {query.isPending ? (
        <LoadingSkeleton label="Loading booking requests" />
      ) : query.isError ? (
        <Problem error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {!query.data.items.length && (
            <p className="text-sm text-muted-foreground">
              No requests on this page.
            </p>
          )}
          <ul className="grid gap-3">
            {query.data.items.map((item) => (
              <li
                key={item.reference}
                className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-[1fr_auto]"
              >
                <div className="min-w-0">
                  <h3 className="font-semibold">
                    {item.name} · {serviceName[item.service]}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Received {new Date(item.receivedAt).toLocaleString()}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <a
                      className="break-all text-primary underline"
                      href={"mailto:" + encodeURIComponent(item.email)}
                    >
                      {item.email}
                    </a>
                    <a
                      className="text-primary underline"
                      href={"tel:" + item.phone}
                    >
                      {item.phone}
                    </a>
                  </div>
                  <p className="mt-2 break-all font-mono text-xs text-muted-foreground">
                    {item.reference}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  {selected === item.reference ? (
                    <>
                      <PrimaryButton
                        loading={close.isPending}
                        onClick={() => close.mutate(item.reference)}
                      >
                        Confirm close
                      </PrimaryButton>
                      <SecondaryButton
                        disabled={close.isPending}
                        onClick={() => {
                          setSelected("");
                          close.reset();
                        }}
                      >
                        Cancel
                      </SecondaryButton>
                    </>
                  ) : (
                    <SecondaryButton
                      disabled={close.isPending}
                      onClick={() => {
                        setSelected(item.reference);
                        setNotice("");
                        close.reset();
                      }}
                    >
                      Close request
                    </SecondaryButton>
                  )}
                  {selected === item.reference && close.isError && (
                    <p role="alert" className="text-sm text-destructive">
                      Could not close the request. Try again.
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2">
            {cursor && (
              <SecondaryButton
                disabled={close.isPending}
                onClick={() => {
                  setCursor("");
                  setSelected("");
                }}
              >
                First page
              </SecondaryButton>
            )}
            {query.data.nextCursor && (
              <SecondaryButton
                disabled={close.isPending}
                onClick={() => {
                  setCursor(query.data.nextCursor ?? "");
                  setSelected("");
                }}
              >
                Next page
              </SecondaryButton>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
