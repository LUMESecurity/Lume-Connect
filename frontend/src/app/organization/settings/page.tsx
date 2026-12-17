"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OrganizationHeader } from "@/components/OrganizationHeader";
import { getCurrentUser } from "@/lib/supabase/service";
import {
  AuthUser,
  MemberStatus,
  Organization,
  OrganizationMember,
  PresenceStatus,
  SeatUsageSummary,
  UserRole,
} from "@/lib/supabase/types";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Globe,
  Loader2,
  Lock,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";

const ALLOWED_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

const ROLE_BADGES: Record<string, { bg: string; text: string; border: string; label: string }> = {
  org_admin: {
    bg: "bg-purple-50",
    text: "text-purple-700",
    border: "border-purple-200",
    label: "Org Admin",
  },
  manager: {
    bg: "bg-blue-50",
    text: "text-blue-700",
    border: "border-blue-200",
    label: "Manager",
  },
  member: {
    bg: "bg-slate-50",
    text: "text-slate-700",
    border: "border-slate-200",
    label: "Member",
  },
};

const STATUS_BADGES: Record<MemberStatus, { bg: string; text: string; dot: string; label: string }> = {
  active: {
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
    label: "Active",
  },
  invited: {
    bg: "bg-amber-50",
    text: "text-amber-700",
    dot: "bg-amber-500",
    label: "Invited",
  },
  deactivated: {
    bg: "bg-red-50",
    text: "text-red-700",
    dot: "bg-red-500",
    label: "Deactivated",
  },
};

const PRESENCE_DOTS: Record<PresenceStatus, string> = {
  available: "bg-emerald-500",
  busy: "bg-amber-500",
  in_meeting: "bg-indigo-500",
  offline: "bg-slate-400",
};

