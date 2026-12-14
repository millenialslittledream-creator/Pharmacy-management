import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Where a removed team member lands: clear their session, then show why.
export async function GET(request: Request) {
  const supabase = await createClient();
  // Only removed members are signed out, so a stray link can't log anyone out.
  const { data: removed } = await supabase.rpc("my_access_removed");
  if (!removed) return NextResponse.redirect(new URL("/", request.url));
  await supabase.auth.signOut();
  const url = new URL("/login", request.url);
  url.searchParams.set("error", "Your access to this pharmacy has been removed. Please contact your CEO.");
  return NextResponse.redirect(url);
}
