import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { WorkspaceLayout } from "../components/Layout";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";

const DATA_CATEGORIES = [
  "Name",
  "Email",
  "Phone",
  "BVN",
  "NIN",
  "Health",
  "Biometric",
  "Children",
  "Location",
  "Financial",
];

export default function OrganisationProfile() {
  const { org, fetchOrgContext, logout, user } = useAuthStore();
  const { id: routeOrgId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const adminOrgId = user?.role === "super_admin" ? routeOrgId : undefined;
  const [name, setName] = useState("");
  const [rcNumber, setRcNumber] = useState("");
  const [sector, setSector] = useState("Technology & Digital Services");
  const [website, setWebsite] = useState("");
  const [address, setAddress] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [controllerType, setControllerType] = useState<"Controller" | "Processor" | "Both">("Both");
  const [dataCollected, setDataCollected] = useState<string[]>([]);
  const [purpose, setPurpose] = useState("");
  const [storageLocation, setStorageLocation] = useState("Nigeria");
  const [thirdParties, setThirdParties] = useState("");
  const [crossBorder, setCrossBorder] = useState(false);
  const [dpoName, setDpoName] = useState("");
  const [dpoEmail, setDpoEmail] = useState("");
  const [dpoPhone, setDpoPhone] = useState("");
  const [staffCount, setStaffCount] = useState(1);
  const [dataSubjects, setDataSubjects] = useState(0);
  const [liveFee, setLiveFee] = useState<{ amount: number; tier_matched: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [staffNotice, setStaffNotice] = useState<string | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(Boolean(adminOrgId));

  const populateProfile = (source: any) => {
    setName(source.name || "");
    setRcNumber(source.rc_number || "");
    setSector(source.sector || "Technology & Digital Services");
    setWebsite(source.website || "");
    setStaffCount(source.number_of_staff || 1);
    setDataSubjects(source.number_of_data_subjects || 0);

    const p = source.profile || {};
    setAddress(p.address || "");
    setContactName(p.contact_name || "");
    setContactEmail(p.contact_email || "");
    setContactPhone(p.contact_phone || "");
    setControllerType(p.controller_type || "Both");
    setDataCollected(p.data_collected || []);
    setPurpose(p.purpose || "");
    setStorageLocation(p.storage_location || "Nigeria");
    setThirdParties(p.third_parties || "");
    setCrossBorder(Boolean(p.cross_border));
    setDpoName(p.dpo_name || "");
    setDpoEmail(p.dpo_email || "");
    setDpoPhone(p.dpo_phone || "");
  };

  useEffect(() => {
    if (adminOrgId) return;
    if (org) populateProfile(org);
  }, [org, adminOrgId]);

  useEffect(() => {
    if (!adminOrgId) return;

    let cancelled = false;

    setLoadingProfile(true);
    setNotice(null);

    api.get(`/api/admin/orgs/${adminOrgId}/profile`)
      .then((res) => {
        if (!cancelled) {
          if (!res.data.org) throw new Error("Organisation not found.");
          populateProfile(res.data.org);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setNotice(error.response?.data?.error || error.message || "Unable to load organisation profile.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adminOrgId]);

  useEffect(() => {
    api
      .post("/api/pricing/calculate", { staff_count: Math.max(1, staffCount) })
      .then((res) => setLiveFee(res.data))
      .catch(() => setLiveFee(null));
  }, [staffCount]);

  const toggleCategory = (cat: string) => {
    setDataCollected((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setStaffNotice(null);
    try {
      const saveUrl = adminOrgId
        ? `/api/admin/orgs/${adminOrgId}/profile`
        : "/api/org/me";
      const res = await api.put(saveUrl, {
        name,
        rc_number: rcNumber,
        sector,
        website,
        number_of_staff: staffCount,
        number_of_data_subjects: dataSubjects,
        profile: {
          address,
          contact_name: contactName,
          contact_email: contactEmail,
          contact_phone: contactPhone,
          controller_type: controllerType,
          data_collected: dataCollected,
          purpose,
          storage_location: storageLocation,
          third_parties: thirdParties,
          cross_border: crossBorder,
          dpo_name: dpoName,
          dpo_email: dpoEmail,
          dpo_phone: dpoPhone,
        },
      });
      if (!adminOrgId) await fetchOrgContext();
      setNotice(adminOrgId
        ? "Organisation profile updated successfully."
        : "Organisation profile saved. All generated policies will reflect these details.");
      if (res.data.staff_changed_message) {
        setStaffNotice(res.data.staff_changed_message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleErasure = async () => {
    if (!window.confirm("Permanently erase all organisation records and documents under NDPA Section 34?")) return;
    await api.delete("/api/org/me");
    await logout();
  };

  if (loadingProfile) {
    return (
      <WorkspaceLayout breadcrumb="Admin / Organisations" title="Loading Organisation Profile">
        <p className="rounded-xl border border-[#D9EAE0] bg-white p-6 text-sm text-[#3B5E4A]">
          Loading organisation profile...
        </p>
      </WorkspaceLayout>
    );
  }

  if (user?.role === "super_admin" && !adminOrgId) {
    return (
      <WorkspaceLayout
        breadcrumb="MCDE Administration"
        title="Select an Organisation"
      >
        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <h2 className="font-display text-base font-semibold text-[#0A2E1A]">
            Organisation selection required
          </h2>
          <p className="mt-2 text-sm text-[#3B5E4A]">
            Super Admin accounts are not attached to a single organisation.
            Open the Admin Console to select an organisation before viewing
            or editing its compliance profile.
          </p>
          <button
            type="button"
            onClick={() => navigate("/admin")}
            className="mt-5 rounded-lg bg-[#008751] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#006B40]"
          >
            Open Admin Console
          </button>
        </div>
      </WorkspaceLayout>
    );
  }

  return (
    <WorkspaceLayout
      breadcrumb={adminOrgId ? "Admin / Organisations / Edit Profile" : "Workspace / Onboarding & Profile"}
      title={adminOrgId ? "Edit Organisation Profile" : "Organisation Compliance Profile"}
    >
      <form onSubmit={handleSave} className="space-y-6">
        {staffNotice && (
          <div className="rounded-xl border border-[#008751] bg-white p-4 text-sm font-medium text-[#0A2E1A]">
            {staffNotice}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-[#008751]/40 bg-white p-4 text-sm text-[#008751]">
            {notice}
          </div>
        )}

        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Entity Identity &amp; Scale</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Organisation Legal Name</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">CAC RC / BN Number</label>
              <input value={rcNumber} onChange={(e) => setRcNumber(e.target.value)} placeholder="RC-1234567" className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Sector</label>
              <input value={sector} onChange={(e) => setSector(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Website</label>
              <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://example.ng" className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#3B5E4A]">Registered Office Address</label>
              <input value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#008751]">
                Number of Staff (Drives Automatic Fee Tier)
              </label>
              <input
                type="number"
                min={1}
                required
                value={staffCount}
                onChange={(e) => setStaffCount(Math.max(1, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-[#008751] px-3 py-2 font-mono text-sm tabular-nums"
              />
              {liveFee && (
                <p className="mt-1.5 text-xs font-medium text-[#008751] tabular-nums">
                  Matched Fee Tier: {liveFee.tier_matched} — ₦{liveFee.amount.toLocaleString("en-NG")}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Estimated Data Subjects</label>
              <input
                type="number"
                min={0}
                value={dataSubjects}
                onChange={(e) => setDataSubjects(Math.max(0, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Data Processing Scope</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Role Under NDPA 2023</label>
              <select
                value={controllerType}
                onChange={(e) => setControllerType(e.target.value as "Controller" | "Processor" | "Both")}
                className="mt-1 w-full rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-sm"
              >
                <option value="Controller">Data Controller</option>
                <option value="Processor">Data Processor</option>
                <option value="Both">Both Controller &amp; Processor</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Primary Data Storage Location</label>
              <select
                value={storageLocation}
                onChange={(e) => setStorageLocation(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D9EAE0] bg-white px-3 py-2 text-sm"
              >
                <option value="Nigeria">Nigeria Only (Local Hosting)</option>
                <option value="Nigeria & EU Cloud">Nigeria &amp; Abroad (EU/US Cloud)</option>
                <option value="Abroad">Abroad (International Cloud)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#3B5E4A]">Personal Data Categories Collected</label>
              <div className="mt-2 flex flex-wrap gap-2">
                {DATA_CATEGORIES.map((cat) => {
                  const active = dataCollected.includes(cat);
                  return (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => toggleCategory(cat)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-[#008751] bg-[#008751] text-white"
                          : "border-[#D9EAE0] bg-[#F8FFF9] text-[#0A2E1A] hover:border-[#008751]"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#3B5E4A]">Processing Purpose(s)</label>
              <textarea
                rows={2}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Third-Party Recipients / Sub-processors</label>
              <input value={thirdParties} onChange={(e) => setThirdParties(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>

            <div className="flex items-center gap-3 pt-5">
              <input
                id="cross-border"
                type="checkbox"
                checked={crossBorder}
                onChange={(e) => setCrossBorder(e.target.checked)}
                className="h-4 w-4 accent-[#008751]"
              />
              <label htmlFor="cross-border" className="text-sm text-[#0A2E1A]">
                Transfers personal data outside Nigeria (NDPA Section 41–43)
              </label>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#D9EAE0] bg-white p-6">
          <h2 className="font-display text-base font-semibold text-[#0A2E1A]">Data Protection Officer (DPO) &amp; Contact</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">DPO Full Name</label>
              <input value={dpoName} onChange={(e) => setDpoName(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">DPO Email</label>
              <input type="email" value={dpoEmail} onChange={(e) => setDpoEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">DPO / Office Phone</label>
              <input value={dpoPhone} onChange={(e) => setDpoPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2 text-sm" />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          {!adminOrgId && (
            <button
              type="button"
              onClick={handleErasure}
              className="rounded-lg border border-[#E4002B]/40 px-4 py-2 text-xs font-semibold text-[#E4002B] hover:bg-[#E4002B]/5"
            >
              Request Right to Erasure (Delete Data)
            </button>
          )}
          {adminOrgId && (
            <button
              type="button"
              onClick={() => navigate("/admin")}
              className="rounded-lg border border-[#D9EAE0] px-4 py-2 text-xs font-semibold text-[#0A2E1A] hover:bg-[#F8FFF9]"
            >
              Return to Admin Console
            </button>
          )}

          <button
            disabled={saving}
            type="submit"
            className="rounded-lg bg-[#008751] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#006B40] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Profile & Recalculate Fee"}
          </button>
        </div>
      </form>
    </WorkspaceLayout>
  );
}
