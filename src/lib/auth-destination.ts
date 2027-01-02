/** Only allow trusted internal post-login destinations. */
export function safeAuthDestination(value: string | null): string {
  if (value && /^\/invite\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return value;
  }
  // The opaque one-time share capability is the only other allowed destination.
  if(value && /^\/join\/[0-9a-f]{64}$/.test(value)) return value;
  return '/dashboard';
}

/** Recovery is a fixed route, never an arbitrary URL supplied by an email link. */
export function safeAuthCallbackDestination(value: string | null): string {
  return value === '/reset-password' ? value : safeAuthDestination(value);
}

/** Preserve a legitimate trip invitation through a password reset. */
export function pathWithAuthDestination(path: string, next: string | null): string {
  const params = new URLSearchParams({ next: safeAuthDestination(next) });
  return `${path}?${params.toString()}`;
}

/** Only the production Roam domain or its own controlled preview origins can
 * receive account links. Production builds always use the canonical domain. */
export const ROAM_PRODUCTION_ORIGIN='https://roam-travel-eight.vercel.app';
export const CONFIRMATION_COOLDOWN_MS=60_000;
export const CONFIRMATION_COOLDOWN_KEY='roam-confirmation-request-until';
export function authCallbackOrigin(origin:string,environment?:string):string {
  if(environment==='production')return ROAM_PRODUCTION_ORIGIN;
  try{
    const url=new URL(origin);
    if(url.origin!==origin||url.username||url.password)return ROAM_PRODUCTION_ORIGIN;
    if(url.origin===ROAM_PRODUCTION_ORIGIN)return url.origin;
    if(url.protocol==='https:'&&!url.port&&/^roam-travel-[a-z0-9-]+-david-personal5\.vercel\.app$/.test(url.hostname))return url.origin;
    if(url.protocol==='http:'&&(url.hostname==='localhost'||url.hostname==='127.0.0.1'))return url.origin;
  }catch{/* untrusted origin cannot be used */}
  return ROAM_PRODUCTION_ORIGIN;
}
export function signupCallbackUrl(origin:string,next:string|null,environment?:string):string{
  const callback=new URL('/auth/callback',authCallbackOrigin(origin,environment));
  callback.searchParams.set('next',safeAuthDestination(next));
  return callback.toString();
}
export function recoveryCallbackUrl(origin:string,next:string|null,environment?:string):string{
  const callback=new URL('/auth/callback',authCallbackOrigin(origin,environment));
  callback.searchParams.set('next','/reset-password');
  callback.searchParams.set('returnTo',safeAuthDestination(next));
  return callback.toString();
}
export function passwordConfirmationError(password:string,confirmation:string,minimum=6):string|null{
  if(password.length<minimum)return 'Choose a password with at least '+minimum+' characters.';
  if(password!==confirmation)return 'Your passwords do not match.';
  return null;
}
export function remainingConfirmationSeconds(until:number,now=Date.now()):number{
  return Number.isFinite(until)?Math.max(0,Math.min(60,Math.ceil((until-now)/1000))):0;
}
export function validResendEmail(email:string):boolean{
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())&&email.trim().length<=254;
}
