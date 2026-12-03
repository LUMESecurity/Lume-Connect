"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { OrganizationHeader } from "@/components/OrganizationHeader";
import { getCurrentUser } from "@/lib/supabase/service";
import { AuthUser, OrganizationMember, PresenceStatus } from "@/lib/supabase/types";
import {
  AlertCircle,
  Briefcase,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Phone,
  Save,
  Shield,
  User,
  X,
} from "lucide-react";

const PRESENCE_OPTIONS: {
  value: PresenceStatus;
  label: string;
  description: string;
  dotColor: string;
  borderColor: string;
}[] = [
  {
    value: "available",
    label: "Available",
    description: "Active and ready to collaborate",
    dotColor: "bg-emerald-500",
    borderColor: "peer-checked:border-emerald-500 peer-checked:bg-emerald-50/40",
  },
  {
    value: "busy",
    label: "Busy",
    description: "Focusing, do not disturb",
    dotColor: "bg-amber-500",
    borderColor: "peer-checked:border-amber-500 peer-checked:bg-amber-50/40",
  },
  {
    value: "in_meeting",
    label: "In a Meeting",
    description: "Currently in a video or voice session",
    dotColor: "bg-indigo-500",
    borderColor: "peer-checked:border-indigo-500 peer-checked:bg-indigo-50/40",
  },
  {
    value: "offline",
    label: "Offline",
    description: "Away from workspace",
    dotColor: "bg-slate-400",
    borderColor: "peer-checked:border-slate-500 peer-checked:bg-slate-50",
  },
];

const ALLOWED_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

