"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OrganizationHeader } from "@/components/OrganizationHeader";
import { getCurrentUser } from "@/lib/supabase/service";
import { AuthUser } from "@/lib/supabase/types";
import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  Mail,
  Settings,
  Shield,
  ShieldCheck,
  User,
} from "lucide-react";

export default function OrganizationDashboardPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    async function verifySession() {
      const user = await getCurrentUser();
      if (!user) {
        router.replace("/superadmin/login");
        return;
      }
      setCurrentUser(user);
    }

    verifySession();
  }, [router]);

  const isOrgAdmin =
    currentUser?.role === "org_admin" ||
    currentUser?.role === "organization" ||
    currentUser?.role === "super_admin";

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 font-sans">
      <OrganizationHeader user={currentUser} />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
        {/* Welcome Hero Banner */}
        <div className="bg-gradient-to-r from-[#243354] to-[#1B2240] rounded-2xl p-8 sm:p-10 text-white relative overflow-hidden shadow-lg shadow-[#243354]/10">
          <div className="absolute top-0 right-0 -mr-16 -mt-16 w-80 h-80 rounded-full bg-[#D9B68F]/15 blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-[#D9B68F]/20 text-[#D9B68F] border border-[#D9B68F]/30">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>RBAC Verified: Organization Access</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
              Welcome, {currentUser?.display_name || currentUser?.name || "Organization"}!
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              You are signed in to your dedicated organization workspace. Manage your employee profile, presence, and team settings.
            </p>
          </div>
        </div>

        {/* Quick Action Navigation Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <Link
            href="/organization/profile"
            className="group bg-white rounded-2xl border border-slate-200 hover:border-[#243354] p-6 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#243354]/10 text-[#243354] group-hover:bg-[#243354] group-hover:text-[#D9B68F] flex items-center justify-center transition-colors">
                <User className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 group-hover:text-[#243354] transition-colors">
                  My Profile & Presence
                </h3>
                <p className="text-xs text-slate-500">
                  Update your avatar, contact details, and manual presence indicator.
                </p>
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-[#243354] group-hover:translate-x-1 transition-all" />
          </Link>

          {isOrgAdmin ? (
            <Link
              href="/organization/settings"
              className="group bg-white rounded-2xl border border-slate-200 hover:border-[#243354] p-6 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#243354]/10 text-[#243354] group-hover:bg-[#243354] group-hover:text-[#D9B68F] flex items-center justify-center transition-colors">
                  <Settings className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 group-hover:text-[#243354] transition-colors">
                    Workspace & Team Settings
                  </h3>
                  <p className="text-xs text-slate-500">
                    Manage workspace branding, allowed email domains, and employee accounts.
                  </p>
                </div>
              </div>
              <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-[#243354] group-hover:translate-x-1 transition-all" />
            </Link>
          ) : (
            <div className="bg-slate-50/70 rounded-2xl border border-slate-200 p-6 flex items-center gap-4 text-slate-400">
              <div className="w-12 h-12 rounded-xl bg-slate-200 text-slate-400 flex items-center justify-center">
                <Settings className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-500">Workspace Management</h3>
                <p className="text-xs text-slate-400">
                  Restricted to Organization Administrators.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Status Metrics Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Tenant Status
              </span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl font-extrabold text-[#243354]">Active &bull; Verified</div>
            <p className="text-xs text-slate-400 mt-1">
              Provisioned by Super Admin with full tenant privileges
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Assigned RBAC Role
              </span>
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <KeyRound className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl font-extrabold text-[#243354] capitalize">
              {currentUser?.role?.replace("_", " ") || "Member"}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Access restricted to organization workspace (RBAC enforced)
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Database Isolation
              </span>
              <div className="w-8 h-8 rounded-lg bg-[#D9B68F]/20 text-[#243354] flex items-center justify-center">
                <Shield className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl font-extrabold text-[#243354]">Supabase RLS Active</div>
            <p className="text-xs text-slate-400 mt-1">
              Data encrypted and isolated in PostgreSQL backend
            </p>
          </div>
        </div>

        {/* Organization Account Details Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#243354]/10 text-[#243354] flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#243354]">
                Organization Account Profile
              </h2>
              <p className="text-xs text-slate-500">
                Credentials and contact information provisioned in Supabase
              </p>
            </div>
          </div>

          <div className="p-6 divide-y divide-slate-100">
            <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span className="text-xs font-semibold text-slate-500">Organization Name</span>
              <span className="text-sm font-bold text-slate-900">
                {currentUser?.name || "Acme Corporation"}
              </span>
            </div>

            <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span className="text-xs font-semibold text-slate-500">Primary Contact Email</span>
              <span className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                {currentUser?.email || "contact@acme.com"}
              </span>
            </div>

            <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span className="text-xs font-semibold text-slate-500">Tenant Account ID</span>
              <span className="text-xs font-mono bg-slate-50 px-2 py-1 rounded text-slate-600 border border-slate-200">
                {currentUser?.id || "org-tenant-id"}
              </span>
            </div>

            <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span className="text-xs font-semibold text-slate-500">Security Clearance</span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Authenticated Organization Member
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
