/* ============================================================================
 * WHAT THIS FILE DOES:
 * This file acts as the bridge between our Node.js server and your Supabase
 * database. It reads your secret credentials and opens a secure connection so
 * the server can read and save chat rooms, messages, and phone alert tokens.
 * ============================================================================ */

require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error(
    "CRITICAL ERROR: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env file.",
  );
  process.exit(1);
}

// Initialize Supabase with the service_role key (full backend access, bypasses RLS)
const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

module.exports = supabase;
