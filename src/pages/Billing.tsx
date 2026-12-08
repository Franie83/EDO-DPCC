import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { WorkspaceLayout } from "../components/Layout";
import { CheckoutModal } from "../components/CheckoutModal";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";

interface PaymentRow {
  id: number;
  fee_item_name: string;
  staff_count_snapshot: number;
  tier_snapshot: string;
  amount: number;
  vat: number;
  total_amount: number;
  payment_provider: string;
  reference: string;
  status: string;
  paid_at: string | null;
  created_at: string;
}

export default function Billing() {
  const { org, currentFee, hasPaidAccess } = useAuthStore();
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const loadPayments = () => {
    api.get("/api/payments").then((r) => setPayments(r.data)).catch(() => {});
  };

  useEffect(() => {
    loadPayments();
  }, []);

  const downloadReceipt = async (ref: string) => {
    const res = await api.get(`/api/payments/${ref}/receipt`, { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edo_mcde_receipt_${ref}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <WorkspaceLayout
      breadcrumb="Workspace / Billing & Receipts"
      title="Compliance Fee & Payment History"
      action={
        <button
          disabled={!currentFee}
          onClick={() => setCheckoutOpen(true)}
          className="rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40] disabled:opacity-50 whitespace-nowrap"
        >
          New Payment
        </button>
      }
    >
      <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#3B5E4A]">Current Organisation Tier</p>
            <p className="mt-1 font-display text-xl font-bold text-[#0A2E1A] tabular-nums">
              {currentFee
                ? `${org?.number_of_staff ?? 1} staff · ${currentFee.tier_matched} — ₦${currentFee.amount.toLocaleString("en-NG")}`
                : `${org?.number_of_staff ?? 1} staff · No active fee item configured`}
            </p>
            <p className="mt-1 text-xs text-[#3B5E4A]">
              Status: {hasPaidAccess ? "Paid & Active" : "Pending Payment"} · Updating staff count in Organisation Profile recalculates your next checkout automatically.
            </p>
          </div>
          <button
            disabled={!currentFee}
            onClick={() => setCheckoutOpen(true)}
            className="rounded-lg bg-[#008751] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#006B40] disabled:opacity-50"
          >
            Checkout Now
          </button>
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-[#D9EAE0] bg-white p-6 overflow-x-auto">
        <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Payment History &amp; Receipts</h2>
        <table className="mt-4 w-full min-w-[700px] text-left text-xs tabular-nums">
          <thead className="border-b border-[#D9EAE0] text-[#3B5E4A]">
            <tr>
              <th className="py-2.5 pr-4 font-semibold">Reference</th>
              <th className="py-2.5 pr-4 font-semibold">Service</th>
              <th className="py-2.5 pr-4 font-semibold">Tier Snapshot</th>
              <th className="py-2.5 pr-4 font-semibold">Total (NGN)</th>
              <th className="py-2.5 pr-4 font-semibold">Provider</th>
              <th className="py-2.5 pr-4 font-semibold">Status</th>
              <th className="py-2.5 font-semibold">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9EAE0]">
            {payments.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#3B5E4A]">
                  No payment records yet.
                </td>
              </tr>
            ) : (
              payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 pr-4 font-mono font-medium">{p.reference}</td>
                  <td className="py-3 pr-4">{p.fee_item_name}</td>
                  <td className="py-3 pr-4 text-[#3B5E4A]">
                    {p.tier_snapshot} ({p.staff_count_snapshot} staff)
                  </td>
                  <td className="py-3 pr-4 font-mono font-semibold">₦{p.total_amount.toLocaleString("en-NG")}</td>
                  <td className="py-3 pr-4 uppercase">{p.payment_provider === "mock" ? "TEST (MOCK)" : "PAYSTACK"}</td>
                  <td className={`py-3 pr-4 font-semibold ${p.status === "success" ? "text-[#008751]" : "text-[#E4002B]"}`}>
                    {p.status}
                  </td>
                  <td className="py-3">
                    <button
                      onClick={() => downloadReceipt(p.reference)}
                      className="inline-flex items-center gap-1 font-semibold text-[#008751] hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>PDF</span>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <CheckoutModal
        open={checkoutOpen}
        onClose={() => {
          setCheckoutOpen(false);
          loadPayments();
        }}
      />
    </WorkspaceLayout>
  );
}
