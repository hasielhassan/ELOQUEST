/**
 * Resolves static asset URLs safely across root domains (eloquest.hasielhassan.com)
 * and subpaths (hasielhassan.com/ELOQUEST/).
 */
export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
  return `${cleanBase}${cleanPath}`;
}