export default function WorkspaceSettingsPage() {
  const router = useRouter();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const employeeRoleSelectId = useId();

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);

  // Status feedback
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Settings form state
  const [workspaceName, setWorkspaceName] = useState("");
  const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
  const [newDomainInput, setNewDomainInput] = useState("");
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Directory search & filter
  const [searchQuery, setSearchQuery] = useState("");

  // Add Employee Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addRole, setAddRole] = useState<UserRole>("member");
  const [addDisplayName, setAddDisplayName] = useState("");
  const [addJobTitle, setAddJobTitle] = useState("");
  const [addPhone, setAddPhone] = useState("");
  const [addStatus, setAddStatus] = useState<"invited" | "active">("invited");
  const [addingEmployee, setAddingEmployee] = useState(false);
  const [addModalError, setAddModalError] = useState<string | null>(null);
  const [seatUsage, setSeatUsage] = useState<SeatUsageSummary | null>(null);
  const [planName, setPlanName] = useState<string>("Starter");

  // Remove Employee Modal state
  const [memberToRemove, setMemberToRemove] = useState<OrganizationMember | null>(null);
  const [removingEmployee, setRemovingEmployee] = useState(false);

  // Action in progress (e.g. updating a member)
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);

  useEffect(() => {
    async function loadSettings() {
      try {
        const user = await getCurrentUser();
        if (!user) {
          router.replace("/superadmin/login");
          return;
        }
        setCurrentUser(user);

        // Fetch organization settings & members
        const res = await fetch("/api/organization/settings");
        if (res.status === 403) {
          setAuthorized(false);
          setLoading(false);
          return;
        }

        if (!res.ok) {
          throw new Error("Failed to load workspace settings.");
        }

        const json = await res.json();
        setAuthorized(true);
        if (json.organization) {
          setOrganization(json.organization);
          setWorkspaceName(json.organization.name || "");
          setAllowedDomains(json.organization.allowed_domains || []);
          setLogoPreview(json.organization.logo_url || null);
        }
        if (Array.isArray(json.members)) {
          setMembers(json.members);
        }
        if (json.seatUsage) {
          setSeatUsage(json.seatUsage);
        }
        if (typeof json.planName === "string") {
          setPlanName(json.planName);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error loading settings";
        setErrorMsg(msg);
      } finally {
        setLoading(false);
      }
    }

    loadSettings();
  }, [router]);

  // Count active Organization Admins
  const activeAdminCount = members.filter(
    (m) => m.role === "org_admin" && m.status === "active"
  ).length;

  const isLastActiveAdmin = (member: OrganizationMember) => {
    return member.role === "org_admin" && member.status === "active" && activeAdminCount <= 1;
  };

  // Workspace Settings Logo Change
  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setErrorMsg("Invalid logo format. Only PNG, JPEG, and WebP are allowed.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setErrorMsg("Logo file size exceeds 5MB limit.");
      return;
    }

    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  };

  // Add Allowed Domain
  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    let domain = newDomainInput.trim().toLowerCase();
    if (!domain) return;
    if (!domain.startsWith("@")) domain = `@${domain}`;

    if (!allowedDomains.includes(domain)) {
      setAllowedDomains([...allowedDomains, domain]);
    }
    setNewDomainInput("");
  };

  // Remove Allowed Domain
  const handleRemoveDomain = (domainToRemove: string) => {
    setAllowedDomains(allowedDomains.filter((d) => d !== domainToRemove));
  };

  // Save Workspace Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingSettings(true);

    try {
      let res: Response;

      if (logoFile) {
        const formData = new FormData();
        formData.append("logo", logoFile);
        formData.append("name", workspaceName);
        formData.append("allowed_domains", JSON.stringify(allowedDomains));

        res = await fetch("/api/organization/settings", {
          method: "PATCH",
          body: formData,
        });
      } else {
        res = await fetch("/api/organization/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: workspaceName,
            allowed_domains: allowedDomains,
            logo_url: logoPreview || "",
          }),
        });
      }

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to save workspace settings.");
      }

      setOrganization(json.organization);
      setLogoFile(null);
      setSuccessMsg("Workspace settings updated successfully.");
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save settings.";
      setErrorMsg(msg);
    } finally {
      setSavingSettings(false);
    }
  };

  // Helper to recompute seat usage locally after member mutations
  const syncLocalSeatUsage = (updatedMembers: OrganizationMember[]) => {
    setSeatUsage((prev) => {
      if (!prev) return prev;
      const activeCount = updatedMembers.filter((m) => m.status === "active").length;
      const invitedCount = updatedMembers.filter((m) => m.status === "invited").length;
      const deactivatedCount = updatedMembers.filter((m) => m.status === "deactivated").length;
      const usedSeats = activeCount + invitedCount;
      return {
        ...prev,
        active_count: activeCount,
        invited_count: invitedCount,
        deactivated_count: deactivatedCount,
        used_seats: usedSeats,
        available_seats: Math.max(0, prev.seat_limit - usedSeats),
        is_limit_reached: usedSeats >= prev.seat_limit,
      };
    });
  };

  // Add / Invite Employee Submission
  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddModalError(null);
    setAddingEmployee(true);

    try {
      const endpoint =
        addStatus === "invited"
          ? "/api/organization/invites"
          : "/api/organization/settings";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: addEmail,
          role: addRole,
          display_name: addDisplayName,
          job_title: addJobTitle,
          phone: addPhone,
          status: addStatus,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to add employee.");
      }

      const nextMembers = [...members, json.member];
      setMembers(nextMembers);
      if (json.seatUsage) {
        setSeatUsage(json.seatUsage);
      } else {
        syncLocalSeatUsage(nextMembers);
      }
      setShowAddModal(false);
      setAddEmail("");
      setAddDisplayName("");
      setAddJobTitle("");
      setAddPhone("");
      setAddRole("member");
      setAddStatus("invited");
      setSuccessMsg(
        addStatus === "invited"
          ? `Invitation sent to ${json.member.email}.`
          : `Employee ${json.member.email} added successfully.`
      );
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to add employee.";
      setAddModalError(msg);
    } finally {
      setAddingEmployee(false);
    }
  };

  // Inline Role Change
  const handleRoleChange = async (member: OrganizationMember, newRole: UserRole) => {
    if (member.role === newRole) return;
    setErrorMsg(null);
    setUpdatingMemberId(member.id);

    try {
      const res = await fetch(`/api/organization/members/${encodeURIComponent(member.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: newRole }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to update member role.");
      }

      const nextMembers = members.map((m) => (m.id === member.id ? json.member : m));
      setMembers(nextMembers);
      syncLocalSeatUsage(nextMembers);
      setSuccessMsg(`Role for ${member.email} updated to ${newRole}.`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Role update error.";
      setErrorMsg(msg);
    } finally {
      setUpdatingMemberId(null);
    }
  };

  // Toggle Deactivate / Reactivate
  const handleToggleStatus = async (member: OrganizationMember) => {
    setErrorMsg(null);
    const newStatus: MemberStatus = member.status === "active" ? "deactivated" : "active";
    setUpdatingMemberId(member.id);

    try {
      const res = await fetch(`/api/organization/members/${encodeURIComponent(member.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to change member status.");
      }

      const nextMembers = members.map((m) => (m.id === member.id ? json.member : m));
      setMembers(nextMembers);
      syncLocalSeatUsage(nextMembers);
      setSuccessMsg(
        `Account for ${member.email} has been ${
          newStatus === "deactivated" ? "deactivated and active sessions revoked" : "reactivated"
        }.`
      );
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Status update error.";
      setErrorMsg(msg);
    } finally {
      setUpdatingMemberId(null);
    }
  };

  // Confirm Remove Employee
  const handleConfirmRemove = async () => {
    if (!memberToRemove) return;
    setErrorMsg(null);
    setRemovingEmployee(true);

    try {
      const res = await fetch(
        `/api/organization/members/${encodeURIComponent(memberToRemove.id)}`,
        { method: "DELETE" }
      );

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to remove employee.");
      }

      const nextMembers = members.filter((m) => m.id !== memberToRemove.id);
      setMembers(nextMembers);
      syncLocalSeatUsage(nextMembers);
      setSuccessMsg(`Employee ${memberToRemove.email} removed and access revoked.`);
      setMemberToRemove(null);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to remove employee.";
      setErrorMsg(msg);
    } finally {
      setRemovingEmployee(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <div className="flex flex-col items-center gap-3 text-slate-500 text-sm">
          <Loader2 className="w-8 h-8 animate-spin text-[#243354]" />
          <span>Loading workspace settings...</span>
        </div>
      </div>
    );
  }

  // Access Denied State for non-org_admin
  if (!authorized) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 font-sans">
        <OrganizationHeader user={currentUser} />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto border border-red-100">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-extrabold text-[#243354]">Access Denied</h1>
            <p className="text-sm text-slate-500 leading-relaxed">
              Workspace Settings & Employee Management are restricted strictly to Organization Administrators.
            </p>
            <div className="pt-2">
              <Link
                href="/organization/dashboard"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#243354] text-white hover:bg-[#1A253D] transition-colors"
              >
                Return to Dashboard
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Filtered members by search
  const filteredMembers = members.filter((m) => {
    const q = searchQuery.toLowerCase();
    return (
      m.email.toLowerCase().includes(q) ||
      (m.display_name && m.display_name.toLowerCase().includes(q)) ||
      (m.job_title && m.job_title.toLowerCase().includes(q))
    );
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 font-sans">
      <OrganizationHeader user={currentUser} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
        {/* Banner Feedback */}
        {successMsg && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-3 shadow-xs">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <span className="font-medium">{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-center gap-3 shadow-xs">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
            <span className="font-medium">{errorMsg}</span>
          </div>
        )}

        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-[#243354]/5 text-[#243354] border border-[#243354]/10 mb-2">
              <Shield className="w-3.5 h-3.5 text-[#243354]" />
              <span>Org Admin Portal</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#243354] tracking-tight">
              Organization & Employee Management
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Configure workspace branding, allowed email domains, and manage employee accounts and roles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            {seatUsage && (
              <Link
                href="/organization/settings/billing"
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                  seatUsage.is_limit_reached
                    ? "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
                    : "bg-white text-[#243354] border-slate-200 hover:border-[#243354]"
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>
                  {planName}: {seatUsage.used_seats}/{seatUsage.seat_limit} seats
                </span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => {
                setAddModalError(null);
                setShowAddModal(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#243354] text-white hover:bg-[#1A253D] shadow-xs transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-[#D9B68F]" />
              <span>+ Invite / Add Employee</span>
            </button>
          </div>
        </div>

        {/* Seat Limit Reached Warning */}
        {seatUsage?.is_limit_reached && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <span>
                <strong>Seat limit reached ({seatUsage.used_seats}/{seatUsage.seat_limit} used).</strong>{" "}
                Upgrade your plan or deactivate unused accounts below before inviting new employees.
              </span>
            </div>
            <Link
              href="/organization/settings/billing"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#243354] text-white hover:bg-[#1A253D] self-start sm:self-auto"
            >
              <CreditCard className="w-3.5 h-3.5 text-[#D9B68F]" />
              <span>Upgrade Plan</span>
            </Link>
          </div>
        )}

        {/* Section 1: Workspace Settings Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-6 border-b border-slate-100 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#243354]/10 text-[#243354] flex items-center justify-center font-bold">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#243354]">Workspace Profile & Security</h2>
              <p className="text-xs text-slate-500">
                Workspace identity, official logo in org-assets bucket, and email domain restrictions.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Workspace Logo Column */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Organization Logo
                </label>
                <div className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50 hover:bg-slate-50 transition-colors">
                  <div className="w-20 h-20 rounded-xl overflow-hidden bg-white border border-slate-200 flex items-center justify-center shadow-xs mb-3">
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={logoPreview}
                        alt="Workspace Logo"
                        className="w-full h-full object-contain p-1"
                      />
                    ) : (
                      <Building2 className="w-8 h-8 text-slate-400" />
                    )}
                  </div>

                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleLogoChange}
                  />

                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 shadow-2xs transition-colors cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-[#243354]" />
                    Upload Logo
                  </button>
                  <span className="text-[10px] text-slate-400 mt-2 text-center">
                    PNG, JPG, WebP up to 5MB
                  </span>
                </div>
              </div>

              {/* Workspace Info & Allowed Domains */}
              <div className="md:col-span-2 space-y-5">
                {/* Workspace Name */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Workspace Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder="e.g. Acme Corporation"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-hidden focus:border-[#243354] focus:ring-2 focus:ring-[#243354]/10 transition-all"
                  />
                </div>

                {/* Primary Tenant Email (Read-only) */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Tenant Primary Account Email
                  </label>
                  <input
                    type="email"
                    disabled
                    value={organization?.email || currentUser?.email || ""}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500 cursor-not-allowed"
                  />
                </div>

                {/* Allowed Domains */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Allowed Email Domains Policy
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Restricts employee invitations to approved domains
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50/50 min-h-[46px]">
                    {allowedDomains.length === 0 ? (
                      <span className="text-xs text-slate-400 italic">
                        No domain restrictions configured (any email permitted).
                      </span>
                    ) : (
                      allowedDomains.map((dom) => (
                        <span
                          key={dom}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#243354]/10 text-[#243354] border border-[#243354]/20"
                        >
                          <Globe className="w-3 h-3 text-[#243354]" />
                          <span>{dom}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDomain(dom)}
                            className="p-0.5 hover:text-red-600 rounded cursor-pointer"
                            title="Remove domain"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  {/* Add Domain Input */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newDomainInput}
                      onChange={(e) => setNewDomainInput(e.target.value)}
                      placeholder="e.g. @company.com or company.com"
                      className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-hidden focus:border-[#243354]"
                    />
                    <button
                      type="button"
                      onClick={handleAddDomain}
                      className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Domain
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-slate-100 pt-4">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#243354] text-white hover:bg-[#1A253D] disabled:opacity-50 transition-all shadow-xs cursor-pointer"
              >
                {savingSettings ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#D9B68F]" />
                    <span>Saving Settings...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 text-[#D9B68F]" />
                    <span>Save Workspace Settings</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Section 2: Employee Directory & Account Management */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden space-y-4">
          <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#243354]/10 text-[#243354] flex items-center justify-center font-bold">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#243354]">
                  Employee Directory ({members.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Manage team accounts, assign roles, toggle activation, and revoke sessions.
                </p>
              </div>
            </div>

            {/* Search Box */}
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, email, title..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 text-xs text-slate-900 focus:outline-hidden focus:bg-white focus:border-[#243354]"
              />
            </div>
          </div>

          {/* Table Container */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 uppercase tracking-wider font-bold">
                  <th className="py-3 px-6">Employee</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Presence</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No employees match your search criteria.
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((member) => {
                    const isLastAdmin = isLastActiveAdmin(member);
                    const isSelf = member.email.toLowerCase() === currentUser?.email?.toLowerCase();
                    const statusInfo = STATUS_BADGES[member.status] || STATUS_BADGES.active;
                    const presenceDot = PRESENCE_DOTS[member.presence_status] || "bg-slate-400";
                    const isUpdating = updatingMemberId === member.id;

                    return (
                      <tr key={member.id} className="hover:bg-slate-50/60 transition-colors">
                        {/* Member Identity */}
                        <td className="py-3.5 px-6">
                          <div className="flex items-center gap-3">
                            <div className="relative">
                              {member.avatar_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={member.avatar_url}
                                  alt={member.display_name || member.email}
                                  className="w-9 h-9 rounded-xl object-cover border border-slate-200"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-xl bg-[#243354] text-[#D9B68F] flex items-center justify-center font-bold text-xs">
                                  {(member.display_name || member.email).charAt(0).toUpperCase()}
                                </div>
                              )}
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${presenceDot}`}
                                title={`Presence: ${member.presence_status}`}
                              />
                            </div>
                            <div className="flex flex-col">
                              <span className="font-bold text-slate-900 leading-tight">
                                {member.display_name || member.email.split("@")[0]}
                                {isSelf && (
                                  <span className="ml-1.5 text-[10px] text-slate-400 font-normal">
                                    (You)
                                  </span>
                                )}
                              </span>
                              <span className="text-[11px] text-slate-500 leading-tight">
                                {member.email}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Contact & Job Title */}
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col">
                            <span className="font-semibold text-slate-700">
                              {member.job_title || "—"}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {member.phone || "No phone"}
                            </span>
                          </div>
                        </td>

                        {/* Presence */}
                        <td className="py-3.5 px-4 capitalize text-slate-600">
                          <span className="inline-flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${presenceDot}`} />
                            {member.presence_status.replace("_", " ")}
                          </span>
                        </td>

                        {/* Role Dropdown */}
                        <td className="py-3.5 px-4">
                          <div className="relative">
                            <select
                              aria-label={`Role for ${member.display_name || member.email}`}
                              value={member.role}
                              disabled={isUpdating || isLastAdmin}
                              onChange={(e) => handleRoleChange(member, e.target.value as UserRole)}
                              className={`px-2.5 py-1 rounded-lg border text-xs font-semibold focus:outline-hidden cursor-pointer disabled:cursor-not-allowed ${
                                ROLE_BADGES[member.role]?.bg || "bg-slate-50"
                              } ${ROLE_BADGES[member.role]?.text || "text-slate-700"} ${
                                ROLE_BADGES[member.role]?.border || "border-slate-200"
                              }`}
                            >
                              <option value="org_admin">Org Admin</option>
                              <option value="manager">Manager</option>
                              <option value="member">Member</option>
                            </select>
                            {isLastAdmin && (
                              <div className="mt-1 text-[10px] text-amber-600 font-semibold flex items-center gap-1">
                                <ShieldAlert className="w-3 h-3 flex-shrink-0" />
                                <span>Sole Admin</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Status Badge */}
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-slate-200 ${statusInfo.bg} ${statusInfo.text}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dot}`} />
                            {statusInfo.label}
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-6 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {/* Deactivate / Reactivate Toggle */}
                            <button
                              type="button"
                              disabled={isUpdating || isLastAdmin}
                              onClick={() => handleToggleStatus(member)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                member.status === "active"
                                  ? "text-slate-600 hover:text-amber-700 hover:bg-amber-50 border-slate-200"
                                  : "text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200"
                              }`}
                              title={
                                isLastAdmin
                                  ? "Cannot deactivate the sole active Organization Admin."
                                  : member.status === "active"
                                  ? "Deactivate and immediately revoke active sessions"
                                  : "Reactivate account"
                              }
                            >
                              {member.status === "active" ? (
                                <>
                                  <UserMinus className="w-3.5 h-3.5" />
                                  <span>Deactivate</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Reactivate</span>
                                </>
                              )}
                            </button>

                            {/* Remove Button */}
                            <button
                              type="button"
                              disabled={isUpdating || isLastAdmin}
                              onClick={() => setMemberToRemove(member)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors border border-transparent hover:border-red-200 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                              title={
                                isLastAdmin
                                  ? "Cannot remove the sole active Organization Admin."
                                  : "Remove employee"
                              }
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Add Employee Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-xl space-y-5 animate-in fade-in-50 zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#243354]/10 text-[#243354] flex items-center justify-center">
                  <UserPlus className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold text-[#243354]">Add New Employee</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addModalError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{addModalError}</span>
                </div>
                {addModalError.toLowerCase().includes("seat limit") && (
                  <Link
                    href="/organization/settings/billing"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#243354] text-white hover:bg-[#1A253D]"
                  >
                    <CreditCard className="w-3 h-3 text-[#D9B68F]" />
                    <span>Upgrade Plan &amp; Billing</span>
                  </Link>
                )}
              </div>
            )}

            <form onSubmit={handleAddEmployee} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Employee Email <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="e.g. employee@company.com"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-hidden focus:border-[#243354]"
                />
                {allowedDomains.length > 0 && (
                  <span className="text-[10px] text-slate-400">
                    Must match allowed domains: {allowedDomains.join(", ")}
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor={employeeRoleSelectId} className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Role Assigned
                </label>
                <select
                  id={employeeRoleSelectId}
                  value={addRole}
                  onChange={(e) => setAddRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-hidden focus:border-[#243354]"
                >
                  <option value="member">Member</option>
                  <option value="manager">Manager</option>
                  <option value="org_admin">Organization Admin</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Onboarding Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAddStatus("invited")}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      addStatus === "invited"
                        ? "bg-[#243354] text-white border-[#243354]"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Send Invite (Invited)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddStatus("active")}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      addStatus === "active"
                        ? "bg-[#243354] text-white border-[#243354]"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Add Active Now
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Display Name
                </label>
                <input
                  type="text"
                  value={addDisplayName}
                  onChange={(e) => setAddDisplayName(e.target.value)}
                  placeholder="e.g. Jordan Smith"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-hidden focus:border-[#243354]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Job Title
                  </label>
                  <input
                    type="text"
                    value={addJobTitle}
                    onChange={(e) => setAddJobTitle(e.target.value)}
                    placeholder="e.g. Security Analyst"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-hidden focus:border-[#243354]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={addPhone}
                    onChange={(e) => setAddPhone(e.target.value)}
                    placeholder="e.g. +1 555-0100"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-hidden focus:border-[#243354]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingEmployee}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#243354] text-white hover:bg-[#1A253D] disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
                >
                  {addingEmployee ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D9B68F]" />
                      <span>Adding...</span>
                    </>
                  ) : (
                    <span>Add Employee</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove Employee Confirmation Modal */}
      {memberToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-6 shadow-xl space-y-4 animate-in fade-in-50 zoom-in-95">
            <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto border border-red-100">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-base font-bold text-[#243354]">Confirm Employee Removal</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Are you sure you want to remove{" "}
                <span className="font-bold text-slate-900">{memberToRemove.email}</span>?
                This will immediately delete their profile and revoke all active sessions.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={removingEmployee}
                onClick={() => setMemberToRemove(null)}
                className="flex-1 px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingEmployee}
                onClick={handleConfirmRemove}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
              >
                {removingEmployee ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <span>Yes, Remove</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
