// Supabase backend config — ONE shared project for ALL visitors.
// The generator code is public, so this file will be visible to anyone who
// downloads the generator source. That is fine and expected:
//
//   - Paste the Project URL + ANON (publishable) key here.
//     Dashboard → Project Settings → API. The anon key is DESIGNED to be
//     public — it only works within the Row-Level Security rules in
//     src/supabase-schema.sql (users can only touch their own rows).
//   - NEVER put the service_role key here (or anywhere in the app).
//     It bypasses every security rule.
//
// Until these placeholders are replaced, the app runs local-only and the
// sign-in gate offers "Continue offline".
export const SUPABASE_URL = "https://YOUR-PROJECT-REF.supabase.co";
export const SUPABASE_ANON_KEY = "YOUR-ANON-PUBLIC-KEY";
