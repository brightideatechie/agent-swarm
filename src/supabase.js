// Agent Swarm — Supabase backend (shared project, account required).
// The CDN client loads lazily, only when the backend is actually used, so a
// misconfigured/offline backend can never break the local-only app.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

const CDN = "https://esm.sh/@supabase/supabase-js@2";
let _client = null;
let _ready = null;

export function isConfigured() {
  return (
    typeof SUPABASE_URL === "string" &&
    /^https:\/\/.+\.supabase\.co\/?$/.test(SUPABASE_URL.trim()) &&
    !SUPABASE_URL.includes("YOUR-") &&
    typeof SUPABASE_ANON_KEY === "string" &&
    SUPABASE_ANON_KEY.startsWith("eyJ") &&
    !SUPABASE_ANON_KEY.includes("YOUR-")
  );
}

async function client() {
  if (_client) return _client;
  if (!_ready) {
    _ready = (async () => {
      if (!isConfigured()) throw new Error("Supabase backend is not configured yet (see src/supabase-config.js).");
      const { createClient } = await import(CDN);
      _client = createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim(), {
        auth: { persistSession: true, autoRefreshToken: true },
      });
      return _client;
    })().catch((e) => { _ready = null; throw e; });
  }
  return _ready;
}

export async function getSession() {
  const sb = await client();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session || null;
}

export function onAuthChange(cb) {
  client()
    .then((sb) => sb.auth.onAuthStateChange((_ev, session) => { try { cb(session); } catch {} }))
    .catch(() => {});
}

export async function signUp(email, password, displayName) {
  const sb = await client();
  const { data, error } = await sb.auth.signUp({
    email: String(email).trim(),
    password,
    options: { data: { display_name: String(displayName || "").slice(0, 40) } },
  });
  if (error) throw error;
  // If email confirmation is OFF, we already have a session — create the row.
  try { if (data.session) await ensureProfile(displayName); } catch {}
  return data; // data.session === null means "check your email" (confirmation ON)
}

export async function signIn(email, password) {
  const sb = await client();
  const { data, error } = await sb.auth.signInWithPassword({
    email: String(email).trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const sb = await client();
  const { error } = await sb.auth.signOut();
  if (error) throw error;
}

export async function ensureProfile(displayName) {
  const sb = await client();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const name = String(
    displayName || user.user_metadata?.display_name || (user.email || "").split("@")[0] || "swarmling"
  ).slice(0, 40);
  const { error } = await sb.from("profiles").upsert({ id: user.id, display_name: name }, { onConflict: "id" });
  if (error) throw error;
  return { id: user.id, display_name: name, email: user.email };
}

export async function currentAccount() {
  try {
    const sb = await client();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    let display = user.user_metadata?.display_name || (user.email || "").split("@")[0] || "swarmling";
    try {
      const { data } = await sb.from("profiles").select("display_name").eq("id", user.id).single();
      if (data?.display_name) display = data.display_name;
    } catch {}
    return { id: user.id, email: user.email, display };
  } catch {
    return null;
  }
}

// Whole-swarm cloud snapshots (same shape as local 💾 saves).
export async function cloudSave(name, snapshot) {
  const sb = await client();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error("Sign in first.");
  const { data, error } = await sb
    .from("swarms")
    .insert({ owner: user.id, name: String(name).slice(0, 60), snapshot })
    .select("id, name, created_at")
    .single();
  if (error) throw error;
  return data;
}

export async function cloudList() {
  const sb = await client();
  const { data, error } = await sb
    .from("swarms")
    .select("id, name, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data || [];
}

export async function cloudLoad(id) {
  const sb = await client();
  const { data, error } = await sb
    .from("swarms")
    .select("id, name, snapshot, updated_at")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

export async function cloudDelete(id) {
  const sb = await client();
  const { error } = await sb.from("swarms").delete().eq("id", id);
  if (error) throw error;
}
