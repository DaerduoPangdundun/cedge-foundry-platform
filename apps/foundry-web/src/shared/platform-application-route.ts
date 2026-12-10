const APPLICATION_SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

export function platformApplicationPath(slug: string): string {
  if (!APPLICATION_SLUG.test(slug) || slug.length > 80) throw new Error("Invalid application slug");
  return `/apps/${slug}`;
}

export function platformApplicationRoute(href: string): { slug: string | null } | null {
  const path = new URL(href, "http://localhost").pathname.replace(/\/+$/u, "");
  if (path === "/apps") return { slug: null };
  const match = /^\/apps\/([^/]+)$/u.exec(path);
  return match && APPLICATION_SLUG.test(match[1]) && match[1].length <= 80 ? { slug: match[1] } : null;
}