export default function EmployeeProfilePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<OrganizationMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form fields
  const [displayName, setDisplayName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>("available");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  useEffect(() => {
    async function loadData() {
      try {
        const user = await getCurrentUser();
        if (!user) {
          router.replace("/superadmin/login");
          return;
        }
        setCurrentUser(user);

        // Fetch member profile from API
        const res = await fetch("/api/organization/profile");
        if (res.ok) {
          const json = await res.json();
          if (json.profile) {
            const p = json.profile as OrganizationMember;
            setProfile(p);
            setDisplayName(p.display_name || user.name || "");
            setJobTitle(p.job_title || "");
            setPhone(p.phone || "");
            setPresenceStatus(p.presence_status || "available");
            setAvatarPreview(p.avatar_url || null);
          }
        } else {
          // Fallback from user session
          setDisplayName(user.name || "");
        }
      } catch (err) {
        console.warn("Failed to load profile:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [router]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setErrorMsg("Invalid file type. Only PNG, JPEG, and WebP are allowed.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setErrorMsg("File size exceeds 5MB limit. Please choose a smaller image.");
      return;
    }

    setAvatarFile(file);
    const previewUrl = URL.createObjectURL(file);
    setAvatarPreview(previewUrl);
  };

  const handleRemovePhoto = () => {
    setAvatarFile(null);
    setAvatarPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSaving(true);

    try {
      let res: Response;

      if (avatarFile) {
        // Send multipart form data with file
        const formData = new FormData();
        formData.append("avatar", avatarFile);
        formData.append("display_name", displayName);
        formData.append("job_title", jobTitle);
        formData.append("phone", phone);
        formData.append("presence_status", presenceStatus);

        res = await fetch("/api/organization/profile", {
          method: "PATCH",
          body: formData,
        });
      } else {
        // Send JSON
        res = await fetch("/api/organization/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            display_name: displayName,
            job_title: jobTitle,
            phone,
            presence_status: presenceStatus,
            avatar_url: avatarPreview || "",
          }),
        });
      }

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to update profile.");
      }

      setProfile(json.profile);
      setSuccessMsg("Profile and presence updated successfully.");
      setAvatarFile(null);

      // Update current user cache in state
      if (currentUser) {
        setCurrentUser({
          ...currentUser,
          display_name: displayName,
          avatar_url: json.profile?.avatar_url || avatarPreview || undefined,
          presence_status: presenceStatus,
        });
      }

      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save profile.";
      setErrorMsg(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <div className="flex flex-col items-center gap-3 text-slate-500 text-sm">
          <Loader2 className="w-8 h-8 animate-spin text-[#243354]" />
          <span>Loading employee profile...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 font-sans">
      <OrganizationHeader user={currentUser} presenceStatus={presenceStatus} />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
        {/* Banner Alert Feedback */}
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

        {/* Page Title & Intro */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#243354] tracking-tight">
              Employee Profile
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Manage your personal information, contact info, and workspace presence status.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#243354]/5 text-[#243354] border border-[#243354]/10">
              <Shield className="w-3.5 h-3.5 text-[#243354]" />
              Role: <span className="font-bold capitalize">{profile?.role?.replace("_", " ") || currentUser?.role || "Member"}</span>
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Section 1: Profile Photo Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-9 h-9 rounded-xl bg-[#243354]/10 text-[#243354] flex items-center justify-center font-bold">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#243354]">Profile Photo</h2>
                <p className="text-xs text-slate-500">
                  PNG, JPG, or WebP up to 5MB. Stored securely in the Supabase avatars bucket.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-6">
              {/* Avatar Preview */}
              <div className="relative group">
                <div className="w-24 h-24 rounded-2xl overflow-hidden bg-slate-100 border-2 border-slate-200 flex items-center justify-center shadow-xs">
                  {avatarPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarPreview}
                      alt="Avatar Preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-[#243354] text-[#D9B68F] flex items-center justify-center font-extrabold text-3xl">
                      {(displayName || currentUser?.name || currentUser?.email || "U").charAt(0).toUpperCase()}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute bottom-0 right-0 p-1.5 rounded-lg bg-[#243354] text-white hover:bg-[#1A253D] shadow-md border-2 border-white transition-all cursor-pointer"
                  title="Upload photo"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Upload Controls */}
              <div className="flex-1 space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                />

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#243354] text-white hover:bg-[#1A253D] transition-colors shadow-xs cursor-pointer"
                  >
                    Upload New Photo
                  </button>

                  {avatarPreview && (
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-red-700 hover:bg-red-50 border border-slate-200 transition-colors inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>

                <p className="text-xs text-slate-400">
                  Square images recommended for crisp rendering across team channels and member lists.
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: Contact & Identity Info */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-9 h-9 rounded-xl bg-[#243354]/10 text-[#243354] flex items-center justify-center font-bold">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#243354]">Personal Information</h2>
                <p className="text-xs text-slate-500">
                  Your identity visible to coworkers and organization managers.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Display Name */}
              <div className="space-y-1.5 sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Display Name <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Alex Rivera"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-hidden focus:border-[#243354] focus:ring-2 focus:ring-[#243354]/10 transition-all"
                  />
                </div>
              </div>

              {/* Email (Read-only) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Organization Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    disabled
                    value={profile?.email || currentUser?.email || ""}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500 cursor-not-allowed"
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  Email changes must be requested through your organization admin.
                </p>
              </div>

              {/* Job Title */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Job Title
                </label>
                <div className="relative">
                  <Briefcase className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="e.g. Senior Security Engineer"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-hidden focus:border-[#243354] focus:ring-2 focus:ring-[#243354]/10 transition-all"
                  />
                </div>
              </div>

              {/* Phone / Contact */}
              <div className="space-y-1.5 sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Phone / Direct Contact
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +1 (555) 019-2834"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-hidden focus:border-[#243354] focus:ring-2 focus:ring-[#243354]/10 transition-all"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Manual Presence Override */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-2xs space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-9 h-9 rounded-xl bg-[#243354]/10 text-[#243354] flex items-center justify-center font-bold">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#243354]">Manual Presence Status</h2>
                <p className="text-xs text-slate-500">
                  Override your live status indicator shown to colleagues in channels and meeting rosters.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {PRESENCE_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className="relative flex items-center gap-3.5 p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition-all cursor-pointer has-checked:border-[#243354] has-checked:bg-[#243354]/5 has-checked:shadow-2xs"
                >
                  <input
                    type="radio"
                    name="presence_status"
                    value={opt.value}
                    checked={presenceStatus === opt.value}
                    onChange={() => setPresenceStatus(opt.value)}
                    className="sr-only"
                  />
                  <span className={`w-3.5 h-3.5 rounded-full ${opt.dotColor} flex-shrink-0 shadow-xs`} />
                  <div className="flex flex-col text-left">
                    <span className="text-sm font-bold text-slate-900 leading-tight">
                      {opt.label}
                    </span>
                    <span className="text-xs text-slate-500 leading-tight mt-0.5">
                      {opt.description}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Action Footer */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold bg-[#243354] text-white hover:bg-[#1A253D] disabled:opacity-50 transition-all shadow-xs cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#D9B68F]" />
                  <span>Saving Profile...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 text-[#D9B68F]" />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
