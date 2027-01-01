/** Only allow the internal destination needed by the invitation flow. */
export function safeAuthDestination(value: string | null): string {
  if (value && /^\/invite\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return value;
  }
  return '/dashboard';
}
