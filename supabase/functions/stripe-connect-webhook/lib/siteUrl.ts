export function normalizeSiteOrigin(raw: string): string {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "https://rcraceday.com";

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).origin;
    } catch {
      return "https://rcraceday.com";
    }
  }

  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }

  try {
    return new URL(`https://${trimmed}`).origin;
  } catch {
    return "https://rcraceday.com";
  }
}

/**
 * Origin for Stripe return / refresh URLs.
 * Test keys: allow localhost from the browser for local dev.
 * Live keys: always SITE_URL (HTTPS) — Stripe rejects http:// in livemode.
 */
export function resolveSiteOriginForConnect(
  envSiteUrl: string | undefined,
  clientOrigin: string | undefined,
  opts?: { stripeLiveMode?: boolean }
): string {
  const fromEnv = normalizeSiteOrigin(envSiteUrl || "https://rcraceday.com");
  if (opts?.stripeLiveMode) return fromEnv;

  const client = String(clientOrigin || "").trim();
  if (!client) return fromEnv;

  try {
    const origin = normalizeSiteOrigin(client);
    const host = new URL(origin).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1") return origin;
    const envHost = new URL(fromEnv).hostname.toLowerCase();
    if (host === envHost) return origin;
  } catch {
    /* use env */
  }
  return fromEnv;
}

export function assertHttpsUrlsForLiveStripe(urls: string[], livemode: boolean) {
  if (!livemode) return;
  for (const raw of urls) {
    const url = String(raw || "").trim();
    if (!url.startsWith("https://")) {
      throw new Error(
        "Stripe live mode requires HTTPS return URLs. Use https://rcraceday.com in Admin (not localhost), and set Supabase SITE_URL to https://rcraceday.com."
      );
    }
  }
}

/** Stripe onboarding requires a business URL — use club site or this club’s public RCRaceDay page. */
export function clubBusinessUrlForStripe(
  origin: string,
  clubSlug: string,
  clubWebsite?: string | null
): string {
  const website = String(clubWebsite || "").trim();
  if (website) {
    if (/^https?:\/\//i.test(website)) return website.replace(/\/+$/, "");
    return `https://${website.replace(/^\/+/, "").replace(/\/+$/, "")}`;
  }
  const slug = String(clubSlug || "").replace(/^\/+|\/+$/g, "");
  let base = normalizeSiteOrigin(origin);
  if (base.includes("localhost") || base.includes("127.0.0.1")) {
    base = normalizeSiteOrigin(Deno.env.get("SITE_URL") || "https://rcraceday.com");
  }
  return slug ? `${base}/${slug}/public` : base;
}

export function clubAdminPaymentsUrl(origin: string, clubSlug: string): string {
  const slug = String(clubSlug || "").replace(/^\/+|\/+$/g, "");
  const base = normalizeSiteOrigin(origin);
  const path = slug
    ? `/${slug}/app/admin/settings/payments`
    : "/app/admin/settings/payments";
  return `${base}${path}`;
}

export function clubEventNominateUrl(
  origin: string,
  clubSlug: string,
  eventId: string
): string {
  const slug = String(clubSlug || "").replace(/^\/+|\/+$/g, "");
  const eid = String(eventId || "").trim();
  const base = normalizeSiteOrigin(origin);
  if (slug && eid) return `${base}/${slug}/app/events/${eid}/nominate`;
  if (eid) return `${base}/app/events/${eid}/nominate`;
  return slug ? `${base}/${slug}/app/events` : `${base}/app/events`;
}

export function clubMembershipAppUrl(origin: string, clubSlug: string): string {
  const slug = String(clubSlug || "").replace(/^\/+|\/+$/g, "");
  const base = normalizeSiteOrigin(origin);
  return slug ? `${base}/${slug}/app/membership` : `${base}/app/membership`;
}

export function clubMembershipReturnUrl(
  origin: string,
  clubSlug: string,
  action: "join" | "renew" | "upgrade" | string
): string {
  const base = clubMembershipAppUrl(origin, clubSlug);
  const segment = String(action || "").trim().toLowerCase();
  if (segment === "join" || segment === "renew" || segment === "upgrade") {
    return `${base}/${segment}`;
  }
  return base;
}

export function assertHttpUrl(url: string, label: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("bad protocol");
  } catch {
    throw new Error(
      `${label} is not a valid URL. Set Supabase secret SITE_URL to your app origin (e.g. https://rcraceday.com or http://localhost:5173).`
    );
  }
}