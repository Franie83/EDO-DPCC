import React, { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Building2,
  FileText,
  ShieldCheck,
  CreditCard,
  Layers,
  Settings,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";

export function EdoFooter() {
  return (
    <footer className="border-t border-[#D9EAE0] bg-white px-6 py-8 text-xs text-[#3B5E4A]">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="font-semibold text-[#0A2E1A]">
            An Initiative of Edo State Ministry of Communication and Digital Economy
          </p>
          <p className="mt-1">Powered by Edo State Government · NDPA 2023 &amp; NDPC GAID Compliance Portal</p>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <Link to="/page/about-ndpa" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            About NDPA
          </Link>
          <Link to="/page/pricing" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            Pricing
          </Link>
          <Link to="/page/faq" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            FAQs
          </Link>
          <Link to="/login" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            Portal Sign In
          </Link>
        </div>
      </div>
    </footer>
  );
}

export function PublicHeader() {
  const { user } = useAuthStore();
  return (
    <header className="sticky top-0 z-30 border-b border-[#D9EAE0] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
        <Link
          to="/"
          className="font-display text-lg font-bold tracking-tight text-[#0A2E1A] whitespace-nowrap shrink-0"
        >
          Edo Compliance Co-Pilot
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#3B5E4A]">
          <Link to="/page/about-ndpa" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            About NDPA
          </Link>
          <Link to="/page/for-msmes" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            For MSMEs
          </Link>
          <Link to="/page/pricing" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            Pricing
          </Link>
          <Link to="/page/faq" className="hover:text-[#008751] hover:underline whitespace-nowrap shrink-0">
            FAQs
          </Link>
        </nav>

        <div className="shrink-0">
          <Link
            to={user ? "/dashboard" : "/login"}
            className="inline-flex items-center justify-center rounded-lg bg-[#008751] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#006B40] whitespace-nowrap shrink-0"
          >
            {user ? "Open Workspace" : "Portal Sign In"}
          </Link>
        </div>
      </div>
    </header>
  );
}

export function WorkspaceLayout({
  title,
  breadcrumb,
  action,
  children,
}: {
  title: string;
  breadcrumb: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, org, logout } = useAuthStore();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { to: "/organisation", label: "Organisation Profile", icon: Building2 },
    { to: "/policies", label: "Policy Studio", icon: FileText },
    { to: "/assessments", label: "Policy Assessment", icon: ShieldCheck },
    { to: "/billing", label: "Billing & Receipts", icon: CreditCard },
  ];

  const adminItems = [
    { to: "/admin", label: "Admin Console", icon: Settings },
    { to: "/page-builder", label: "Page Builder", icon: Layers },
  ];

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  const renderNav = () => (
    <div className="flex h-full flex-col justify-between bg-[#008751] text-white">
      <div>
        <div className="border-b border-white/15 px-5 py-5">
          <Link to="/" className="block font-display text-base font-bold tracking-tight text-white">
            Edo Compliance Co-Pilot
          </Link>
          <p className="mt-1 text-xs text-white/80 truncate">{org?.name || "MCDE Super Admin"}</p>
        </div>

        <nav className="space-y-1 px-3 py-4">
          {navItems.filter((item) => !(user?.role === "super_admin" && item.to === "/organisation")).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive ? "bg-white text-[#0A2E1A]" : "text-white/90 hover:bg-white/10"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

          {user?.role === "super_admin" && (
            <div className="mt-5 border-t border-white/15 pt-4">
              <p className="px-3 pb-2 text-xs font-medium text-white/75">MCDE Administration</p>
              {adminItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                        isActive ? "bg-white text-[#0A2E1A]" : "text-white/90 hover:bg-white/10"
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          )}
        </nav>
      </div>

      <div className="border-t border-white/15 p-4">
        <p className="truncate text-xs text-white/80">{user?.email}</p>
        <button
          onClick={handleLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/25 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10 whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FFF9] text-[#0A2E1A]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{renderNav()}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 shrink-0">{renderNav()}</div>
          <button
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-[#0A2E1A]/30"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-[#D9EAE0] bg-white px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="rounded-lg border border-[#D9EAE0] p-2 text-[#0A2E1A] lg:hidden"
              aria-label="Toggle menu"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="min-w-0">
              <p className="text-xs text-[#3B5E4A] truncate">{breadcrumb}</p>
              <h1 className="font-display text-lg font-semibold text-[#0A2E1A] truncate">{title}</h1>
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
        <EdoFooter />
      </div>
    </div>
  );
}
