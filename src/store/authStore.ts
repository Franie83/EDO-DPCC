import { create } from "zustand";
import { api, setMemoryToken } from "../lib/api";

export interface AuthUser {
  id: number;
  email: string;
  role: "super_admin" | "org_user";
  org_id: number | null;
}

export interface OrgProfileData {
  address?: string;
  contact_name?: string;
  contact_email?: string;
  contact_phone?: string;
  controller_type?: "Controller" | "Processor" | "Both";
  data_collected?: string[];
  purpose?: string;
  storage_location?: string;
  third_parties?: string;
  cross_border?: boolean;
  dpo_name?: string;
  dpo_email?: string;
  dpo_phone?: string;
}

export interface Organisation {
  id: number;
  name: string;
  rc_number: string;
  sector: string;
  website: string;
  number_of_staff: number;
  number_of_data_subjects: number;
  profile: OrgProfileData;
  fee_override_amount?: number | null;
  fee_override_reason?: string | null;
}

export interface FeeCalculation {
  fee_item_id: number;
  fee_item: string;
  pricing_type: string;
  staff_count: number;
  tier_matched: string;
  amount: number;
  vat: number;
  total_amount: number;
  currency: string;
  breakdown: string;
  payment_mode?: "mock" | "paystack";
}

interface AuthState {
  user: AuthUser | null;
  org: Organisation | null;
  currentFee: FeeCalculation | null;
  hasPaidAccess: boolean;
  initialized: boolean;
  initAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: { email: string; password: string; org_name: string; number_of_staff: number }) => Promise<void>;
  logout: () => Promise<void>;
  fetchOrgContext: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  org: null,
  currentFee: null,
  hasPaidAccess: false,
  initialized: false,

  initAuth: async () => {
    try {
      const res = await api.post("/api/auth/refresh");
      setMemoryToken(res.data.access_token);
      set({ user: res.data.user, initialized: true });
      await get().fetchOrgContext();
    } catch {
      setMemoryToken(null);
      set({ user: null, org: null, currentFee: null, hasPaidAccess: false, initialized: true });
    }
  },

  login: async (email, password) => {
    const res = await api.post("/api/auth/login", { email, password });
    setMemoryToken(res.data.access_token);
    set({ user: res.data.user });
    await get().fetchOrgContext();
  },

  register: async (payload) => {
    const res = await api.post("/api/auth/register", payload);
    setMemoryToken(res.data.access_token);
    set({ user: res.data.user });
    await get().fetchOrgContext();
  },

  logout: async () => {
    try {
      await api.post("/api/auth/logout");
    } finally {
      setMemoryToken(null);
      set({ user: null, org: null, currentFee: null, hasPaidAccess: false });
    }
  },

  fetchOrgContext: async () => {
    try {
      const res = await api.get("/api/org/me");
      set({
        org: res.data.org,
        currentFee: res.data.current_fee,
        hasPaidAccess: Boolean(res.data.has_paid_access),
      });
    } catch {
      // Keep clean state
    }
  },
}));
