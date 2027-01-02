import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { canonicalTripcomUrl, importTripcomActivity } from '@/lib/tripcom-import';

export const runtime = 'nodejs';
export const maxDuration = 15;
const MAX_BODY_BYTES = 1024;
const RESPONSE_HEADERS = { 'Cache-Control': 'no-store' };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: RESPONSE_HEADERS });
}

async function smallBody(request: NextRequest): Promise<unknown> {
  if (!request.body || Number(request.headers.get('content-length') || 0) > MAX_BODY_BYTES) return null;
  const reader = request.body.getReader();
  const stream = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      text += stream.decode(value, { stream: true });
    }
    return JSON.parse(text + stream.decode());
  } catch { return null; }
}

export async function POST(request: NextRequest) {
  // Only signed-in, same-origin browser actions. No unauthenticated proxy.
  const origin = request.headers.get('origin');
  if ((origin && origin !== request.nextUrl.origin) ||
      !/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return error('Send a supported public Trip.com activity link.', 400);
  }
  const body = await smallBody(request);
  const raw = body && typeof body === 'object' && 'url' in body ? body.url : undefined;
  const source = canonicalTripcomUrl(raw);
  if (!source) return error('Use the plain public Trip.com activity URL (without query parameters or login information).', 400);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) return error('Sign in to Roam before importing a link.', 401);
  try {
    const cookieStore = await cookies();
    const client = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (values: { name: string; value: string; options: CookieOptions }[]) => values.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
      },
    });
    const { data, error: authError } = await client.auth.getUser();
    if (authError || !data.user) return error('Sign in to Roam before importing a link.', 401);
  } catch {
    return error('Could not verify your Roam sign-in.', 401);
  }

  const imported = await importTripcomActivity(source);
  if (!imported) return error('Trip.com did not provide supported public details. Paste the visible activity details or enter them manually.', 422);
  return NextResponse.json(imported, { headers: RESPONSE_HEADERS });
}
