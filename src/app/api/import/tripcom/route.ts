import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { canonicalTripcomUrl, importTripcomActivityDetailed, type TripcomFailure } from '@/lib/tripcom-import';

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

  const outcome = await importTripcomActivityDetailed(source);
  if (!outcome.ok) return providerFallback(outcome);
  return NextResponse.json(outcome.imported, { headers: RESPONSE_HEADERS });
}

function providerFallback(outcome: TripcomFailure) {
  const reasons: Record<TripcomFailure['code'], string> = {
    invalid_url: 'This Trip.com link is not a supported public activity page.',
    dns_failed: 'Roam could not resolve the Trip.com service.',
    dns_rejected: 'Roam could not establish a safe connection to Trip.com.',
    timeout: 'Trip.com did not respond within the import timeout.',
    network_failed: 'Roam could not connect to Trip.com.',
    provider_denied: 'Trip.com refused the public details request.',
    provider_rate_limited: 'Trip.com temporarily limited requests.',
    provider_redirect: 'Trip.com redirected this link instead of returning activity details.',
    provider_http_error: 'Trip.com returned an unsuccessful response.',
    unsupported_content: 'Trip.com returned an unsupported response format.',
    response_too_large: 'The Trip.com page exceeded the import size limit.',
    metadata_missing: 'Trip.com did not provide supported structured product details.',
  };
  const statusText = outcome.upstreamStatus ? ` (HTTP ${outcome.upstreamStatus})` : '';
  const redirectExplanation=outcome.redirectKind==='provider_access_page'?' The provider directed the request to an access or verification page.':outcome.redirectKind==='external_destination'?' The provider redirected outside the supported activity hosts.':outcome.redirectKind==='official_host_unverified'?' The provider redirected to an official host whose exact-product URL has not been verified.':outcome.redirectKind==='official_alternate_product'?' The provider requested another locale redirect after the permitted normalization.':outcome.redirectKind==='same_product_parameters'?' The provider redirected to a URL with additional parameters that Roam cannot safely import.':outcome.redirectKind==='other_provider_page'?' The provider redirected to a different page, not this activity.':outcome.code==='provider_redirect'?' The redirect was not a supported canonical product URL.':'';
  return NextResponse.json({
    error: `${reasons[outcome.code]}${statusText}${redirectExplanation} Print the original activity page to PDF and import it, paste its visible details, or enter them manually.`,
    code: outcome.code,
    ...(outcome.upstreamStatus !== undefined ? { upstreamStatus: outcome.upstreamStatus } : {}),
    ...(outcome.networkCode ? { networkCode: outcome.networkCode } : {}),
    ...(outcome.redirectKind ? { redirectKind: outcome.redirectKind } : {}),
  }, { status: 422, headers: RESPONSE_HEADERS });
}
