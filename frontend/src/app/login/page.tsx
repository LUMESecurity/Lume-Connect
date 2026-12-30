"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  clearClientAuthState,
  getVerifiedSession,
  loginUser,
  requestPasswordReset,
} from "@/lib/supabase/service";
import { TravlumeBrand } from "@/components/TravlumeBrand";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

const ERROR_MESSAGES: Record<string, string> = {
  account_deactivated:
    "Your employee account has been deactivated. Please contact your organization administrator.",
  org_suspended:
    "This organization account has been suspended. Please contact the Super Administrator.",
  no_membership:
    "No active organization membership was found for your account.",
  invalid_role:
    "Your account role is not authorized to access this workspace.",
  session_expired: "Your session has expired. Please sign in again.",
};

function resolvePostLoginDestination(
  role: string,
  apiRedirectUrl: string,
  requestedRedirect: string | null
): string {
  const safeRequested =
    requestedRedirect &&
    requestedRedirect.startsWith("/") &&
    !requestedRedirect.startsWith("//")
      ? requestedRedirect
      : null;

  if (role === "super_admin") {
    if (safeRequested && safeRequested.startsWith("/superadmin")) {
      return safeRequested;
    }
    return apiRedirectUrl || "/superadmin/add-organization";
  }

  if (safeRequested && safeRequested.startsWith("/organization")) {
    return safeRequested;
  }
  return apiRedirectUrl || "/organization/dashboard";
}

function UnifiedLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [dismissQueryBanner, setDismissQueryBanner] = useState(false);

  const errorCode = searchParams.get("error");
  const resetStatus = searchParams.get("reset");

  const activeErrorMsg =
    errorMsg ??
    (!dismissQueryBanner && errorCode
      ? ERROR_MESSAGES[errorCode] ||
        "Your session could not be verified. Please sign in again."
      : null);

  const activeSuccessMsg =
    successMsg ??
    (!dismissQueryBanner && resetStatus === "success"
      ? "Your password has been updated. Please sign in with your new password."
      : null);

  // Purge stale client auth state when redirected due to revocation
  useEffect(() => {
    if (
      errorCode === "account_deactivated" ||
      errorCode === "org_suspended" ||
      errorCode === "no_membership"
    ) {
      clearClientAuthState();
    }
  }, [errorCode]);

  // Verify if user already has a valid authenticated session
  useEffect(() => {
    let active = true;
    async function verifyExistingSession() {
      try {
        const session = await getVerifiedSession();
        if (!active) return;

        if (session.authenticated && session.user) {
          const destination = resolvePostLoginDestination(
            session.user.role,
            session.redirectUrl || "",
            searchParams.get("redirect")
          );
          router.replace(destination);
        }
      } catch {
        // Stay on login page
      }
    }

    void verifyExistingSession();
    return () => {
      active = false;
    };
  }, [router, searchParams]);

  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setDismissQueryBanner(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg("Please enter your Email ID.");
      return;
    }
    if (!password) {
      setErrorMsg("Please enter your Password.");
      return;
    }

    setLoading(true);

    try {
      const { user, error, redirectUrl } = await loginUser(trimmedEmail, password);

      if (error || !user) {
        setErrorMsg(error || "Invalid email or password.");
        setLoading(false);
        return;
      }

      const destination = resolvePostLoginDestination(
        user.role,
        redirectUrl,
        searchParams.get("redirect")
      );

      window.location.href = destination;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to sign in.";
      setErrorMsg(msg);
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setDismissQueryBanner(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg("Please enter your Email ID to receive a reset link.");
      return;
    }

    setLoading(true);
    try {
      const { error } = await requestPasswordReset(trimmedEmail);
      if (error) {
        setErrorMsg(error);
        setLoading(false);
        return;
      }

      setSuccessMsg(
        "If an active account exists for that email, a password reset link has been sent. Please check your inbox."
      );
      setLoading(false);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to send password reset email.";
      setErrorMsg(msg);
      setLoading(false);
    }
  };

  const switchMode = (nextMode: "login" | "forgot") => {
    setMode(nextMode);
    setDismissQueryBanner(true);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900 font-sans">
      {/* LEFT: Enterprise Showcase */}
      <div
        className="relative hidden lg:flex lg:w-1/2 bg-[#242D53] text-white flex-col justify-between p-12 xl:p-16 overflow-hidden"
        style={{ backgroundColor: "#242D53", color: "#ffffff" }}
      >
        <div className="absolute top-0 right-0 -mr-24 -mt-24 w-96 h-96 rounded-full bg-[#D2B68D]/15 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -ml-24 -mb-24 w-96 h-96 rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />
        <div
          className="absolute inset-0 opacity-[0.03] pointer-events-none"
          style={{
            backgroundImage: `radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)`,
            backgroundSize: "24px 24px",
          }}
        />

        <div className="relative z-10">
          <TravlumeBrand variant="dark" />
        </div>

        <div className="relative z-10 my-auto max-w-lg space-y-8 py-12">
          <div
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#D2B68D]/20 text-[#D2B68D] border border-[#D2B68D]/30 backdrop-blur-sm"
            style={{
              backgroundColor: "rgba(210, 182, 141, 0.2)",
              color: "#D2B68D",
              borderColor: "rgba(210, 182, 141, 0.3)",
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Lume Connect Enterprise Platform</span>
          </div>

          <h1
            className="text-3xl xl:text-4xl font-extrabold tracking-tight text-white leading-tight"
            style={{ color: "#ffffff" }}
          >
            Role-Based Access <br />
            <span className="text-[#D2B68D]" style={{ color: "#D2B68D" }}>
              Unified Workspace Portal
            </span>
          </h1>

          <p
            className="text-sm xl:text-base text-slate-300 leading-relaxed"
            style={{ color: "#cbd5e1" }}
          >
            Single verified gateway for <strong>Super Administrators</strong>,{" "}
            <strong>Organization Admins</strong>, <strong>Managers</strong>, and{" "}
            <strong>Team Members</strong>.
          </p>

          <div className="space-y-4 pt-2">
            <div className="flex items-start gap-3.5">
              <div
                className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-[#D2B68D] flex-shrink-0 mt-0.5"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.1)",
                  color: "#D2B68D",
                }}
              >
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <h4
                  className="text-sm font-semibold text-white"
                  style={{ color: "#ffffff" }}
                >
                  Strict JWT &amp; RBAC Enforcement
                </h4>
                <p
                  className="text-xs text-slate-300"
                  style={{ color: "#cbd5e1" }}
                >
                  Every session is verified against Supabase Auth and active
                  organization membership records.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div
                className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-[#D2B68D] flex-shrink-0 mt-0.5"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.1)",
                  color: "#D2B68D",
                }}
              >
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h4
                  className="text-sm font-semibold text-white"
                  style={{ color: "#ffffff" }}
                >
                  Tenant &amp; Member Isolation
                </h4>
                <p
                  className="text-xs text-slate-300"
                  style={{ color: "#cbd5e1" }}
                >
                  Deactivated employees and suspended organizations are blocked
                  immediately across all endpoints.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div
                className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-[#D2B68D] flex-shrink-0 mt-0.5"
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.1)",
                  color: "#D2B68D",
                }}
              >
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <h4
                  className="text-sm font-semibold text-white"
                  style={{ color: "#ffffff" }}
                >
                  Invite-Only Access
                </h4>
                <p
                  className="text-xs text-slate-300"
                  style={{ color: "#cbd5e1" }}
                >
                  Access is provisioned exclusively by your Super Admin or
                  Organization Admin.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div
          className="relative z-10 pt-6 border-t border-white/10 flex items-center justify-between text-xs text-slate-400"
          style={{
            borderColor: "rgba(255, 255, 255, 0.1)",
            color: "#94a3b8",
          }}
        >
          <span>&copy; {new Date().getFullYear()} Lume Connect</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            RBAC Verified
          </span>
        </div>
      </div>

      {/* RIGHT: Sign-In & Forgot Password Panel */}
      <div className="flex-1 flex flex-col justify-center px-6 sm:px-12 lg:px-16 xl:px-24 py-12 bg-white">
        <div className="w-full max-w-md mx-auto space-y-8">
          <div className="lg:hidden">
            <TravlumeBrand />
          </div>

          <div className="space-y-2">
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold tracking-wider uppercase bg-[#242D53]/10 text-[#242D53] border border-[#242D53]/20"
              style={{
                backgroundColor: "rgba(36, 45, 83, 0.08)",
                color: "#242D53",
                borderColor: "rgba(36, 45, 83, 0.15)",
              }}
            >
              {mode === "login" ? (
                <>
                  <ShieldCheck
                    className="w-3.5 h-3.5 text-[#242D53]"
                    style={{ color: "#242D53" }}
                  />
                  <span>Identity &amp; Access Gateway</span>
                </>
              ) : (
                <>
                  <KeyRound
                    className="w-3.5 h-3.5 text-[#242D53]"
                    style={{ color: "#242D53" }}
                  />
                  <span>Account Recovery</span>
                </>
              )}
            </div>

            <h2
              className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#242D53]"
              style={{ color: "#242D53" }}
            >
              {mode === "login" ? "Sign in to Lume Connect" : "Reset your password"}
            </h2>
            <p className="text-sm text-slate-500">
              {mode === "login"
                ? "Enter your provisioned email and password to access your workspace."
                : "Enter your work email address and we will send you a secure reset link."}
            </p>
          </div>

          {activeErrorMsg && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-800 text-sm"
            >
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 text-xs sm:text-sm font-medium">
                {activeErrorMsg}
              </div>
            </div>
          )}

          {activeSuccessMsg && (
            <div
              role="status"
              className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3 text-emerald-900 text-sm"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 text-xs sm:text-sm font-medium">
                {activeSuccessMsg}
              </div>
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="email"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Email ID <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50/70 hover:bg-slate-50 focus:bg-white text-slate-900 placeholder:text-slate-400 text-sm rounded-xl border border-slate-200 focus:border-[#242D53] focus:outline-none focus:ring-4 focus:ring-[#242D53]/10 transition-all font-medium"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    htmlFor="password"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                  >
                    Password <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-xs font-semibold text-[#242D53] hover:text-[#1B2240] hover:underline cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-50/70 hover:bg-slate-50 focus:bg-white text-slate-900 placeholder:text-slate-400 text-sm rounded-xl border border-slate-200 focus:border-[#242D53] focus:outline-none focus:ring-4 focus:ring-[#242D53]/10 transition-all font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm text-white bg-[#242D53] hover:bg-[#1B2240] active:bg-[#161C36] disabled:opacity-60 disabled:cursor-not-allowed shadow-md shadow-[#242D53]/20 hover:shadow-lg hover:shadow-[#242D53]/25 transition-all cursor-pointer group"
                  style={{ backgroundColor: "#242D53", color: "#ffffff" }}
                >
                  {loading ? (
                    <>
                      <Loader2
                        className="w-4 h-4 animate-spin text-[#D2B68D]"
                        style={{ color: "#D2B68D" }}
                      />
                      <span>Signing in...</span>
                    </>
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight
                        className="w-4 h-4 text-[#D2B68D] group-hover:translate-x-0.5 transition-transform"
                        style={{ color: "#D2B68D" }}
                      />
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleForgotSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="reset-email"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Email ID <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50/70 hover:bg-slate-50 focus:bg-white text-slate-900 placeholder:text-slate-400 text-sm rounded-xl border border-slate-200 focus:border-[#242D53] focus:outline-none focus:ring-4 focus:ring-[#242D53]/10 transition-all font-medium"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm text-white bg-[#242D53] hover:bg-[#1B2240] active:bg-[#161C36] disabled:opacity-60 disabled:cursor-not-allowed shadow-md shadow-[#242D53]/20 transition-all cursor-pointer"
                  style={{ backgroundColor: "#242D53", color: "#ffffff" }}
                >
                  {loading ? (
                    <>
                      <Loader2
                        className="w-4 h-4 animate-spin text-[#D2B68D]"
                        style={{ color: "#D2B68D" }}
                      />
                      <span>Sending reset link...</span>
                    </>
                  ) : (
                    <>
                      <span>Send Reset Link</span>
                      <ArrowRight
                        className="w-4 h-4 text-[#D2B68D]"
                        style={{ color: "#D2B68D" }}
                      />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-xs text-slate-600 hover:text-[#242D53] hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            </form>
          )}

          <div className="pt-6 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Lock className="w-3.5 h-3.5 text-slate-400" />
            <span>
              Invite-only workspace &bull; Role-Based Access via Supabase Auth
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function UnifiedLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <Loader2 className="w-6 h-6 animate-spin text-[#242D53]" />
        </div>
      }
    >
      <UnifiedLoginContent />
    </Suspense>
  );
}
