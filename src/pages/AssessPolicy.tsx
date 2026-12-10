import React, { useEffect, useState } from "react";
import { Upload, Wand2, Download, Lock } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { WorkspaceLayout } from "../components/Layout";
import { ScoreGauge } from "../components/ScoreGauge";
import { CheckoutModal } from "../components/CheckoutModal";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";

interface GapRow {
  control: string;
  policy_says: string;
  status: string;
  risk: string;
  ndpa_ref: string;
  recommended_fix: string;
}

interface ClauseComparison {
  ndpa_requirement: string;
  your_policy: string;
  recommendation: string;
}

interface RemediationTask {
  task: string;
  owner: string;
  ndpa_ref: string;
}

interface AssessmentRecord {
  id: number;
  document_name: string;
  policy_type: string;
  overall_score: number;
  grade: string;
  domain_scores: Record<string, number>;
  gaps: GapRow[];
  clause_comparisons: ClauseComparison[];
  remediation: {
    fix_now_0_7_days?: RemediationTask[];
    fix_soon_7_30_days?: RemediationTask[];
    improve_30_90_days?: RemediationTask[];
  };
  created_at: string;
}

export default function AssessPolicy() {
  const { hasPaidAccess, currentFee } = useAuthStore();
  const navigate = useNavigate();
  const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);
  const [selected, setSelected] = useState<AssessmentRecord | null>(null);
  const [policyType, setPolicyType] = useState<"external" | "internal">("external");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [pendingDownload, setPendingDownload] = useState(false);

  const loadAssessments = async () => {
    const res = await api.get("/api/assessments");
    setAssessments(res.data);
    if (res.data.length > 0 && !selected) {
      setSelected(res.data[0]);
    }
  };

  useEffect(() => {
    loadAssessments().catch(() => {});
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPaidAccess) {
      setCheckoutOpen(true);
      return;
    }
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("policy_type", policyType);
      const res = await api.post("/api/assessments/upload", fd);
      await loadAssessments();
      setSelected(res.data);
      setFile(null);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Assessment upload failed.";
      setError(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleOneClickFix = async () => {
    if (!selected) return;
    setFixing(true);
    setError(null);
    try {
      await api.post(`/api/assessments/${selected.id}/apply-fix`);
      navigate("/policies");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || "One-click remediation failed.";
      setError(msg);
    } finally {
      setFixing(false);
    }
  };

  const downloadPdfReport = async (afterPayment = false) => {
    if (!selected) return;
    if (!hasPaidAccess && !afterPayment) {
      setPendingDownload(true);
      setCheckoutOpen(true);
      return;
    }
    try {
      const res = await api.get(`/api/assessments/${selected.id}/report`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ndpa_assessment_${selected.id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 402) {
        setPendingDownload(true);
        setCheckoutOpen(true);
        return;
      }
      setError("Unable to download the assessment report. Please try again.");
    }
  };

  return (
    <WorkspaceLayout breadcrumb="Workspace / Policy Assessment" title="Upload & Assess Existing Policies">
      {/* Upload Bar */}
      <form onSubmit={handleUpload} className="rounded-xl border border-[#D9EAE0] bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[200px] flex-1">
            <label className="block text-xs font-medium text-[#3B5E4A]">Upload Existing Policy (PDF or DOCX, max 10MB)</label>
            <input
              type="file"
              accept=".pdf,.docx"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1.5 block w-full text-xs text-[#0A2E1A] file:mr-3 file:rounded-lg file:border file:border-[#D9EAE0] file:bg-[#F8FFF9] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0A2E1A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#3B5E4A]">Policy Category</label>
            <select
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value as "external" | "internal")}
              className="mt-1.5 rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-xs text-[#0A2E1A]"
            >
              <option value="external">External Privacy Policy</option>
              <option value="internal">Internal Data Protection Policy</option>
            </select>
          </div>
          <button
            disabled={uploading || !file}
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-[#008751] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#006B40] disabled:opacity-50 whitespace-nowrap"
          >
            {hasPaidAccess ? <Upload className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span>
              {uploading
                ? "Assessing Clauses..."
                : hasPaidAccess
                ? "Run NDPA Assessment"
                : currentFee
                ? `Pay ₦${currentFee.total_amount.toLocaleString("en-NG")} to Unlock`
                : "Pay to Unlock"}
            </span>
          </button>
        </div>
        {error && <p className="mt-3 text-xs text-[#E4002B]">{error}</p>}
      </form>

      {assessments.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          {assessments.map((a) => (
            <button
              key={a.id}
              onClick={() => setSelected(a)}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                selected?.id === a.id
                  ? "border-[#008751] bg-[#008751] text-white"
                  : "border-[#D9EAE0] bg-white text-[#0A2E1A] hover:border-[#008751]"
              }`}
            >
              {a.document_name} · {a.overall_score}%
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="mt-6 space-y-6">
          {/* Score & 12-Domain Bar Breakdown */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-4 rounded-xl border border-[#D9EAE0] bg-white p-6 flex flex-col items-center justify-between">
              <div className="text-center">
                <p className="text-xs font-medium text-[#3B5E4A]">{selected.document_name}</p>
                <div className="mt-4">
                  <ScoreGauge score={selected.overall_score} grade={selected.grade} />
                </div>
              </div>
              <div className="mt-6 flex w-full flex-col gap-2">
                <button
                  onClick={handleOneClickFix}
                  disabled={fixing}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#008751] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#006B40] disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>{fixing ? "Rewriting Policy..." : "One-Click Fix & Rewrite"}</span>
                </button>
                <button
                  onClick={() => downloadPdfReport()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#D9EAE0] px-4 py-2 text-xs font-semibold text-[#0A2E1A] hover:border-[#008751]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Executive PDF Report</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-8 rounded-xl border border-[#D9EAE0] bg-white p-6">
              <h2 className="font-display text-base font-semibold text-[#0A2E1A]">12-Domain NDPA &amp; GAID Scorecard</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {Object.entries(selected.domain_scores || {}).map(([domain, val]) => (
                  <div key={domain} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#0A2E1A]">{domain}</span>
                      <span className="font-mono tabular-nums text-[#3B5E4A]">{val}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#E6F2EB]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(2, val)}%`,
                          backgroundColor: val >= 70 ? "#008751" : val >= 50 ? "#B45309" : "#E4002B",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Gap Table */}
          <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 overflow-x-auto">
            <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Compliance Gap Table</h2>
            <table className="mt-4 w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-[#D9EAE0] text-[#3B5E4A]">
                <tr>
                  <th className="py-2.5 pr-4 font-semibold">Control</th>
                  <th className="py-2.5 pr-4 font-semibold">Your Policy Says</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 pr-4 font-semibold">Risk</th>
                  <th className="py-2.5 pr-4 font-semibold">NDPA Ref</th>
                  <th className="py-2.5 font-semibold">Recommended Fix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9EAE0] text-[#0A2E1A]">
                {(selected.gaps || []).map((g, idx) => (
                  <tr key={idx}>
                    <td className="py-3 pr-4 font-semibold">{g.control}</td>
                    <td className="py-3 pr-4 text-[#3B5E4A]">{g.policy_says}</td>
                    <td className="py-3 pr-4 font-medium">{g.status}</td>
                    <td className={`py-3 pr-4 font-semibold ${g.risk === "Critical" || g.risk === "High" ? "text-[#E4002B]" : "text-[#0A2E1A]"}`}>
                      {g.risk}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px]">{g.ndpa_ref}</td>
                    <td className="py-3">{g.recommended_fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Clause-by-Clause Comparison */}
          <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
            <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Clause-by-Clause Comparison</h2>
            <div className="mt-4 divide-y divide-[#D9EAE0]">
              {(selected.clause_comparisons || []).map((c, idx) => (
                <div key={idx} className="grid gap-4 py-4 md:grid-cols-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#008751]">NDPA Requirement</p>
                    <p className="mt-1 text-[#0A2E1A]">{c.ndpa_requirement}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#3B5E4A]">Your Policy</p>
                    <p className="mt-1 text-[#0A2E1A]">{c.your_policy}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#0A2E1A]">Recommendation</p>
                    <p className="mt-1 text-[#3B5E4A]">{c.recommendation}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Remediation Roadmap */}
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { title: "Fix Now (0–7 Days)", items: selected.remediation?.fix_now_0_7_days || [], accent: "text-[#E4002B]" },
              { title: "Fix Soon (7–30 Days)", items: selected.remediation?.fix_soon_7_30_days || [], accent: "text-[#0A2E1A]" },
              { title: "Improve (30–90 Days)", items: selected.remediation?.improve_30_90_days || [], accent: "text-[#008751]" },
            ].map((col) => (
              <div key={col.title} className="rounded-xl border border-[#D9EAE0] bg-white p-5">
                <h3 className={`font-display text-sm font-semibold ${col.accent}`}>{col.title}</h3>
                <ul className="mt-3 space-y-3 text-xs">
                  {col.items.map((item, i) => (
                    <li key={i} className="border-t border-[#D9EAE0] pt-2.5 first:border-t-0 first:pt-0">
                      <p className="font-medium text-[#0A2E1A]">{item.task}</p>
                      <p className="mt-1 text-[#3B5E4A]">Owner: {item.owner} · {item.ndpa_ref}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={async () => {
          if (pendingDownload) {
            setPendingDownload(false);
            setCheckoutOpen(false);
            await downloadPdfReport(true);
          }
        }}
      />
    </WorkspaceLayout>
  );
}
