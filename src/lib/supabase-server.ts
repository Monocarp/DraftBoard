import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

export async function createSupabaseServer() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have middleware refreshing sessions.
          }
        },
      },
    }
  );
}

/**
 * True only for the site admin (the ADMIN_EMAIL account). Anyone can register,
 * so admin server actions must check this, not just that someone is signed in.
 */
export function isAdminUser<T extends { email?: string | null }>(user: T | null | undefined): user is T {
  const adminEmail = process.env.ADMIN_EMAIL;
  return !!user && !!adminEmail && user.email === adminEmail;
}

/**
 * Call first in every admin page. Sends anyone who isn't the admin away:
 * signed out to /admin/login, signed in to the home page. The proxy does the
 * same for /admin routes; this keeps the pages closed if the proxy is ever
 * skipped. Cached so the layout and page share one auth call per request.
 */
export const requireAdmin = cache(async () => {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) redirect(user ? "/" : "/admin/login");
  return user;
});
