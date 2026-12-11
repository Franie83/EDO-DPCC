import React, { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useAuthStore } from "./store/authStore";
import PublicPage from "./pages/PublicPage";
import Pricing from "./pages/Pricing";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import OrganisationProfile from "./pages/OrganisationProfile";
import GeneratePolicy from "./pages/GeneratePolicy";
import AssessPolicy from "./pages/AssessPolicy";
import Billing from "./pages/Billing";
import Admin from "./pages/Admin";
import PageBuilder from "./pages/PageBuilder";

function ProtectedRoute({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const { user, initialized } = useAuthStore();
  if (!initialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FFF9] text-sm text-[#3B5E4A]">
        Loading Edo Compliance Workspace...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== "super_admin") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  const initAuth = useAuthStore((s) => s.initAuth);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<PublicPage forcedSlug="/" />} />
        <Route path="/page/pricing" element={<Pricing />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/page/:slug" element={<PublicPage />} />
        <Route path="/login" element={<Login />} />

        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/organisation" element={<ProtectedRoute><OrganisationProfile /></ProtectedRoute>} />
        <Route path="/admin/organisations/:id/profile" element={<ProtectedRoute adminOnly><OrganisationProfile /></ProtectedRoute>} />
        <Route path="/policies" element={<ProtectedRoute><GeneratePolicy /></ProtectedRoute>} />
        <Route path="/assessments" element={<ProtectedRoute><AssessPolicy /></ProtectedRoute>} />
        <Route path="/billing" element={<ProtectedRoute><Billing /></ProtectedRoute>} />

        <Route path="/admin" element={<ProtectedRoute adminOnly><Admin /></ProtectedRoute>} />
        <Route path="/page-builder" element={<ProtectedRoute adminOnly><PageBuilder /></ProtectedRoute>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
