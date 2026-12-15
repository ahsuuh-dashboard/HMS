import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate, Route, Routes, useNavigate, useParams } from "react-router";
import {
  objectIdSchema,
  paymentInput,
  paymentMethod,
  refundInput,
  type Invoice,
} from "@medaxis/validation";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass } from "@/components/ui/fields";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import type { PatientAccess } from "@/features/patients/patient-api";
import { statusText, useCursor, utcDate } from "@/features/scheduling/shared";
import {
  Field,
  MutationForm,
  NumberInput,
  Pager,
  QueryState,
  Section,
  TextInput,
  stockText,
} from "@/features/pharmacy/shared";
import { ApiError } from "@/lib/api";
import * as api from "./billing-api";
import { IssueInvoice } from "./issue";

const root = "/billing";
const invoicePath = (id: string) => root + "/invoices/" + id;
function money(value: number, currency: string) {
  const formatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  });
  return formatter.format(
    value / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2),
  );
}
function Amount({
  label,
  value,
  currency,
}: {
  label: string;
  value: number;
  currency: string;
}) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium">{money(value, currency)}</dd>
    </div>
  );
}
function InvoiceSummary({ invoice }: { invoice: Invoice }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-4">
      <Amount
        label="Subtotal"
        value={invoice.subtotalMinor}
        currency={invoice.currency}
      />
      <Amount
        label="Discount"
        value={invoice.discountMinor}
        currency={invoice.currency}
      />
      <Amount
        label="Paid after refunds"
        value={invoice.paidMinor}
        currency={invoice.currency}
      />
      <Amount
        label="Outstanding"
        value={invoice.balanceMinor}
        currency={invoice.currency}
      />
    </dl>
  );
}
function Directory({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: [...api.key(access), "invoices", cursor.after],
    queryFn: ({ signal }) => api.invoices(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      {access.permissions.includes("billing.manage") && (
        <IssueInvoice
          access={access}
          onIssued={(record) => void navigate(invoicePath(record.id))}
        />
      )}
      <Section title="Patient invoices">
        <QueryState
          pending={query.isPending}
          error={query.error}
          empty={query.data?.items.length === 0}
          retry={() => void query.refetch()}
        />
        <ul className="divide-y divide-border">
          {query.data?.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0 break-words">
                <p className="font-medium">
                  {item.patientName} · {item.patientNumber}
                </p>
                <p className="text-sm text-muted-foreground">
                  {utcDate(item.createdAt)} ·{" "}
                  {money(item.balanceMinor, item.currency)} outstanding
                </p>
              </div>
              <LinkButton secondary to={invoicePath(item.id)}>
                Open invoice
              </LinkButton>
            </li>
          ))}
        </ul>
        <Pager cursor={cursor} next={query.data?.nextCursor} />
      </Section>
    </>
  );
}
function Detail({ access, id }: { access: PatientAccess; id: string }) {
  const p = useCursor(),
    r = useCursor();
  const [refunding, setRefunding] = useState("");
  const query = useQuery({
    queryKey: [...api.key(access), "detail", id, p.after, r.after],
    queryFn: ({ signal }) => api.detail(access, id, p.after, r.after, signal),
    gcTime: 0,
    retry: false,
  });
  if (!query.data)
    return (
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  const { invoice, payments, refunds, paymentNext, refundNext } = query.data;
  return (
    <>
      <Section title={invoice.patientName + " · " + invoice.patientNumber}>
        <p className="break-all text-sm text-muted-foreground">Invoice {id}</p>
        <ul className="divide-y divide-border">
          {invoice.lines.map((line) => (
            <li
              key={line.kind + line.sourceId}
              className="flex flex-wrap justify-between gap-2 py-2"
            >
              <span>{line.description}</span>
              <span>{money(line.amountMinor, invoice.currency)}</span>
            </li>
          ))}
        </ul>
        <InvoiceSummary invoice={invoice} />
      </Section>
      {access.permissions.includes("billing.manage") && (
        <Section title="Record an external payment">
          <MutationForm
            access={access}
            invalidateKey={api.key(access)}
            label="Record payment"
            success="Payment recorded."
            disabled={invoice.balanceMinor === 0}
            onCommit={(form, key) =>
              api.pay(
                access,
                id,
                paymentInput.parse({
                  key,
                  amountMinor: Number(form.get("amount")),
                  method: form.get("method"),
                  reference: stockText(form, "reference"),
                }),
              )
            }
          >
            <NumberInput
              name="amount"
              label={"Amount in " + invoice.currency + " minor units"}
              max={Math.max(1, invoice.balanceMinor)}
            />
            <Field label="Payment method">
              <select name="method" required className={fieldClass}>
                <option value="">Choose method</option>
                {paymentMethod.options.map((method) => (
                  <option key={method} value={method}>
                    {statusText(method)}
                  </option>
                ))}
              </select>
            </Field>
            <TextInput
              name="reference"
              label="External payment reference"
              required={false}
            />
          </MutationForm>
        </Section>
      )}
      <Section title="Payments and receipts">
        {!payments.length && (
          <p className="text-sm text-muted-foreground">
            No payments recorded on this page.
          </p>
        )}
        <ul className="divide-y divide-border">
          {payments.map((payment) => {
            const remaining = payment.amountMinor - payment.refundedMinor;
            return (
              <li key={payment.id} className="grid gap-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {money(payment.amountMinor, invoice.currency)} ·{" "}
                      {statusText(payment.method)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {utcDate(payment.createdAt)} ·{" "}
                      {money(payment.refundedMinor, invoice.currency)} refunded
                    </p>
                  </div>
                  <LinkButton
                    to={invoicePath(id) + "/receipt/" + payment.id}
                    secondary
                  >
                    Open receipt
                  </LinkButton>
                </div>
                {access.permissions.includes("billing.refund") &&
                  (remaining > 0 || refunding === payment.id) && (
                    <>
                      <SecondaryButton
                        className="w-fit"
                        aria-expanded={refunding === payment.id}
                        onClick={() =>
                          setRefunding(
                            refunding === payment.id ? "" : payment.id,
                          )
                        }
                      >
                        {refunding === payment.id
                          ? "Close refund"
                          : "Record external refund"}
                      </SecondaryButton>
                      {refunding === payment.id && (
                        <MutationForm
                          access={access}
                          invalidateKey={api.key(access)}
                          label="Record refund"
                          success="Refund recorded."
                          disabled={remaining === 0}
                          onCommit={(form, key) =>
                            api.refund(
                              access,
                              id,
                              refundInput.parse({
                                key,
                                paymentId: payment.id,
                                amountMinor: Number(form.get("amount")),
                                reason: stockText(form, "reason"),
                                reference: stockText(form, "reference"),
                              }),
                            )
                          }
                        >
                          <NumberInput
                            name="amount"
                            label={
                              "Refund in " + invoice.currency + " minor units"
                            }
                            max={Math.max(1, remaining)}
                          />
                          <TextInput
                            name="reason"
                            label="Refund reason"
                            max={300}
                          />
                          <TextInput
                            name="reference"
                            label="External refund reference"
                            required={false}
                          />
                        </MutationForm>
                      )}
                    </>
                  )}
              </li>
            );
          })}
        </ul>
        <Pager cursor={p} next={paymentNext} />
      </Section>
      <Section title="Refund history">
        {!refunds.length && (
          <p className="text-sm text-muted-foreground">
            No refunds recorded on this page.
          </p>
        )}
        <ul className="divide-y divide-border">
          {refunds.map((row) => (
            <li key={row.id} className="grid gap-1 break-words py-3">
              <p className="font-medium">
                {money(row.amountMinor, invoice.currency)} ·{" "}
                {utcDate(row.createdAt)}
              </p>
              <p className="text-sm text-muted-foreground">
                {row.reason}
                {row.reference && " · " + row.reference}
              </p>
            </li>
          ))}
        </ul>
        <Pager cursor={r} next={refundNext} />
      </Section>
    </>
  );
}
function Receipt({
  access,
  id,
  paymentId,
}: {
  access: PatientAccess;
  id: string;
  paymentId: string;
}) {
  const query = useQuery({
    queryKey: [...api.key(access), "receipt", id, paymentId],
    queryFn: ({ signal }) => api.receipt(access, id, paymentId, signal),
    gcTime: 0,
    retry: false,
  });
  if (!query.data)
    return (
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  const { invoice, payment, hospitalName } = query.data;
  return (
    <>
      <div className="flex flex-wrap gap-2 print:hidden">
        <LinkButton to={invoicePath(id)} secondary>
          Back to invoice
        </LinkButton>
        <PrimaryButton onClick={() => window.print()}>
          Print receipt
        </PrimaryButton>
      </div>
      <section className="grid gap-4 rounded-md border border-border bg-card p-5 print:border-0 print:p-0">
        <PageHeader title="Payment receipt" description={hospitalName} />
        <p className="font-semibold">
          {invoice.patientName} · {invoice.patientNumber}
        </p>
        <p className="break-all text-sm">
          Receipt {payment.id}
          <br />
          Invoice {invoice.id}
        </p>
        <p>
          {utcDate(payment.createdAt)} · {statusText(payment.method)}
          {payment.reference && " · " + payment.reference}
        </p>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Amount
            label="Payment received"
            value={payment.amountMinor}
            currency={invoice.currency}
          />
          <Amount
            label="Refunds against this payment"
            value={payment.refundedMinor}
            currency={invoice.currency}
          />
          <Amount
            label="Current invoice balance"
            value={invoice.balanceMinor}
            currency={invoice.currency}
          />
        </dl>
      </section>
    </>
  );
}
function Revenue({ access }: { access: PatientAccess }) {
  const [date, setDate] = useState("");
  const query = useQuery({
    queryKey: [...api.key(access), "revenue", date],
    queryFn: ({ signal }) => api.revenue(access, date, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Daily revenue">
      <div className="max-w-xs">
        <Field label="Hospital business date">
          <input
            className={fieldClass}
            type="date"
            value={date || query.data?.date || ""}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
      </div>
      <QueryState
        pending={query.isPending}
        error={query.error}
        empty={query.data?.items.length === 0}
        retry={() => void query.refetch()}
      />
      {query.data?.items.map((row) => (
        <dl
          key={row.currency}
          className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3"
        >
          <Amount
            label={"Payments (" + row.currency + ")"}
            value={row.paymentsMinor}
            currency={row.currency}
          />
          <Amount
            label="Refunds"
            value={row.refundsMinor}
            currency={row.currency}
          />
          <Amount
            label="Net revenue"
            value={row.netMinor}
            currency={row.currency}
          />
        </dl>
      ))}
    </Section>
  );
}
function InvoiceRoute({
  access,
  printable = false,
}: {
  access: PatientAccess;
  printable?: boolean;
}) {
  const { id, paymentId } = useParams();
  if (
    !objectIdSchema.safeParse(id).success ||
    !id ||
    (printable && (!paymentId || !objectIdSchema.safeParse(paymentId).success))
  )
    return <p role="alert">Billing record unavailable.</p>;
  return printable && paymentId ? (
    <Receipt access={access} id={id} paymentId={paymentId} />
  ) : (
    <Detail key={id} access={access} id={id} />
  );
}
function Workspace({ access }: { access: PatientAccess }) {
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 sm:px-8 print:block print:max-w-none print:p-0">
      <div className="grid gap-3 print:hidden">
        <PageHeader
          title="Billing and accounting"
          description={access.tenant.hospitalName}
        />
        <nav className="flex flex-wrap gap-2" aria-label="Billing sections">
          <LinkButton secondary to="/auth/account">
            Back to account
          </LinkButton>
          <LinkButton secondary to={root}>
            Invoices
          </LinkButton>
          <LinkButton secondary to={root + "/revenue"}>
            Daily revenue
          </LinkButton>
        </nav>
      </div>
      <Routes>
        <Route index element={<Directory access={access} />} />
        <Route path="revenue" element={<Revenue access={access} />} />
        <Route path="invoices/:id" element={<InvoiceRoute access={access} />} />
        <Route
          path="invoices/:id/receipt/:paymentId"
          element={<InvoiceRoute access={access} printable />}
        />
      </Routes>
    </main>
  );
}
export default function Billing() {
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    retry: false,
    refetchOnMount: "always",
  });
  if (query.error instanceof ApiError && query.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  if (!query.data)
    return (
      <main className="mx-auto max-w-3xl p-6">
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </main>
    );
  const account = query.data;
  if (!account.tenant || !account.permissions.includes("billing.view"))
    return (
      <main className="mx-auto grid max-w-3xl gap-4 p-6">
        <PageHeader title="Billing access required" />
        <div>
          <LinkButton to="/auth/account">Back to account</LinkButton>
        </div>
      </main>
    );
  return (
    <Workspace
      key={account.tenant.membershipId}
      access={{
        tenant: account.tenant,
        csrfToken: account.csrfToken,
        permissions: account.permissions,
      }}
    />
  );
}
