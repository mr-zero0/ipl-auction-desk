/**
 * The address as a normalised http(s) URL, or null for anything else (javascript:,
 * data:, relative paths, junk). Credits and attributions come from the asset
 * manifest, which is built from downloaded data, so nothing in it is trusted as a link.
 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
