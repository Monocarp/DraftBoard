import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAdminUser } from "@/lib/supabase-server";

// Next.js only runs this file from src/ (the app lives in src/app). It used to sit
// at the repo root as middleware.ts, where it never ran and /admin was open.
export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh the session (important for token refresh)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  // Protect /admin routes (except /admin/login)
  const isAdminRoute = (pathname === "/admin" || pathname.startsWith("/admin/")) &&
    !pathname.startsWith("/admin/login");
  const isAdmin = isAdminUser(user);

  if (isAdminRoute && !isAdmin) {
    const url = request.nextUrl.clone();
    url.pathname = user ? "/" : "/admin/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // If admin and hitting /admin/login, redirect to /admin
  if (isAdmin && pathname === "/admin/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    return NextResponse.redirect(url);
  }

  // If logged in and hitting /login or /register, redirect to home
  if (user && (pathname === "/login" || pathname === "/register")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  // Only the routes this file guards or redirects. Public pages and API routes
  // skip it, so they don't pay for an extra Supabase auth call on every request.
  matcher: ["/admin", "/admin/:path*", "/login", "/register"],
};
