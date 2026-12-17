"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { logoutUser } from "@/lib/supabase/service";
import { AuthUser, PresenceStatus } from "@/lib/supabase/types";
import { TravlumeBrand } from "./TravlumeBrand";
import {
  CreditCard,
  LayoutDashboard,
  LogOut,
  Settings,
  User,
} from "lucide-react";

interface OrganizationHeaderProps {
  user: AuthUser | null;
  presenceStatus?: PresenceStatus;
}

const PRESENCE_COLORS: Record<PresenceStatus, { bg: string; dot: string; label: string }> = {
  available: { bg: "bg-emerald-50", dot: "bg-emerald-500", label: "Available" },
  busy: { bg: "bg-amber-50", dot: "bg-amber-500", label: "Busy" },
  in_meeting: { bg: "bg-indigo-50", dot: "bg-indigo-500", label: "In a Meeting" },
  offline: { bg: "bg-slate-100", dot: "bg-slate-400", label: "Offline" },
};

export function OrganizationHeader({ user, presenceStatus = "available" }: OrganizationHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();

  const handleLogout = async () => {
    await logoutUser();
    router.push("/superadmin/login");
    router.refresh();
  };

  const presenceInfo = PRESENCE_COLORS[presenceStatus] || PRESENCE_COLORS.available;
  const isOrgAdmin =
    user?.role === "org_admin" ||
    user?.role === "organization" ||
    user?.role === "super_admin";

  const navLinks = [
    {
      href: "/organization/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      active: pathname === "/organization/dashboard",
    },
    {
      href: "/organization/profile",
      label: "My Profile",
      icon: User,
      active: pathname === "/organization/profile",
    },
    ...(isOrgAdmin
      ? [
          {
            href: "/organization/settings",
            label: "Workspace Settings",
            icon: Settings,
            active: pathname === "/organization/settings",
          },
          {
            href: "/organization/settings/billing",
            label: "Billing & Plan",
            icon: CreditCard,
            active: pathname === "/organization/settings/billing",
          },
        ]
      : []),
  ];

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
      <div className="h-[2px] bg-gradient-to-r from-[#243354] via-[#D9B68F] to-[#243354]" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-18">
          {/* Brand & Navigation */}
          <div className="flex items-center gap-6">
            <Link href="/organization/dashboard" className="transition-opacity hover:opacity-90">
              <TravlumeBrand />
            </Link>

            <nav className="hidden md:flex items-center gap-1 pl-6 border-l border-slate-200">
              {navLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      item.active
                        ? "bg-[#243354] text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Profile & Sign Out */}
          <div className="flex items-center gap-3">
            {/* Live Presence Pill */}
            <div className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-slate-200 ${presenceInfo.bg} text-slate-700`}>
              <span className={`w-2 h-2 rounded-full ${presenceInfo.dot}`} />
              <span>{presenceInfo.label}</span>
            </div>

            {/* Profile Avatar & Info */}
            <Link
              href="/organization/profile"
              className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs text-slate-700 transition-colors"
              title="Edit Profile"
            >
              {user?.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatar_url}
                  alt={user.display_name || user.name || "Avatar"}
                  className="w-7 h-7 rounded-lg object-cover border border-slate-200"
                />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-[#243354] text-[#D9B68F] flex items-center justify-center font-bold text-xs flex-shrink-0">
                  {(user?.display_name || user?.name || user?.email || "U").charAt(0).toUpperCase()}
                </div>
              )}
              <div className="flex flex-col text-left">
                <span className="font-semibold text-slate-900 max-w-[130px] truncate leading-tight">
                  {user?.display_name || user?.name || user?.email?.split("@")[0] || "Employee"}
                </span>
                <span className="text-[10px] text-slate-500 capitalize leading-tight">
                  {user?.role?.replace("_", " ") || "Member"}
                </span>
              </div>
            </Link>

            {/* Sign Out Button */}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-red-700 hover:bg-red-50 border border-slate-200 hover:border-red-200 transition-all cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile Navigation Row */}
        <div className="flex md:hidden items-center gap-2 py-2 border-t border-slate-100 overflow-x-auto">
          {navLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                  item.active
                    ? "bg-[#243354] text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </header>
  );
}
