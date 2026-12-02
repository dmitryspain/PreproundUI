/**
 * The address of a Google profile photo, or `undefined` for anything else. The only host the CSP lets images
 * come from (`public/_headers`), checked here too because the value also comes back from storage.
 */
export function googlePicture(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  try {
    const url = new URL(value);
    return url.origin === 'https://lh3.googleusercontent.com' ? url.href : undefined;
  } catch {
    return undefined;
  }
}
