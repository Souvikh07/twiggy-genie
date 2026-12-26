export function verifyMutationOrigin(req: Request): {
  ok: boolean;
  reason?: string;
} {
  // Bearer-authenticated API requests are immune to browser cookie CSRF
  const auth = req.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return { ok: true };
  }

  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return { ok: false, reason: "Cross-site mutation rejected" };
  }

  const origin = req.headers.get("origin");
  if (!origin) {
    // Allow non-browser clients (e.g. curl/tests) when no Origin header is sent
    return { ok: true };
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return { ok: false, reason: "Malformed Origin header" };
  }

  const hostHeader = (
    req.headers.get("x-forwarded-host") ??
    req.headers.get("host") ??
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  const allowedHosts = new Set<string>();
  if (hostHeader) allowedHosts.add(hostHeader);
  if (process.env.APP_BASE_URL) {
    try {
      allowedHosts.add(new URL(process.env.APP_BASE_URL).host.toLowerCase());
    } catch {
      // Ignore malformed APP_BASE_URL
    }
  }
  if (process.env.VERCEL_URL) {
    allowedHosts.add(process.env.VERCEL_URL.toLowerCase());
  }

  if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
    return {
      ok: false,
      reason: `Origin '${originHost}' does not match host`,
    };
  }

  return { ok: true };
}
