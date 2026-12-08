import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PublicHeader, EdoFooter } from "../components/Layout";
import { useAuthStore } from "../store/authStore";

export default function Login() {
  const { login, register } = useAuthStore();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [orgName, setOrgName] = useState("");
  const [staffCount, setStaffCount] = useState(15);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register({ email, password, org_name: orgName, number_of_staff: staffCount });
      }
      const user = useAuthStore.getState().user;
      navigate(user?.role === "super_admin" ? "/admin" : "/dashboard");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Authentication failed.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (demoEmail: string, demoPw: string) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPw);
    setError(null);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FFF9]">
      <PublicHeader />
      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-xl border border-[#D9EAE0] bg-white p-8">
          <p className="text-xs font-medium text-[#008751]">Edo State MCDE Compliance Portal</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#0A2E1A]">
            {mode === "login" ? "Sign in to Workspace" : "Register Organisation"}
          </h1>
          <p className="mt-2 text-sm text-[#3B5E4A]">
            Access NDPA 2023 policy drafting, compliance audits, and automated fee assessment.
          </p>

          <div className="mt-6 flex rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] p-1">
            <button
              type="button"
              onClick={() => { setMode("login"); setError(null); }}
              className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === "login" ? "bg-white text-[#0A2E1A] shadow-xs" : "text-[#3B5E4A]"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode("register"); setError(null); }}
              className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === "register" ? "bg-white text-[#0A2E1A] shadow-xs" : "text-[#3B5E4A]"
              }`}
            >
              New Organisation
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === "register" && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#3B5E4A]">Organisation Name</label>
                  <input
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="e.g., Benin Digital Ventures Ltd"
                    className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2.5 text-sm text-[#0A2E1A] focus:border-[#008751] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3B5E4A]">Number of Staff</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={staffCount}
                    onChange={(e) => setStaffCount(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2.5 text-sm font-mono tabular-nums text-[#0A2E1A] focus:border-[#008751] focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Work Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="dpo@organisation.ng"
                className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2.5 text-sm text-[#0A2E1A] focus:border-[#008751] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3B5E4A]">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "8+ chars, upper, lower, number, symbol" : "Enter password"}
                className="mt-1 w-full rounded-lg border border-[#D9EAE0] px-3 py-2.5 text-sm text-[#0A2E1A] focus:border-[#008751] focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-lg border border-[#E4002B]/30 bg-[#E4002B]/5 px-3 py-2 text-xs text-[#E4002B]">
                {error}
              </p>
            )}

            <button
              disabled={loading}
              type="submit"
              className="w-full rounded-lg bg-[#008751] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#006B40] disabled:opacity-50"
            >
              {loading ? "Authenticating..." : mode === "login" ? "Sign In" : "Create Organisation Account"}
            </button>
          </form>

          <div className="mt-6 border-t border-[#D9EAE0] pt-5">
            <p className="text-xs font-medium text-[#3B5E4A]">MCDE Demo Credentials</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => quickFill("dpo@benintech.ng", "BeninDpo!2026")}
                className="rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] px-3 py-2 text-left text-xs text-[#0A2E1A] hover:border-[#008751]"
              >
                <span className="block font-semibold">Organisation DPO</span>
                <span className="text-[#3B5E4A]">Benin Digital (35 staff)</span>
              </button>
              <button
                type="button"
                onClick={() => quickFill("admin@edodida.edo.gov.ng", "EdoAdmin!2026")}
                className="rounded-lg border border-[#D9EAE0] bg-[#F8FFF9] px-3 py-2 text-left text-xs text-[#0A2E1A] hover:border-[#008751]"
              >
                <span className="block font-semibold">MCDE Super Admin</span>
                <span className="text-[#3B5E4A]">EDODiDA Console</span>
              </button>
            </div>
          </div>
        </div>
      </main>
      <EdoFooter />
    </div>
  );
}
