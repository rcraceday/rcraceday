import { useState } from "react";
import { supabase } from "@/supabaseClient";
import { useClub } from "@/app/providers/ClubProvider";
import { useAdminAccess } from "@/app/providers/AdminAccessProvider";
import {
  isPlatformStaffAdminActive,
  platformStaffAdminExpiresAtDate,
  PLATFORM_STAFF_ADMIN_DAYS,
} from "@/app/lib/platformStaffAdmin";
import CMSCard from "@cms/CMSCard";
import CMSButton from "@cms/CMSButton";
import { cmsLayout } from "@cms/layout";
import { useTranslation } from "@/app/i18n/I18nContext";

const bannerStyle = (kind) => ({
  padding: "12px 16px",
  borderRadius: "6px",
  backgroundColor: kind === "error" ? "#FEE2E2" : kind === "warn" ? "#FEF3C7" : "#DCFCE7",
  color: kind === "error" ? "#991B1B" : kind === "warn" ? "#92400E" : "#166534",
  fontSize: "14px",
});

export default function PlatformStaffAccessCard() {
  const { t, locale } = useTranslation();
  const { club, refreshClub } = useClub();
  const { hasPermission } = useAdminAccess();
  const canManage = hasPermission("settings");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const active = isPlatformStaffAdminActive(club);
  const expiresAt = platformStaffAdminExpiresAtDate(club);

  const formatExpiry = () => {
    if (!expiresAt) return "";
    return expiresAt.toLocaleString(locale || undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const enableAccess = async () => {
    if (!club?.id || !canManage) return;
    setBusy(true);
    setError("");
    setStatus("");
    const { error: rpcError } = await supabase.rpc("enable_platform_staff_admin", {
      p_club_id: club.id,
    });
    if (rpcError) {
      if (/platform_staff|schema cache|does not exist/i.test(rpcError.message || "")) {
        setError(t("admin.platformStaffAccess.migrationHint"));
      } else if (/permission_denied/i.test(rpcError.message || "")) {
        setError(t("admin.platformStaffAccess.permissionDenied"));
      } else {
        setError(rpcError.message || t("admin.platformStaffAccess.enableFailed"));
      }
      setBusy(false);
      return;
    }
    await refreshClub();
    setStatus(t("admin.platformStaffAccess.enabled"));
    setBusy(false);
  };

  const revokeAccess = async () => {
    if (!club?.id || !canManage) return;
    setBusy(true);
    setError("");
    setStatus("");
    const { error: rpcError } = await supabase.rpc("revoke_platform_staff_admin", {
      p_club_id: club.id,
    });
    if (rpcError) {
      if (/platform_staff|schema cache|does not exist/i.test(rpcError.message || "")) {
        setError(t("admin.platformStaffAccess.migrationHint"));
      } else {
        setError(rpcError.message || t("admin.platformStaffAccess.revokeFailed"));
      }
      setBusy(false);
      return;
    }
    await refreshClub();
    setStatus(t("admin.platformStaffAccess.revoked"));
    setBusy(false);
  };

  if (!canManage) {
    return (
      <CMSCard title={t("admin.platformStaffAccess.cardTitle")}>
        <p style={cmsLayout.hint}>{t("admin.platformStaffAccess.settingsOnly")}</p>
      </CMSCard>
    );
  }

  return (
    <CMSCard title={t("admin.platformStaffAccess.cardTitle")}>
      <p style={{ ...cmsLayout.hint, marginTop: 0 }}>{t("admin.platformStaffAccess.lead")}</p>
      <p style={cmsLayout.hint}>
        {t("admin.platformStaffAccess.durationHint", { days: PLATFORM_STAFF_ADMIN_DAYS })}
      </p>

      {active ? (
        <div style={bannerStyle("warn")}>
          {t("admin.platformStaffAccess.activeUntil", { date: formatExpiry() })}
        </div>
      ) : (
        <div style={bannerStyle("success")}>{t("admin.platformStaffAccess.inactive")}</div>
      )}

      {status ? <div style={{ ...bannerStyle("success"), marginTop: "12px" }}>{status}</div> : null}
      {error ? <div style={{ ...bannerStyle("error"), marginTop: "12px" }}>{error}</div> : null}

      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "16px" }}>
        {!active ? (
          <CMSButton variant="primary" disabled={busy} onClick={enableAccess}>
            {busy ? t("admin.platformStaffAccess.enabling") : t("admin.platformStaffAccess.enable")}
          </CMSButton>
        ) : (
          <CMSButton variant="secondary" disabled={busy} onClick={revokeAccess}>
            {busy ? t("admin.platformStaffAccess.revoking") : t("admin.platformStaffAccess.revoke")}
          </CMSButton>
        )}
        {active ? (
          <CMSButton variant="secondary" disabled={busy} onClick={enableAccess}>
            {t("admin.platformStaffAccess.extend")}
          </CMSButton>
        ) : null}
      </div>
    </CMSCard>
  );
}