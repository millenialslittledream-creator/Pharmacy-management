import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/supabase/types";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/")) {
    return supabaseResponse;
  }

  const { data: { user } } = await supabase.auth.getUser();

  const isAuthRoute =
    path.startsWith("/login") ||
    path.startsWith("/signup") ||
    path.startsWith("/invite") ||
    path.startsWith("/forgot-password");

  if (!user && !isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  if (user && !isAuthRoute) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    // No readable profile means either signup didn't finish bootstrapping an
    // org, or the CEO removed this person (removed users can't read theirs).
    if (!profile) {
      const { data: removed } = await supabase.rpc("my_access_removed");
      if (removed || path !== "/onboarding") {
        const url = request.nextUrl.clone();
        url.pathname = removed ? "/api/auth/removed" : "/onboarding";
        url.search = "";
        return NextResponse.redirect(url);
      }
    }

    const blockedPrefixes: Record<string, string[]> = {
      staff: ["/ceo", "/inventory", "/team", "/settings", "/compliance"],
      pharmacist: ["/ceo", "/team", "/settings"],
      ceo: [],
    };
    if (profile && blockedPrefixes[profile.role].some((p) => path.startsWith(p))) {
      const url = request.nextUrl.clone();
      url.pathname = "/billing";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
