import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trash2, Upload, Plus, CheckCircle2, AlertTriangle, RotateCcw, Pencil, Power } from "lucide-react";
import { WorkspaceLayout } from "../components/Layout";
import { api } from "../lib/api";

type TabKey = "overview" | "knowledge" | "fees" | "orgs" | "users" | "payments" | "audit";

interface TierDraft {
  min_staff: string;
  max_staff: string;
  price: string;
  label: string;
}

export default function Admin() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<TabKey>("overview");
  const [dashboard, setDashboard] = useState<any>(null);
  const [securityCheck, setSecurityCheck] = useState<Record<string, any> | null>(null);
  const [mockEnabled, setMockEnabled] = useState(true);
  const [sourceDocs, setSourceDocs] = useState<any[]>([]);
  const [feeItems, setFeeItems] = useState<any[]>([]);
  const [orgs, setOrgs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Knowledge Base upload state
  const kbFileInputRef = useRef<HTMLInputElement>(null);
  const [kbFile, setKbFile] = useState<File | null>(null);
  const [kbTitle, setKbTitle] = useState("");
  const [kbType, setKbType] = useState("GUIDELINE");
  const [kbVersion, setKbVersion] = useState("1.0");
  const [uploadingKb, setUploadingKb] = useState(false);

  // Fee Item create/edit state (no hardcoded fee figures)
  const [editingFeeId, setEditingFeeId] = useState<number | null>(null);
  const [feeName, setFeeName] = useState("");
  const [feeDesc, setFeeDesc] = useState("");
  const [feeType, setFeeType] = useState<"staff_based" | "fixed">("staff_based");
  const [feeBasePrice, setFeeBasePrice] = useState("");
  const [feeAppliesTo, setFeeAppliesTo] = useState("Both");
  const [feeActive, setFeeActive] = useState(true);
  const [tiers, setTiers] = useState<TierDraft[]>([{ min_staff: "1", max_staff: "", price: "", label: "" }]);

  const loadAll = async () => {
    const [d, s, setRes, sd, fi, o, u, p, l] = await Promise.all([
      api.get("/api/admin/dashboard"),
      api.get("/api/admin/security-check"),
      api.get("/api/admin/settings"),
      api.get("/api/admin/source-docs"),
      api.get("/api/pricing/fee-items"),
      api.get("/api/admin/orgs"),
      api.get("/api/admin/users"),
      api.get("/api/payments"),
      api.get("/api/admin/audit-logs"),
    ]);
    setDashboard(d.data);
    setSecurityCheck(s.data);
    setMockEnabled(Boolean(setRes.data.enable_mock_payment));
    setSourceDocs(sd.data);
    setFeeItems(fi.data);
    setOrgs(o.data);
    setUsers(u.data);
    setPayments(p.data);
    setLogs(l.data);
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const toggleMockPayment = async () => {
    const next = !mockEnabled;
    await api.put("/api/admin/settings", { enable_mock_payment: next });
    setMockEnabled(next);
    setNotice(`Payment mode switched to ${next ? "Mock Payment (Development)" : "Paystack (Production)"}`);
    loadAll();
  };

  const handleSelectKbFile = (file: File | null) => {
    setError(null);
    setNotice(null);
    setKbFile(file);
    if (file && !kbTitle.trim()) {
      setKbTitle(file.name.replace(/\.(pdf|docx)$/i, ""));
    }
  };

  const handleUploadKb = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!kbFile) {
      setError("Please select a PDF or DOCX document before uploading.");
      return;
    }

    const ext = kbFile.name.split(".").pop()?.toLowerCase() || "";
    if (ext !== "pdf" && ext !== "docx") {
      setError("Only PDF (.pdf) and Word (.docx) documents are supported.");
      return;
    }

    setUploadingKb(true);
    try {
      const fd = new FormData();
      fd.append("file", kbFile);
      fd.append("title", kbTitle.trim() || kbFile.name.replace(/\.(pdf|docx)$/i, ""));
      fd.append("doc_type", kbType);
      fd.append("version", kbVersion.trim() || "1.0");
      const res = await api.post("/api/admin/source-docs", fd);
      setNotice(`Indexed "${res.data.title}" (${res.data.chunk_count} Ground Truth clauses).`);
      setKbFile(null);
      setKbTitle("");
      if (kbFileInputRef.current) kbFileInputRef.current.value = "";
      await loadAll();
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Upload failed.");
    } finally {
      setUploadingKb(false);
    }
  };

  const handleDeleteKb = async (id: number) => {
    setError(null);
    await api.delete(`/api/admin/source-docs/${id}`);
    setNotice("Source document removed from Knowledge Base.");
    await loadAll();
  };

  const resetFeeForm = () => {
    setEditingFeeId(null);
    setFeeName("");
    setFeeDesc("");
    setFeeType("staff_based");
    setFeeBasePrice("");
    setFeeAppliesTo("Both");
    setFeeActive(true);
    setTiers([{ min_staff: "1", max_staff: "", price: "", label: "" }]);
  };

  const startEditFeeItem = (fi: any) => {
    setError(null);
    setNotice(null);
    setEditingFeeId(fi.id);
    setFeeName(fi.name || "");
    setFeeDesc(fi.description || "");
    setFeeType(fi.pricing_type === "fixed" ? "fixed" : "staff_based");
    setFeeBasePrice(String(fi.base_price ?? 0));
    setFeeAppliesTo(fi.applies_to || "Both");
    setFeeActive(Boolean(fi.is_active));
    setTiers(
      Array.isArray(fi.tiers) && fi.tiers.length > 0
        ? fi.tiers.map((t: any) => ({
            min_staff: String(t.min_staff ?? 1),
            max_staff: t.max_staff !== null && t.max_staff !== undefined ? String(t.max_staff) : "",
            price: String(t.price ?? 0),
            label: t.label || "",
          }))
        : [{ min_staff: "1", max_staff: "", price: "", label: "" }]
    );
  };

  const handleSaveFeeItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!feeName.trim()) {
      setError("Fee item name is required.");
      return;
    }

    const numericBasePrice = Number(feeBasePrice || 0);
    if (feeType === "fixed" && (!feeBasePrice.trim() || Number.isNaN(numericBasePrice) || numericBasePrice < 0)) {
      setError("Enter a valid fixed price in NGN.");
      return;
    }

    let formattedTiers: Array<{ min_staff: number; max_staff: number | null; price: number; label: string }> = [];
    if (feeType === "staff_based") {
      if (tiers.length === 0) {
        setError("Add at least one staff pricing tier.");
        return;
      }
      for (const t of tiers) {
        const minS = Number(t.min_staff);
        const maxS = t.max_staff.trim() === "" ? null : Number(t.max_staff);
        const price = Number(t.price);
        if (Number.isNaN(minS) || minS < 1 || t.price.trim() === "" || Number.isNaN(price) || price < 0) {
          setError("Every staff tier must include a valid minimum staff count and price in NGN.");
          return;
        }
        formattedTiers.push({
          min_staff: minS,
          max_staff: maxS,
          price,
          label: t.label.trim() || `${minS}${maxS !== null ? ` - ${maxS}` : "+"} staff`,
        });
      }
    }

    const payload = {
      name: feeName.trim(),
      description: feeDesc.trim(),
      pricing_type: feeType,
      base_price: feeType === "fixed" ? numericBasePrice : formattedTiers[0]?.price ?? numericBasePrice,
      applies_to: feeAppliesTo,
      is_active: feeActive,
      tiers: feeType === "staff_based" ? formattedTiers : [],
    };

    try {
      if (editingFeeId) {
        await api.put(`/api/pricing/fee-items/${editingFeeId}`, payload);
        setNotice(`Updated fee item "${payload.name}".`);
      } else {
        await api.post("/api/pricing/fee-items", payload);
        setNotice(`Created fee item "${payload.name}".`);
      }
      resetFeeForm();
      await loadAll();
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Failed to save fee item.");
    }
  };

  const handleToggleFeeActive = async (fi: any) => {
    setError(null);
    try {
      await api.put(`/api/pricing/fee-items/${fi.id}`, {
        name: fi.name,
        description: fi.description,
        pricing_type: fi.pricing_type,
        base_price: fi.base_price,
        applies_to: fi.applies_to,
        is_active: !fi.is_active,
        tiers: fi.tiers,
      });
      setNotice(`Marked "${fi.name}" as ${!fi.is_active ? "Active" : "Inactive"}.`);
      await loadAll();
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Failed to update fee item.");
    }
  };

  const handleDeleteFeeItem = async (fi: any) => {
    if (!window.confirm(`Delete fee item "${fi.name}"?`)) return;
    setError(null);
    try {
      await api.delete(`/api/pricing/fee-items/${fi.id}`);
      if (editingFeeId === fi.id) resetFeeForm();
      setNotice(`Deleted fee item "${fi.name}".`);
      await loadAll();
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Failed to delete fee item.");
    }
  };

  const handleEditOrganisation = (org: any) => {
    navigate(`/admin/organisations/${org.id}/profile`);
  };

  const handleToggleOrganisation = async (org: any) => {
    const next = !Boolean(org.is_active);
    const action = next ? "reactivate" : "deactivate";
    if (!window.confirm(`${action.toUpperCase()} "${org.name}"? ${next ? "Its users will regain access." : "All organisation users will immediately lose access. Its records will be preserved."}`)) return;

    const reason = window.prompt(`Reason for ${action} organisation "${org.name}":`);
    if (reason === null) return;
    if (reason.trim().length < 5) {
      setError("Please provide a reason of at least 5 characters.");
      return;
    }

    try {
      await api.put(`/api/admin/orgs/${org.id}/status`, { is_active: next, reason: reason.trim() });
      setNotice(`${org.name} has been ${next ? "reactivated" : "deactivated"}. Existing records were preserved.`);
      setError(null);
      await loadAll();
    } catch (err: any) {
      setError(err?.response?.data?.error || `Failed to ${action} organisation.`);
    }
  };

  const handleEditUser = async (user: any) => {
    const email = window.prompt("User email:", user.email);
    if (email === null) return;
    const role = window.prompt('Role: enter "org_user" or "super_admin".', user.role);
    if (role === null) return;
    const orgRaw = window.prompt("Organisation ID (leave blank only for Super Admin):", user.org_id ?? "");
    if (orgRaw === null) return;

    try {
      await api.put(`/api/admin/users/${user.id}`, {
        email: email.trim(),
        role: role.trim(),
        org_id: orgRaw.trim() === "" ? null : Number(orgRaw),
      });
      setNotice(`Updated user account ${email.trim()}.`);
      setError(null);
      await loadAll();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to update user account.");
    }
  };

  const handleToggleUser = async (user: any) => {
    const next = !Boolean(user.is_active);
    const action = next ? "reactivate" : "deactivate";
    if (!window.confirm(`${action.toUpperCase()} account ${user.email}?`)) return;

    const reason = window.prompt(`Reason for ${action} account ${user.email}:`);
    if (reason === null) return;
    if (reason.trim().length < 5) {
      setError("Please provide a reason of at least 5 characters.");
      return;
    }

    try {
      await api.put(`/api/admin/users/${user.id}/status`, { is_active: next, reason: reason.trim() });
      setNotice(`${user.email} has been ${next ? "reactivated" : "deactivated"}.`);
      setError(null);
      await loadAll();
    } catch (err: any) {
      setError(err?.response?.data?.error || `Failed to ${action} user.`);
    }
  };
  const handleOverride = async (orgId: number) => {
    const raw = window.prompt("Enter custom override fee in NGN (leave blank to clear override):");
    if (raw === null) return;
    const reason = raw.trim() ? window.prompt("Reason for administrative fee override:") || "Approved waiver/discount" : "";
    await api.post(`/api/admin/orgs/${orgId}/fee-override`, {
      amount: raw.trim() ? Number(raw) : null,
      reason,
    });
    setNotice("Organisation fee override updated and logged.");
    await loadAll();
  };

  const handleResetPaymentAccess = async (org: any) => {
    if (!org.has_paid_access) {
      setNotice(`${org.name} is already in the unpaid state.`);
      return;
    }
    const confirmed = window.confirm(
      `Reset payment access for ${org.name}? This will block policy generation, assessments and protected downloads. Existing payment records and receipts will be preserved.`
    );
    if (!confirmed) return;

    const reason = window.prompt("Enter the administrative reason for resetting payment access:");
    if (reason === null) return;
    if (reason.trim().length < 5) {
      setError("Please provide a reason of at least 5 characters.");
      return;
    }

    setError(null);
    setNotice(null);
    try {
      await api.post(`/api/admin/orgs/${org.id}/reset-payment-access`, { reason: reason.trim() });
      setNotice(`Payment access for ${org.name} has been reset. Payment history was preserved.`);
      await loadAll();
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Failed to reset payment access.");
    }
  };

  const handleRefund = async (ref: string) => {
    await api.post(`/api/payments/${ref}/refund`);
    setNotice(`Payment ${ref} marked refunded.`);
    await loadAll();
  };

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "overview", label: "Overview & Security" },
    { key: "knowledge", label: "Ground Truth Docs" },
    { key: "fees", label: "Fee Items & Tiers" },
    { key: "orgs", label: "Organisations" },
    { key: "users", label: "Users" },
    { key: "payments", label: "Payments" },
    { key: "audit", label: "Audit Logs" },
  ];

  return (
    <WorkspaceLayout breadcrumb="MCDE Administration / Super Admin" title="MCDE & EDODiDA Control Console">
      <div className="mb-6 flex flex-wrap gap-1.5 border-b border-[#D9EAE0] pb-4">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === t.key ? "bg-[#008751] text-white" : "border border-[#D9EAE0] bg-white text-[#0A2E1A] hover:border-[#008751]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && <div className="mb-4 rounded-lg border border-[#008751]/40 bg-white p-3 text-xs text-[#008751]">{notice}</div>}
      {error && <div className="mb-4 rounded-lg border border-[#E4002B]/40 bg-white p-3 text-xs text-[#E4002B]">{error}</div>}

      {tab === "overview" && dashboard && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 tabular-nums">
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-5">
              <p className="text-xs text-[#3B5E4A]">Organisations</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0A2E1A]">{dashboard.total_orgs}</p>
            </div>
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-5">
              <p className="text-xs text-[#3B5E4A]">Policies Generated</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0A2E1A]">{dashboard.total_policies}</p>
            </div>
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-5">
              <p className="text-xs text-[#3B5E4A]">Assessments Run</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0A2E1A]">{dashboard.total_assessments}</p>
            </div>
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-5">
              <p className="text-xs text-[#3B5E4A]">Avg Score</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#008751]">{dashboard.avg_score}%</p>
            </div>
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-5">
              <p className="text-xs text-[#3B5E4A]">Paystack Revenue (Real)</p>
              <p className="mt-2 font-mono text-xl font-bold text-[#008751]">₦{dashboard.real_revenue_ngn.toLocaleString("en-NG")}</p>
              <p className="mt-1 text-[11px] text-[#3B5E4A]">Mock TEST: ₦{dashboard.mock_revenue_ngn.toLocaleString("en-NG")}</p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Payment Gateway Mode</h2>
                <button
                  onClick={toggleMockPayment}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold text-white ${
                    mockEnabled ? "bg-[#008751]" : "bg-[#E4002B]"
                  }`}
                >
                  {mockEnabled ? "Mock Payment: ON (Test Mode)" : "Paystack: LIVE"}
                </button>
              </div>
              <p className="mt-2 text-xs text-[#3B5E4A]">
                Toggle between Development Mock Payment and Production Paystack API. Mock payments are strictly segregated from real revenue totals.
              </p>

              <h3 className="mt-6 font-display text-sm font-semibold text-[#0A2E1A]">Most Failed Controls</h3>
              <div className="mt-3 divide-y divide-[#D9EAE0] text-xs">
                {(dashboard.most_failed_controls || []).map((c: { control: string; count: number }, i: number) => (
                  <div key={i} className="flex justify-between py-2">
                    <span>{c.control}</span>
                    <span className="font-mono font-semibold text-[#E4002B]">{c.count} orgs</span>
                  </div>
                ))}
              </div>
            </div>

            {securityCheck && (
              <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
                <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Production Security Checklist</h2>
                <div className="mt-4 space-y-2.5 text-xs">
                  {[
                    ["SQLite / PostgreSQL Connected", securityCheck.database_connected],
                    ["Gemini AI Key Configured", securityCheck.gemini_configured],
                    ["JWT Access & Refresh Active", securityCheck.jwt_configured],
                    ["Rate Limiter & Headers Active", securityCheck.rate_limiter_active && securityCheck.security_headers_active],
                    ["PII Redaction Before LLM", securityCheck.pii_redaction_active],
                    ["Cloudinary Storage Configured", securityCheck.cloudinary_configured],
                    ["Paystack Secret Configured", securityCheck.paystack_configured],
                  ].map(([label, ok]) => (
                    <div key={String(label)} className="flex items-center justify-between border-b border-[#D9EAE0] pb-2 last:border-b-0">
                      <span>{String(label)}</span>
                      <span className={`inline-flex items-center gap-1 font-semibold ${ok ? "text-[#008751]" : "text-[#E4002B]"}`}>
                        {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                        <span>{ok ? "Verified" : "Pending Config"}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "knowledge" && (
        <div className="space-y-6">
          <form onSubmit={handleUploadKb} className="rounded-xl border border-[#D9EAE0] bg-white p-6">
            <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Upload Regulatory Source Document (Ground Truth)</h2>
            <p className="mt-1 text-xs text-[#3B5E4A]">
              Upload NDPA 2023, NDPC GAID, or official Edo MCDE guidelines (.pdf or .docx, max 10MB) to index clauses into the Ground Truth store.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] font-medium text-[#3B5E4A]">Document Title</label>
                <input
                  placeholder="e.g. NDPC Guidance Notice 2026"
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#3B5E4A]">Category</label>
                <select
                  value={kbType}
                  onChange={(e) => setKbType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-xs"
                >
                  <option value="NDPA_2023">NDPA 2023</option>
                  <option value="NDPC_GAID">NDPC GAID</option>
                  <option value="GUIDELINE">MCDE Guideline</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#3B5E4A]">Version</label>
                <input
                  placeholder="e.g. 2026.1"
                  value={kbVersion}
                  onChange={(e) => setKbVersion(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#3B5E4A]">Document File (PDF / DOCX)</label>
                <label className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-[#008751] bg-[#F8FFF9] px-3 py-2 text-xs text-[#0A2E1A] hover:bg-[#E6F2EB]">
                  <span className="truncate font-medium">
                    {kbFile ? `${kbFile.name} (${Math.max(1, Math.round(kbFile.size / 1024))} KB)` : "Choose PDF or DOCX file..."}
                  </span>
                  <Upload className="h-3.5 w-3.5 shrink-0 text-[#008751]" />
                  <input
                    ref={kbFileInputRef}
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={(e) => handleSelectKbFile(e.target.files?.[0] || null)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={uploadingKb}
                className="inline-flex items-center gap-2 rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{uploadingKb ? "Indexing Clauses..." : "Upload & Index into Knowledge Base"}</span>
              </button>
              {kbFile && (
                <button
                  type="button"
                  onClick={() => {
                    setKbFile(null);
                    if (kbFileInputRef.current) kbFileInputRef.current.value = "";
                  }}
                  className="text-xs font-medium text-[#3B5E4A] hover:text-[#E4002B]"
                >
                  Clear selected file
                </button>
              )}
            </div>
          </form>

          <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
            <h3 className="font-display text-sm font-semibold text-[#0A2E1A]">Indexed Ground Truth Documents</h3>
            <div className="mt-4 divide-y divide-[#D9EAE0] text-xs">
              {sourceDocs.length === 0 ? (
                <p className="py-4 text-[#3B5E4A]">No source documents uploaded yet.</p>
              ) : (
                sourceDocs.map((d) => (
                  <div key={d.id} className="flex items-center justify-between py-3">
                    <div>
                      <p className="font-semibold text-[#0A2E1A]">{d.title}</p>
                      <p className="text-[#3B5E4A]">
                        {d.doc_type} · v{d.version} · {d.chunk_count} indexed clauses · {d.public_id}
                      </p>
                    </div>
                    <button onClick={() => handleDeleteKb(d.id)} className="inline-flex items-center gap-1 text-[#E4002B] hover:underline">
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "fees" && (
        <div className="space-y-6">
          <form onSubmit={handleSaveFeeItem} className="rounded-xl border border-[#D9EAE0] bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#0A2E1A]">
                {editingFeeId ? "Edit Fee Item & Staff Tiers" : "Create Fee Item & Staff Pricing Tiers"}
              </h2>
              {editingFeeId && (
                <button type="button" onClick={resetFeeForm} className="text-xs font-semibold text-[#3B5E4A] hover:underline">
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <input
                required
                placeholder="Fee Item Name"
                value={feeName}
                onChange={(e) => setFeeName(e.target.value)}
                className="rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs"
              />
              <select
                value={feeType}
                onChange={(e) => setFeeType(e.target.value as "staff_based" | "fixed")}
                className="rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-xs"
              >
                <option value="staff_based">Staff-Based Tiered Pricing</option>
                <option value="fixed">Fixed Price</option>
              </select>
              <select
                value={feeAppliesTo}
                onChange={(e) => setFeeAppliesTo(e.target.value)}
                className="rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-xs"
              >
                <option value="Both">Both (Policy + Assessment)</option>
                <option value="Assessment">Assessment</option>
                <option value="Policy Generation">Policy Generation</option>
                <option value="Subscription">Subscription</option>
              </select>
              {feeType === "fixed" ? (
                <input
                  required
                  type="number"
                  min={0}
                  placeholder="Fixed Price (NGN)"
                  value={feeBasePrice}
                  onChange={(e) => setFeeBasePrice(e.target.value)}
                  className="rounded-lg border border-[#D9EAE0] px-3 py-2 font-mono text-xs"
                />
              ) : (
                <label className="flex items-center gap-2 rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs text-[#0A2E1A]">
                  <input type="checkbox" checked={feeActive} onChange={(e) => setFeeActive(e.target.checked)} className="accent-[#008751]" />
                  <span>Active Fee Item</span>
                </label>
              )}
            </div>

            <input
              placeholder="Description"
              value={feeDesc}
              onChange={(e) => setFeeDesc(e.target.value)}
              className="w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-xs"
            />

            {feeType === "fixed" && (
              <label className="flex items-center gap-2 text-xs text-[#0A2E1A]">
                <input type="checkbox" checked={feeActive} onChange={(e) => setFeeActive(e.target.checked)} className="accent-[#008751]" />
                <span>Active Fee Item</span>
              </label>
            )}

            {feeType === "staff_based" && (
              <div className="space-y-2 border-t border-[#D9EAE0] pt-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#3B5E4A]">Staff Tiers (Non-Overlapping)</p>
                  <button
                    type="button"
                    onClick={() => setTiers((prev) => [...prev, { min_staff: "", max_staff: "", price: "", label: "" }])}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#008751]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Tier</span>
                  </button>
                </div>
                {tiers.map((t, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2 text-xs">
                    <input
                      type="number"
                      min={1}
                      value={t.min_staff}
                      onChange={(e) => setTiers((prev) => prev.map((x, idx) => (idx === i ? { ...x, min_staff: e.target.value } : x)))}
                      placeholder="Min Staff"
                      className="col-span-2 rounded border border-[#D9EAE0] px-2 py-1.5 font-mono"
                    />
                    <input
                      type="number"
                      min={1}
                      value={t.max_staff}
                      onChange={(e) => setTiers((prev) => prev.map((x, idx) => (idx === i ? { ...x, max_staff: e.target.value } : x)))}
                      placeholder="Max (blank=∞)"
                      className="col-span-3 rounded border border-[#D9EAE0] px-2 py-1.5 font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      value={t.price}
                      onChange={(e) => setTiers((prev) => prev.map((x, idx) => (idx === i ? { ...x, price: e.target.value } : x)))}
                      placeholder="Price NGN"
                      className="col-span-3 rounded border border-[#D9EAE0] px-2 py-1.5 font-mono"
                    />
                    <input
                      value={t.label}
                      onChange={(e) => setTiers((prev) => prev.map((x, idx) => (idx === i ? { ...x, label: e.target.value } : x)))}
                      placeholder="Tier Label"
                      className="col-span-3 rounded border border-[#D9EAE0] px-2 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => setTiers((prev) => prev.filter((_, idx) => idx !== i))}
                      className="col-span-1 flex items-center justify-center rounded border border-[#D9EAE0] text-[#E4002B] hover:bg-[#E4002B]/5"
                      title="Remove tier"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button type="submit" className="rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40]">
              {editingFeeId ? "Update Fee Item" : "Save Fee Item"}
            </button>
          </form>

          {feeItems.length === 0 ? (
            <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 text-xs text-[#3B5E4A]">
              No fee items configured yet. Use the form above to add Fee Items &amp; Tiers—this table is the sole source of truth for all application fees.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {feeItems.map((fi) => (
                <div key={fi.id} className="flex flex-col justify-between rounded-xl border border-[#D9EAE0] bg-white p-5 text-xs">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-display text-sm font-semibold text-[#0A2E1A]">{fi.name}</p>
                      <span className={`font-semibold ${fi.is_active ? "text-[#008751]" : "text-[#E4002B]"}`}>
                        {fi.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="mt-1 text-[#3B5E4A]">
                      {fi.pricing_type === "staff_based" ? "Staff-Based" : "Fixed"} · {fi.applies_to}
                    </p>
                    {fi.description && <p className="mt-2 text-[11px] text-[#3B5E4A]">{fi.description}</p>}
                    <div className="mt-3 space-y-1 border-t border-[#D9EAE0] pt-2 tabular-nums">
                      {fi.pricing_type === "fixed" ? (
                        <p className="font-mono font-semibold">₦{Number(fi.base_price).toLocaleString("en-NG")}</p>
                      ) : (
                        (fi.tiers || []).map((t: any) => (
                          <div key={t.id} className="flex justify-between">
                            <span>{t.label}</span>
                            <span className="font-mono font-semibold">₦{Number(t.price).toLocaleString("en-NG")}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#D9EAE0] pt-3">
                    <button
                      type="button"
                      onClick={() => startEditFeeItem(fi)}
                      className="inline-flex items-center gap-1 font-semibold text-[#008751] hover:underline"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleFeeActive(fi)}
                      className="inline-flex items-center gap-1 font-semibold text-[#0A2E1A] hover:underline"
                    >
                      <Power className="h-3 w-3" />
                      <span>{fi.is_active ? "Deactivate" : "Activate"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFeeItem(fi)}
                      className="ml-auto inline-flex items-center gap-1 font-semibold text-[#E4002B] hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "orgs" && (
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#D9EAE0] text-[#3B5E4A]">
              <tr>
                <th className="py-2 pr-4">Organisation</th>
                <th className="py-2 pr-4">Sector</th>
                <th className="py-2 pr-4">Staff</th>
                <th className="py-2 pr-4">Policies</th>
                <th className="py-2 pr-4">Latest Score</th>
                <th className="py-2 pr-4">Fee Override</th>
                <th className="py-2 pr-4">Payment Access</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9EAE0]">
              {orgs.map((o) => (
                <tr key={o.id}>
                  <td className="py-3 pr-4 font-semibold">{o.name}</td>
                  <td className="py-3 pr-4 text-[#3B5E4A]">{o.sector}</td>
                  <td className="py-3 pr-4 font-mono">{o.number_of_staff}</td>
                  <td className="py-3 pr-4 font-mono">{o.policy_count}</td>
                  <td className="py-3 pr-4 font-mono">{o.latest_score ?? "—"}%</td>
                  <td className="py-3 pr-4 font-mono">
                    {o.fee_override_amount !== null ? `₦${o.fee_override_amount.toLocaleString("en-NG")}` : "Standard Tier"}
                  </td>
                  <td className="py-3 pr-4">
                    <span className={o.has_paid_access ? "font-semibold text-[#008751]" : "font-semibold text-[#E4002B]"}>
                      {o.has_paid_access ? "Paid & Active" : "Unpaid"}
                    </span>
                  </td>
                  <td className="py-3 pr-4">
                    <span className={o.is_active ? "font-semibold text-[#008751]" : "font-semibold text-[#E4002B]"}>
                      {o.is_active ? "Active" : "Deactivated"}
                    </span>
                  </td>
                  <td className="py-3">
                    <div className="flex flex-col items-start gap-2">
                      <button onClick={() => handleEditOrganisation(o)} className="font-semibold text-[#008751] hover:underline">
                        Edit Organisation
                      </button>
                      <button onClick={() => handleToggleOrganisation(o)} className="font-semibold text-[#E4002B] hover:underline">
                        {o.is_active ? "Deactivate Organisation" : "Reactivate Organisation"}
                      </button>
                      <button onClick={() => handleOverride(o.id)} className="font-semibold text-[#008751] hover:underline">
                        Override Fee
                      </button>
                      {o.has_paid_access ? (
                        <button
                          onClick={() => handleResetPaymentAccess(o)}
                          className="font-semibold text-[#E4002B] hover:underline"
                        >
                          Reset Payment Access
                        </button>
                      ) : (
                        <span className="text-[#6B7280]">Access already unpaid</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "users" && (
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 overflow-x-auto">
          <div className="mb-4">
            <h2 className="font-display text-sm font-semibold text-[#0A2E1A]">Platform User Accounts</h2>
            <p className="mt-1 text-xs text-[#3B5E4A]">
              Manage account email, role, organisation assignment and access status. Deactivation preserves account history.
            </p>
          </div>
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#D9EAE0] text-[#3B5E4A]">
              <tr>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Organisation</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Last Login</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9EAE0]">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 pr-4 font-semibold">{u.email}</td>
                  <td className="py-3 pr-4">{u.role === "super_admin" ? "Super Admin" : "Organisation User"}</td>
                  <td className="py-3 pr-4">{u.org_name || (u.role === "super_admin" ? "Platform" : "Unassigned")}</td>
                  <td className="py-3 pr-4">
                    <span className={u.is_active ? "font-semibold text-[#008751]" : "font-semibold text-[#E4002B]"}>
                      {u.is_active ? "Active" : "Deactivated"}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono">{u.last_login || "Never"}</td>
                  <td className="py-3">
                    <div className="flex flex-col items-start gap-2">
                      <button onClick={() => handleEditUser(u)} className="font-semibold text-[#008751] hover:underline">
                        Edit User
                      </button>
                      <button onClick={() => handleToggleUser(u)} className="font-semibold text-[#E4002B] hover:underline">
                        {u.is_active ? "Deactivate" : "Reactivate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr><td colSpan={6} className="py-4 text-[#3B5E4A]">No user accounts found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {tab === "payments" && (
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#D9EAE0] text-[#3B5E4A]">
              <tr>
                <th className="py-2 pr-4">Reference</th>
                <th className="py-2 pr-4">Organisation</th>
                <th className="py-2 pr-4">Tier Snapshot</th>
                <th className="py-2 pr-4">Total</th>
                <th className="py-2 pr-4">Provider</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9EAE0]">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 pr-4 font-mono font-semibold">{p.reference}</td>
                  <td className="py-3 pr-4">{p.org_name}</td>
                  <td className="py-3 pr-4">{p.tier_snapshot}</td>
                  <td className="py-3 pr-4 font-mono">₦{p.total_amount.toLocaleString("en-NG")}</td>
                  <td className="py-3 pr-4">{p.payment_provider === "mock" ? "TEST (MOCK)" : "PAYSTACK"}</td>
                  <td className="py-3 pr-4 font-semibold">{p.status}</td>
                  <td className="py-3">
                    {p.status === "success" && (
                      <button onClick={() => handleRefund(p.reference)} className="inline-flex items-center gap-1 text-[#E4002B] hover:underline">
                        <RotateCcw className="h-3 w-3" />
                        <span>Refund</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "audit" && (
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-[#D9EAE0] text-[#3B5E4A]">
              <tr>
                <th className="py-2 pr-4">Timestamp</th>
                <th className="py-2 pr-4">User</th>
                <th className="py-2 pr-4">Action</th>
                <th className="py-2 pr-4">IP Address</th>
                <th className="py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9EAE0]">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 pr-4 font-mono">{l.timestamp}</td>
                  <td className="py-2.5 pr-4">{l.user_email || "Anonymous"}</td>
                  <td className="py-2.5 pr-4 font-semibold text-[#008751]">{l.action}</td>
                  <td className="py-2.5 pr-4 font-mono">{l.ip_address}</td>
                  <td className="py-2.5 font-mono text-[11px] text-[#3B5E4A]">{l.details_json}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </WorkspaceLayout>
  );
}
