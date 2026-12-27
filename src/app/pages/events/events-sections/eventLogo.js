import { getClubAssetPathFromUrl } from "@/app/lib/clubAssetStorage";

/** Storage path for events.logourl (path or legacy public URL). */
export function eventLogoStoragePath(logourl) {
  if (!logourl || typeof logourl !== "string") return "";
  const trimmed = logourl.trim();
  if (!trimmed) return "";

  const fromUrl = getClubAssetPathFromUrl(trimmed);
  if (fromUrl) return fromUrl;
  if (!trimmed.startsWith("http")) return trimmed.split("?")[0];
  return "";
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
