import { useEffect, useState } from "react";
import { PublicHeader, EdoFooter } from "../components/Layout";
import { StaffCalculatorWidget } from "../components/PageBlocks";
import { api } from "../lib/api";

interface FeeTier {
  id: number;
  min_staff: number;
  max_staff: number | null;
  price: number;
  label: string;
}

interface FeeItem {
  id: number;
  name: string;
  description: string;
  base_price: number;
  pricing_type: string;
  applies_to: string;
  is_active: boolean;
  tiers: FeeTier[];
}

export default function Pricing() {
  const [feeItems, setFeeItems] = useState<FeeItem[]>([]);
  const [pageContent, setPageContent] = useState({
    eyebrow: "MCDE Approved Fee Schedule",
    heading: "Transparent Staff-Based Compliance Pricing",
    introduction: "Fees automatically scale to your organisation's staff headcount. Enter your staff count below to preview your exact service fee before onboarding.",
  });

  useEffect(() => {
    api.get("/api/pricing/fee-items").then((r) => setFeeItems(r.data.filter((x: FeeItem) => x.is_active)));
    api.get("/api/system-pages/pricing").then((r) => {
      setPageContent({
        eyebrow: r.data.eyebrow || "MCDE Approved Fee Schedule",
        heading: r.data.heading || "Transparent Staff-Based Compliance Pricing",
        introduction: r.data.introduction || "Fees automatically scale to your organisation's staff headcount. Enter your staff count below to preview your exact service fee before onboarding.",
      });
    }).catch(() => {});
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FFF9]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12 space-y-10">
        <div>
          <p className="text-xs font-semibold text-[#008751]">{pageContent.eyebrow}</p>
          <h1 className="mt-2 font-display text-3xl font-bold text-[#0A2E1A]">{pageContent.heading}</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#3B5E4A]">
            {pageContent.introduction}
          </p>
        </div>

        <StaffCalculatorWidget />

        <div className="grid gap-6 md:grid-cols-3">
          {feeItems.length === 0 ? (
            <div className="md:col-span-3 rounded-xl border border-[#D9EAE0] bg-white p-6 text-sm text-[#3B5E4A]">
              No active compliance fee schedules have been published yet.
            </div>
          ) : (
            feeItems.map((fi) => (
              <div key={fi.id} className="rounded-xl border border-[#D9EAE0] bg-white p-6 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-medium text-[#008751]">{fi.applies_to}</p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-[#0A2E1A]">{fi.name}</h2>
                  <p className="mt-2 text-xs leading-relaxed text-[#3B5E4A]">{fi.description}</p>
                </div>
                <div className="mt-5 border-t border-[#D9EAE0] pt-4 text-xs tabular-nums">
                  {fi.pricing_type === "fixed" ? (
                    <p className="font-mono text-lg font-bold text-[#0A2E1A]">₦{fi.base_price.toLocaleString("en-NG")} (Fixed)</p>
                  ) : (
                    <div className="space-y-1.5">
                      {fi.tiers.map((t) => (
                        <div key={t.id} className="flex justify-between text-[#3B5E4A]">
                          <span>{t.label}</span>
                          <span className="font-mono font-semibold text-[#0A2E1A]">₦{t.price.toLocaleString("en-NG")}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </main>
      <EdoFooter />
    </div>
  );
}
