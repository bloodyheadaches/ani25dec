/**
 * Builds a safe URL for a media asset under /photos/..., given the base
 * path Vite was built with (e.g. '/' locally, '/my-repo/' on GitHub Pages).
 *
 * Filenames coming straight from a phone or camera often contain spaces,
 * parentheses, '+' signs, accents, etc. ("image (2).png"). Those are valid
 * on disk but break an <img>/<video> src if inlined as-is, since the
 * browser silently fails to load anything past the first unsafe character
 * — which looked like "the photo never loads" even though the file and the
 * manifest entry were both correct. Encoding each path segment fixes it
 * regardless of what characters show up in real-world filenames.
 */
export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL;
  const encoded = relativePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${base}${encoded}`;
}
