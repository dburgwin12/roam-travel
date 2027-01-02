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
