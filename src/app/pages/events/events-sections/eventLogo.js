import { getClubAssetPathFromUrl } from "@/app/lib/clubAssetStorage";

/** Storage path for events.logourl (path or legacy public URL). */
export function eventLogoStoragePath(logourl) {
  return getClubAssetPathFromUrl(logourl) || "";
}

/** Value persisted on events.logourl (storage path or null). */
export function normalizeEventLogoForSave(logourl) {
  if (logourl == null || logourl === "") return null;
  if (typeof logourl !== "string") return null;
  const path = eventLogoStoragePath(logourl);
  return path || null;
}

export function eventLogoSrc(event) {
  if (!event) return null;
  if (event.logo_preview_url) return event.logo_preview_url;
  const raw = event.logourl;
  if (!raw) return null;
  if (raw.startsWith("http")) return raw;
  const base = import.meta.env.VITE_SUPABASE_URL;
  return `${base}/storage/v1/object/public/club-assets/${raw}`;
}
