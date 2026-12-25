/**
 * Stable key for a player or venue name. Must stay identical to `slug` in
 * scripts/assets/lib.mjs: photographs and profiles are stored under this key.
 */
export function slug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Join key of a player for photographs and profiles: the stored key when present, else the slug of the name. */
export function playerKey(player: { name: string; key?: string }): string {
  return player.key ?? slug(player.name);
}
