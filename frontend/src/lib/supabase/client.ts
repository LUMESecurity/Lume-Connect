import { createBrowserClient } from "@supabase/ssr";

// TODO(prod): Remove dev defaults before production and rely solely on NEXT_PUBLIC_SUPABASE_* env vars
const DEFAULT_SUPABASE_URL = "https://ujhuxmfsvfnnmrspgkqc.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_s1_F6J0hTD6ciaDvHEYipA_SvdKhmxq";

function sanitizeEnvValue(value?: string): string {
  if (!value) return "";
  return value.replace(/\r/g, "").trim().replace(/^["']|["']$/g, "").trim();
}

function normalizeSupabaseUrl(url?: string): string {
  const trimmed = sanitizeEnvValue(url);
  if (
    !trimmed ||
    trimmed.includes("your-project.supabase.co") ||
    trimmed.includes("placeholder.supabase.co")
  ) {
    return DEFAULT_SUPABASE_URL;
  }
  // Extract project ref if a dashboard URL was pasted
  const match = trimmed.match(/project\/([a-z0-9_-]+)/i);
  if (match && match[1]) {
    return `https://${match[1]}.supabase.co`;
  }
  return trimmed;
}

function resolveSupabaseAnonKey(): string {
  const configured =
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY) ||
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  if (
    !configured ||
    configured === "your-anon-key-here" ||
    configured === "placeholder-key" ||
    configured.includes("<")
  ) {
    return DEFAULT_SUPABASE_ANON_KEY;
  }
  return configured;
}

const supabaseUrl = normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
const supabaseAnonKey = resolveSupabaseAnonKey();

export const isSupabaseConfigured = (): boolean => {
  return Boolean(
    supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith("https://") &&
    !supabaseUrl.includes("your-project.supabase.co") &&
    !supabaseUrl.includes("placeholder.supabase.co") &&
    supabaseAnonKey !== "your-anon-key-here" &&
    !supabaseAnonKey.includes("<")
  );
};

export const createClient = () => {
  const url = isSupabaseConfigured() ? supabaseUrl : DEFAULT_SUPABASE_URL;
  const key = supabaseAnonKey || DEFAULT_SUPABASE_ANON_KEY;

  return createBrowserClient(url, key);
};
