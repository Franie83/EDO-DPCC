import { useEffect, useState } from "react";
import { X, CheckCircle2, AlertTriangle } from "lucide-react";
import { api } from "../lib/api";
import { FeeCalculation, useAuthStore } from "../store/authStore";

interface FeeItemOption {
  id: number;
  name: string;
  description: string;
  pricing_type: string;
  applies_to: string;
}

export function CheckoutModal({
  open,
  onClose,
  initialFeeItemId,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  initialFeeItemId?: number;
  onSuccess?: () => void | Promise<void>;
}) {
  const { org, fetchOrgContext } = useAuthStore();
  const [feeItems, setFeeItems] = useState<FeeItemOption[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialFeeItemId ?? null);
  const [calc, setCalc] = useState<FeeCalculation | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ status: string; reference: string; mode: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setError(null);
    setCalc(null);
    api.get("/api/pricing/fee-items").then((res) => {
      const items = res.data.filter((x: FeeItemOption & { is_active: boolean }) => x.is_active);
      setFeeItems(items);
      if (initialFeeItemId && items.some((i: FeeItemOption) => i.id === initialFeeItemId)) {
        setSelectedId(initialFeeItemId);
      } else if (items[0]) {
        setSelectedId(items[0].id);
      } else {
        setSelectedId(null);
      }
    });
  }, [open, initialFeeItemId]);

  useEffect(() => {
    if (!open || !selectedId) {
      setCalc(null);
      return;
    }
    api
      .post("/api/pricing/calculate", { org_id: org?.id, fee_item_id: selectedId })
      .then((res) => setCalc(res.data))
      .catch(() => setCalc(null));
  }, [open, selectedId, org?.id, org?.number_of_staff]);

  if (!open) return null;

  const handlePay = async (simulateFail = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.post("/api/payments/initialize", {
        fee_item_id: selectedId,
        simulate_fail: simulateFail,
      });
      if (res.data.mode === "mock") {
        setResult({ status: res.data.status, reference: res.data.reference, mode: "mock" });
        if (res.data.status === "success") {
          await fetchOrgContext();
          await onSuccess?.();
        }
      } else if (res.data.authorization_url) {
        window.location.href = res.data.authorization_url;
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Payment failed.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A2E1A]/40 p-4">
      <div className="w-full max-w-lg rounded-xl border border-[#D9EAE0] bg-white p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#D9EAE0] pb-4">
          <div>
            <p className="text-xs font-medium text-[#008751]">Edo State MCDE Compliance Checkout</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-[#0A2E1A]">Service Fee &amp; Payment</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-[#3B5E4A] hover:bg-[#F8FFF9]" aria-label="Close checkout">
            <X className="h-4 w-4" />
          </button>
        </div>

        {calc?.payment_mode === "mock" && (
          <div className="mt-4 rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] px-4 py-2.5 text-xs font-medium text-[#0A2E1A]">
            TEST MODE — Mock Payment Active (No real card charge; recorded as TEST in Admin ledger)
          </div>
        )}

        <div className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#3B5E4A]">Select Compliance Service</label>
            <select
              value={selectedId ?? ""}
              onChange={(e) => setSelectedId(e.target.value ? Number(e.target.value) : null)}
              disabled={feeItems.length === 0}
              className="mt-1.5 w-full rounded-lg border border-[#D9EAE0] bg-white px-3 py-2.5 text-sm text-[#0A2E1A] focus:border-[#008751] focus:outline-none disabled:opacity-60"
            >
              {feeItems.length === 0 ? (
                <option value="">No active fee items configured</option>
              ) : (
                feeItems.map((fi) => (
                  <option key={fi.id} value={fi.id}>
                    {fi.name} ({fi.applies_to})
                  </option>
                ))
              )}
            </select>
          </div>

          {calc && (
            <div className="rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] p-4 text-sm space-y-2 tabular-nums">
              <div className="flex justify-between text-[#3B5E4A]">
                <span>Staff Count Tier ({calc.staff_count} staff)</span>
                <span className="font-medium text-[#0A2E1A]">{calc.tier_matched}</span>
              </div>
              <div className="flex justify-between text-[#3B5E4A]">
                <span>Service Fee</span>
                <span className="font-mono">₦{calc.amount.toLocaleString("en-NG")}</span>
              </div>
              <div className="flex justify-between text-[#3B5E4A]">
                <span>VAT (7.5%)</span>
                <span className="font-mono">₦{calc.vat.toLocaleString("en-NG")}</span>
              </div>
              <div className="flex justify-between border-t border-[#D9EAE0] pt-2 font-semibold text-[#0A2E1A]">
                <span>Total Payable</span>
                <span className="font-mono text-base text-[#008751]">₦{calc.total_amount.toLocaleString("en-NG")}</span>
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-[#E4002B]/30 bg-[#E4002B]/5 p-3 text-xs text-[#E4002B]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result ? (
            <div
              className={`rounded-lg border p-4 text-sm ${
                result.status === "success"
                  ? "border-[#008751]/30 bg-[#F8FFF9] text-[#0A2E1A]"
                  : "border-[#E4002B]/30 bg-[#E4002B]/5 text-[#E4002B]"
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {result.status === "success" ? <CheckCircle2 className="h-4 w-4 text-[#008751]" /> : <AlertTriangle className="h-4 w-4" />}
                <span>{result.status === "success" ? "Payment Confirmed — Access Unlocked" : "Simulated Payment Failed"}</span>
              </div>
              <p className="mt-1 font-mono text-xs">Reference: {result.reference}</p>
              <button
                onClick={onClose}
                className="mt-4 w-full rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40]"
              >
                Continue to Workspace
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 pt-2">
              <button
                disabled={loading || !calc}
                onClick={() => handlePay(false)}
                className="w-full rounded-lg bg-[#008751] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#006B40] disabled:opacity-50"
              >
                {loading
                  ? "Processing..."
                  : calc?.payment_mode === "mock"
                  ? `Pay ₦${calc?.total_amount.toLocaleString("en-NG")} (Mock)`
                  : `Pay ₦${calc?.total_amount.toLocaleString("en-NG")} with Paystack`}
              </button>
              {calc?.payment_mode === "mock" && (
                <button
                  disabled={loading}
                  onClick={() => handlePay(true)}
                  className="w-full rounded-lg border border-[#E4002B]/40 px-4 py-2 text-xs font-medium text-[#E4002B] hover:bg-[#E4002B]/5"
                >
                  Simulate Failed Payment
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
