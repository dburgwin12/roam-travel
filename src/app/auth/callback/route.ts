import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { safeAuthCallbackDestination, safeAuthDestination } from '@/lib/auth-destination';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const next = safeAuthCallbackDestination(request.nextUrl.searchParams.get('next'));
  const recoveringPassword = next === '/reset-password';
  const returnTo = safeAuthDestination(request.nextUrl.searchParams.get('returnTo'));

  const destination = new URL(next, request.url);
  if (recoveringPassword) destination.searchParams.set('next', returnTo);

  const failureUrl = new URL(recoveringPassword ? '/forgot-password' : '/login', request.url);
  failureUrl.searchParams.set('next', recoveringPassword ? returnTo : next);
  failureUrl.searchParams.set('authError', 'link');
  const response = NextResponse.redirect(destination);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!code || !url || !key) return NextResponse.redirect(failureUrl);

  const client = createServerClient(url, key, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookies: { name: string; value: string; options?: { path?: string; maxAge?: number; domain?: string; sameSite?: boolean | 'lax' | 'strict' | 'none'; secure?: boolean; httpOnly?: boolean } }[]) {
        for (const cookie of cookies) {
          request.cookies.set(cookie.name, cookie.value);
          response.cookies.set(cookie.name, cookie.value, cookie.options);
        }
      }
    }
  });
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data.session) return NextResponse.redirect(failureUrl);
  return response;
}
