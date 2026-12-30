"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { logoutUser, updateUserPassword } from "@/lib/supabase/service";
import { TravlumeBrand } from "@/components/TravlumeBrand";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
} from "lucide-react";

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function initRecoverySession() {
      if (!isSupabaseConfigured()) {
        if (active) {
          setErrorMsg("Authentication service is not configured.");
          setCheckingSession(false);
        }
        return;
      }

      const supabase = createClient();

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (
          (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") &&
          session
        ) {
          setSessionReady(true);
          setCheckingSession(false);
          setErrorMsg(null);
        }
      });

      try {
        const code = searchParams.get("code");
        const tokenHash = searchParams.get("token_hash");
        const type = searchParams.get("type");

        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (!active) return;
          if (!error && data.session) {
            setSessionReady(true);
            setCheckingSession(false);
            return;
          }
        }

        if (tokenHash && type === "recovery") {
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });
          if (!active) return;
          if (!error && data.session) {
            setSessionReady(true);
            setCheckingSession(false);
            return;
          }
        }

        if (typeof window !== "undefined" && window.location.hash) {
          const hashParams = new URLSearchParams(
            window.location.hash.replace(/^#/, "")
          );
          const accessToken = hashParams.get("access_token");
          const refreshToken = hashParams.get("refresh_token");
          if (accessToken && refreshToken) {
            const { data, error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (!active) return;
            if (!error && data.session) {
              setSessionReady(true);
              setCheckingSession(false);
              return;
            }
          }
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!active) return;
        if (session) {
          setSessionReady(true);
        } else {
          setErrorMsg(
            "This password reset link is invalid or has expired. Please request a new link from the login page."
          );
        }
      } catch {
        if (active) {
          setErrorMsg(
            "Unable to verify your password reset link. Please request a new one."
          );
        }
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }

      return () => {
        subscription.unsubscribe();
      };
    }

    const cleanupPromise = initRecoverySession();
    return () => {
      active = false;
      void cleanupPromise.then((cleanup) => {
        if (typeof cleanup === "function") cleanup();
      });
    };
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg("New password must be at least 6 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg("Passwords do not match. Please re-enter carefully.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await updateUserPassword(newPassword);
      if (error) {
        setErrorMsg(error);
        setSubmitting(false);
        return;
      }

      await logoutUser();
      setSuccessMsg(
        "Your password has been reset successfully. Redirecting to sign in..."
      );
      setSubmitting(false);
      setTimeout(() => {
        router.replace("/login?reset=success");
      }, 1200);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to reset password.";
      setErrorMsg(msg);
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center px-6 py-12 bg-slate-50 text-slate-900 font-sans">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8 space-y-6">
        <div className="flex items-center justify-between">
          <TravlumeBrand showSubtitle={false} />
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase tracking-wider bg-[#242D53]/10 text-[#242D53]">
            <KeyRound className="w-3.5 h-3.5" />
            Password Reset
          </span>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#242D53]">
            Set a new password
          </h1>
          <p className="text-sm text-slate-500">
            Choose a strong password (minimum 6 characters) for your Lume Connect
            account.
          </p>
        </div>

        {checkingSession && (
          <div className="py-8 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-[#242D53]" />
            <span className="text-xs font-medium">
              Verifying password recovery session...
            </span>
          </div>
        )}

        {!checkingSession && errorMsg && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-800 text-sm"
          >
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1 text-xs sm:text-sm font-medium">
              {errorMsg}
            </div>
          </div>
        )}

        {!checkingSession && successMsg && (
          <div
            role="status"
            className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3 text-emerald-900 text-sm"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1 text-xs sm:text-sm font-medium">
              {successMsg}
            </div>
          </div>
        )}

        {!checkingSession && sessionReady && !successMsg && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2"
              >
                New Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="new-password"
                  type={showNewPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50/70 hover:bg-slate-50 focus:bg-white text-slate-900 placeholder:text-slate-400 text-sm rounded-xl border border-slate-200 focus:border-[#242D53] focus:outline-none focus:ring-4 focus:ring-[#242D53]/10 transition-all font-medium"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={
                    showNewPassword ? "Hide new password" : "Show new password"
                  }
                >
                  {showNewPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2"
              >
                Confirm Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50/70 hover:bg-slate-50 focus:bg-white text-slate-900 placeholder:text-slate-400 text-sm rounded-xl border border-slate-200 focus:border-[#242D53] focus:outline-none focus:ring-4 focus:ring-[#242D53]/10 transition-all font-medium"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={
                    showConfirmPassword
                      ? "Hide confirm password"
                      : "Show confirm password"
                  }
                >
                  {showConfirmPassword ? (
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
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm text-white bg-[#242D53] hover:bg-[#1B2240] disabled:opacity-60 disabled:cursor-not-allowed shadow-md shadow-[#242D53]/20 transition-all cursor-pointer"
                style={{ backgroundColor: "#242D53", color: "#ffffff" }}
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="w-4 h-4 animate-spin text-[#D2B68D]"
                      style={{ color: "#D2B68D" }}
                    />
                    <span>Updating password...</span>
                  </>
                ) : (
                  <>
                    <span>Update Password</span>
                    <ArrowRight
                      className="w-4 h-4 text-[#D2B68D]"
                      style={{ color: "#D2B68D" }}
                    />
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        <div className="pt-4 border-t border-slate-100 flex justify-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#242D53] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Sign In</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <Loader2 className="w-6 h-6 animate-spin text-[#242D53]" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
