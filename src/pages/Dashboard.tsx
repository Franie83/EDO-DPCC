import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FileText, ShieldCheck, ArrowRight, Lock, CheckCircle2 } from "lucide-react";
import { WorkspaceLayout } from "../components/Layout";
import { ScoreGauge } from "../components/ScoreGauge";
import { CheckoutModal } from "../components/CheckoutModal";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";

interface PolicyItem {
  id: number;
  title: string;
  policy_type: string;
  version: number;
  created_at: string;
}

interface AssessmentItem {
  id: number;
  document_name: string;
  overall_score: number;
  grade: string;
  remediation: {
    fix_now_0_7_days?: Array<{ task: string; owner: string; ndpa_ref: string }>;
    fix_soon_7_30_days?: Array<{ task: string; owner: string; ndpa_ref: string }>;
  };
  created_at: string;
}

export default function Dashboard() {
  const { org, currentFee, hasPaidAccess, fetchOrgContext } = useAuthStore();
  const [policies, setPolicies] = useState<PolicyItem[]>([]);
  const [assessments, setAssessments] = useState<AssessmentItem[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  useEffect(() => {
    fetchOrgContext();
    api.get("/api/policies").then((r) => setPolicies(r.data)).catch(() => {});
    api.get("/api/assessments").then((r) => setAssessments(r.data)).catch(() => {});
  }, [fetchOrgContext]);

  const latestAssessment = assessments[0];
  const immediateTasks = latestAssessment?.remediation?.fix_now_0_7_days || [];

  return (
    <WorkspaceLayout
      breadcrumb="Workspace / Overview"
      title={org?.name || "Compliance Overview"}
      action={
        <Link
          to="/organisation"
          className="inline-flex items-center rounded-lg border border-[#D9EAE0] bg-white px-4 py-2 text-xs font-semibold text-[#0A2E1A] hover:border-[#008751] whitespace-nowrap shrink-0"
        >
          Edit Organisation Profile
        </Link>
      }
    >
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Compliance Score Card */}
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <p className="text-xs font-medium text-[#3B5E4A]">Latest NDPA Assessment</p>
          <div className="mt-4 flex justify-center">
            <ScoreGauge
              score={latestAssessment?.overall_score ?? 0}
              grade={latestAssessment?.grade ?? "No Assessment Yet"}
            />
          </div>
          <p className="mt-3 text-center text-xs text-[#3B5E4A] truncate">
            {latestAssessment ? latestAssessment.document_name : "Upload a policy to establish your baseline score."}
          </p>
          <Link
            to="/assessments"
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-[#D9EAE0] px-4 py-2 text-xs font-semibold text-[#0A2E1A] hover:border-[#008751]"
          >
            <ShieldCheck className="h-4 w-4 text-[#008751]" />
            <span>{latestAssessment ? "View Full Gap Report" : "Run First Assessment"}</span>
          </Link>
        </div>

        {/* Dynamic Staff-Based Fee Card */}
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#3B5E4A]">Your Applicable Fee</p>
              <span className="text-xs font-medium text-[#008751]">
                {hasPaidAccess ? "Access Active" : "Payment Required"}
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-semibold text-[#0A2E1A] tabular-nums">
              {currentFee ? `₦${currentFee.amount.toLocaleString("en-NG")}` : "No fee configured"}
            </p>
            <p className="mt-1 text-sm text-[#3B5E4A] tabular-nums">
              {currentFee
                ? `Based on ${org?.number_of_staff ?? 1} staff (${currentFee.tier_matched})`
                : "Configure an active fee item in Admin → Fee Items & Tiers."}
            </p>
            {org?.fee_override_amount !== null && org?.fee_override_amount !== undefined && (
              <p className="mt-2 text-xs text-[#008751]">
                MCDE fee override applied: {org.fee_override_reason}
              </p>
            )}
          </div>

          <div className="mt-6 flex items-center gap-3">
            <button
              disabled={!currentFee}
              onClick={() => setCheckoutOpen(true)}
              className="flex-1 rounded-lg bg-[#008751] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#006B40] disabled:opacity-50 whitespace-nowrap"
            >
              {hasPaidAccess
                ? "Pay / Renew Service"
                : currentFee
                ? `Pay ₦${currentFee.total_amount.toLocaleString("en-NG")} to Unlock`
                : "Fee Unavailable"}
            </button>
          </div>
        </div>

        {/* Next Actions */}
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-[#3B5E4A]">Compliance Actions</p>
            <h2 className="mt-1 font-display text-base font-semibold text-[#0A2E1A]">Generate or Audit Documents</h2>
            <div className="mt-4 space-y-2.5">
              <Link
                to="/policies"
                className="flex items-center justify-between rounded-lg border border-[#D9EAE0] px-4 py-2.5 text-sm font-medium text-[#0A2E1A] hover:border-[#008751]"
              >
                <span className="flex items-center gap-2">
                  {hasPaidAccess ? <FileText className="h-4 w-4 text-[#008751]" /> : <Lock className="h-4 w-4 text-[#E4002B]" />}
                  Generate External / Internal Policy
                </span>
                <ArrowRight className="h-4 w-4 text-[#3B5E4A]" />
              </Link>
              <Link
                to="/assessments"
                className="flex items-center justify-between rounded-lg border border-[#D9EAE0] px-4 py-2.5 text-sm font-medium text-[#0A2E1A] hover:border-[#008751]"
              >
                <span className="flex items-center gap-2">
                  {hasPaidAccess ? <ShieldCheck className="h-4 w-4 text-[#008751]" /> : <Lock className="h-4 w-4 text-[#E4002B]" />}
                  Upload &amp; Assess Existing Policy
                </span>
                <ArrowRight className="h-4 w-4 text-[#3B5E4A]" />
              </Link>
            </div>
          </div>
          <p className="mt-4 text-xs text-[#3B5E4A]">
            Grounded strictly in NDPA 2023 &amp; NDPC GAID verified source clauses.
          </p>
        </div>
      </div>

      {/* Policies & Immediate Remediation Grid */}
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Saved Policies ({policies.length})</h2>
            <Link to="/policies" className="text-xs font-semibold text-[#008751] hover:underline">
              Open Studio
            </Link>
          </div>
          <div className="mt-4 divide-y divide-[#D9EAE0]">
            {policies.length === 0 ? (
              <p className="py-6 text-sm text-[#3B5E4A]">No policies generated yet. Visit Policy Studio to draft your first NDPA policy.</p>
            ) : (
              policies.slice(0, 5).map((p) => (
                <div key={p.id} className="flex items-center justify-between py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-[#0A2E1A] truncate">{p.title}</p>
                    <p className="text-xs text-[#3B5E4A]">
                      {p.policy_type === "external" ? "External Notice" : "Internal Policy"} · v{p.version}
                    </p>
                  </div>
                  <Link to="/policies" className="text-xs font-semibold text-[#008751] hover:underline shrink-0">
                    Edit / Export
                  </Link>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Priority Remediation (0–7 Days)</h2>
            <Link to="/assessments" className="text-xs font-semibold text-[#008751] hover:underline">
              All Horizons
            </Link>
          </div>
          <div className="mt-4 divide-y divide-[#D9EAE0]">
            {immediateTasks.length === 0 ? (
              <div className="flex items-center gap-2 py-6 text-sm text-[#3B5E4A]">
                <CheckCircle2 className="h-4 w-4 text-[#008751]" />
                <span>No urgent gaps flagged yet.</span>
              </div>
            ) : (
              immediateTasks.map((t, idx) => (
                <div key={idx} className="py-3 text-sm">
                  <p className="font-medium text-[#0A2E1A]">{t.task}</p>
                  <p className="mt-1 text-xs text-[#3B5E4A]">
                    Owner: {t.owner} · {t.ndpa_ref}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <CheckoutModal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} />
    </WorkspaceLayout>
  );
}
