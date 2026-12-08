import { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { Download, Lock, Save, FilePlus2 } from "lucide-react";
import { WorkspaceLayout } from "../components/Layout";
import { CheckoutModal } from "../components/CheckoutModal";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";

interface PolicyRecord {
  id: number;
  title: string;
  policy_type: "external" | "internal";
  content_html: string;
  citations: string[];
  version: number;
  created_at: string;
}

export default function GeneratePolicy() {
  const { hasPaidAccess, currentFee } = useAuthStore();
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [selected, setSelected] = useState<PolicyRecord | null>(null);
  const [generating, setGenerating] = useState<"external" | "internal" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const loadPolicies = async () => {
    const res = await api.get("/api/policies");
    setPolicies(res.data);
    if (res.data.length > 0 && !selected) {
      setSelected(res.data[0]);
    }
  };

  useEffect(() => {
    loadPolicies().catch(() => {});
  }, []);

  useEffect(() => {
    if (editorRef.current && selected) {
      editorRef.current.innerHTML = DOMPurify.sanitize(selected.content_html);
    }
  }, [selected]);

  const handleGenerate = async (type: "external" | "internal") => {
    if (!hasPaidAccess) {
      setCheckoutOpen(true);
      return;
    }
    setGenerating(type);
    setError(null);
    setNotice(null);
    try {
      const endpoint = type === "external" ? "/api/policies/generate-external" : "/api/policies/generate-internal";
      const res = await api.post(endpoint);
      await loadPolicies();
      setSelected(res.data);
      setNotice(`Generated ${res.data.title} (v${res.data.version}) grounded in NDPA 2023 & NDPC GAID.`);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Generation failed.";
      setError(msg);
    } finally {
      setGenerating(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!selected || !editorRef.current) return;
    setSaving(true);
    setError(null);
    try {
      const clean = DOMPurify.sanitize(editorRef.current.innerHTML);
      const res = await api.put(`/api/policies/${selected.id}`, { content_html: clean });
      setSelected({ ...selected, content_html: res.data.content_html, version: res.data.version });
      setNotice(`Saved policy revision v${res.data.version}.`);
      await loadPolicies();
    } catch {
      setError("Failed to save policy edit.");
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (fmt: "pdf" | "docx") => {
    if (!selected) return;
    const res = await api.get(`/api/policies/${selected.id}/export/${fmt}`, { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selected.policy_type}_policy_v${selected.version}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const execFormat = (cmd: string, val?: string) => {
    document.execCommand(cmd, false, val);
    editorRef.current?.focus();
  };

  return (
    <WorkspaceLayout
      breadcrumb="Workspace / Policy Studio"
      title="NDPA Policy Generation & Editor"
      action={
        <div className="flex items-center gap-2">
          <button
            disabled={generating !== null}
            onClick={() => handleGenerate("external")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#008751] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#006B40] disabled:opacity-50 whitespace-nowrap"
          >
            {hasPaidAccess ? <FilePlus2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span>{generating === "external" ? "Generating..." : "New External Policy"}</span>
          </button>
          <button
            disabled={generating !== null}
            onClick={() => handleGenerate("internal")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#008751] bg-white px-3.5 py-2 text-xs font-semibold text-[#008751] hover:bg-[#F8FFF9] disabled:opacity-50 whitespace-nowrap"
          >
            {hasPaidAccess ? <FilePlus2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            <span>{generating === "internal" ? "Generating..." : "New Internal Policy"}</span>
          </button>
        </div>
      }
    >
      {!hasPaidAccess && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E4002B]/30 bg-white p-4">
          <div>
            <p className="text-sm font-semibold text-[#0A2E1A]">Payment Required to Generate New Policies</p>
            <p className="text-xs text-[#3B5E4A]">
              Unlock External &amp; Internal NDPA policy generation for your organisation tier.
            </p>
          </div>
          <button
            onClick={() => setCheckoutOpen(true)}
            className="rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006B40]"
          >
            {currentFee ? `Pay ₦${currentFee.total_amount.toLocaleString("en-NG")} to Unlock` : "Pay to Unlock"}
          </button>
        </div>
      )}

      {error && <div className="mb-4 rounded-lg border border-[#E4002B]/30 bg-white p-3 text-xs text-[#E4002B]">{error}</div>}
      {notice && <div className="mb-4 rounded-lg border border-[#008751]/30 bg-white p-3 text-xs text-[#008751]">{notice}</div>}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Saved Versions List */}
        <aside className="lg:col-span-4 rounded-xl border border-[#D9EAE0] bg-white p-4">
          <h2 className="font-display text-sm font-semibold text-[#0A2E1A]">Policy Versions</h2>
          <div className="mt-3 space-y-2">
            {policies.length === 0 ? (
              <p className="text-xs text-[#3B5E4A] py-4">No policies generated yet.</p>
            ) : (
              policies.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelected(p)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    selected?.id === p.id ? "border-[#008751] bg-[#F8FFF9]" : "border-[#D9EAE0] hover:border-[#008751]/50"
                  }`}
                >
                  <p className="text-xs font-semibold text-[#0A2E1A] truncate">{p.title}</p>
                  <p className="mt-1 text-[11px] text-[#3B5E4A]">
                    {p.policy_type === "external" ? "External Notice" : "Internal Policy"} · v{p.version}
                  </p>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Rich Text Policy Editor */}
        <section className="lg:col-span-8 rounded-xl border border-[#D9EAE0] bg-white p-6">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D9EAE0] pb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0A2E1A]">{selected.title}</h2>
                  <p className="text-xs text-[#3B5E4A]">Version {selected.version} · Citations: {(selected.citations || []).join(" · ")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleSaveEdit}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#008751] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#006B40]"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{saving ? "Saving..." : "Save Version"}</span>
                  </button>
                  <button
                    onClick={() => handleDownload("pdf")}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D9EAE0] px-3 py-1.5 text-xs font-semibold text-[#0A2E1A] hover:border-[#008751]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    onClick={() => handleDownload("docx")}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D9EAE0] px-3 py-1.5 text-xs font-semibold text-[#0A2E1A] hover:border-[#008751]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>DOCX</span>
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 border-b border-[#D9EAE0] pb-3">
                <button type="button" onClick={() => execFormat("bold")} className="rounded border border-[#D9EAE0] px-2.5 py-1 text-xs font-semibold hover:bg-[#F8FFF9]">Bold</button>
                <button type="button" onClick={() => execFormat("italic")} className="rounded border border-[#D9EAE0] px-2.5 py-1 text-xs italic hover:bg-[#F8FFF9]">Italic</button>
                <button type="button" onClick={() => execFormat("formatBlock", "H2")} className="rounded border border-[#D9EAE0] px-2.5 py-1 text-xs hover:bg-[#F8FFF9]">Heading</button>
                <button type="button" onClick={() => execFormat("insertUnorderedList")} className="rounded border border-[#D9EAE0] px-2.5 py-1 text-xs hover:bg-[#F8FFF9]">Bullet List</button>
              </div>

              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                className="prose prose-sm mt-4 max-w-none min-h-[420px] rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] p-5 text-sm leading-relaxed text-[#0A2E1A] focus:border-[#008751] focus:outline-none [&_h2]:mt-4 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-[#008751] [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5"
              />
            </>
          ) : (
            <div className="py-16 text-center text-sm text-[#3B5E4A]">
              Select a policy on the left or click &ldquo;New External Policy&rdquo; / &ldquo;New Internal Policy&rdquo; to generate one tailored to your organisation.
            </div>
          )}
        </section>
      </div>

      <CheckoutModal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} />
    </WorkspaceLayout>
  );
}
