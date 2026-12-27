import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "@/app/i18n/I18nContext";
import { isPlatformStaffAdminActive } from "@/app/lib/platformStaffAdmin";
import {
  loadPlatformStaffClubBySlug,
  loadPlatformStaffClubStats,
} from "@/app/lib/loadPlatformStaffClubSnapshot";
import { staffAccessLabel } from "@/app/lib/platformStaffClubs";
import PlatformStaffPageShell from "./PlatformStaffPageShell";

const sectionStyle = {
  backgroundColor: "#fff",
  border: "1px solid #e5e7eb",
  borderRadius: "8px",
  padding: "20px",
  marginBottom: "16px",
};

function Row({ label, value }) {
  return (
    <div style={{ display: "flex", gap: "12px", marginBottom: "8px", fontSize: "14px" }}>
      <span style={{ minWidth: "140px", color: "#6b7280" }}>{label}</span>
      <span style={{ color: "#111827", flex: 1, wordBreak: "break-word" }}>{value || "—"}</span>
    </div>
  );
}

export default function PlatformStaffClubDetail() {
  const { clubSlug } = useParams();
  const { t } = useTranslation();
  const [club, setClub] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      const { club: row, error: loadError } = await loadPlatformStaffClubBySlug(clubSlug);
      if (cancelled) return;
      if (loadError === "not_found") {
        setError(t("platformStaff.clubDetail.notFound"));
        setClub(null);
        setStats(null);
        setLoading(false);
        return;
      }
      if (loadError) {
        setError(String(loadError));
        setClub(null);
        setStats(null);
        setLoading(false);
        return;
      }
      setClub(row);
      const statRow = await loadPlatformStaffClubStats(row.id);
      if (!cancelled) {
        setStats(statRow);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clubSlug, t]);

  const supportActive = isPlatformStaffAdminActive(club);
  const dir = club?.directory;

  return (
    <PlatformStaffPageShell
      title={club?.name || clubSlug || t("platformStaff.clubDetail.title")}
      subtitle={t("platformStaff.clubDetail.subtitle")}
    >
      <p style={{ marginBottom: "16px" }}>
        <Link to="/platform/clubs" style={{ color: "#ce0202", fontWeight: 500 }}>
          ← {t("platformStaff.clubDetail.backClubs")}
        </Link>
      </p>

      {loading ? <p style={{ color: "#6b7280" }}>{t("platformStaff.loading")}</p> : null}
      {error ? <p style={{ color: "#991b1b" }}>{error}</p> : null}

      {!loading && club ? (
        <>
          <section style={sectionStyle}>
            <h2 style={{ margin: "0 0 12px", fontSize: "17px" }}>
              {t("platformStaff.clubDetail.sectionAccess")}
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "14px", color: supportActive ? "#166534" : "#6b7280" }}>
              {staffAccessLabel(club, t)}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
              <a href={`/${club.slug}/app`} style={{ color: "#ce0202", fontWeight: 600 }}>
                {t("platformStaff.clubs.openApp")}
              </a>
              {supportActive ? (
                <a href={`/${club.slug}/app/admin`} style={{ color: "#ce0202", fontWeight: 600 }}>
                  {t("platformStaff.clubs.openAdmin")}
                </a>
              ) : (
                <span style={{ color: "#9ca3af", fontSize: "14px" }}>
                  {t("platformStaff.clubs.adminNeedsConsent")}
                </span>
              )}
            </div>
          </section>

          <div style={sectionStyle}>
            <h2 style={{ margin: "0 0 12px", fontSize: "17px" }}>
              {t("platformStaff.clubDetail.sectionStats")}
            </h2>
            <Row label={t("platformStaff.clubDetail.statMemberships")} value={stats?.memberships} />
            <Row label={t("platformStaff.clubDetail.statDrivers")} value={stats?.drivers} />
            <Row label={t("platformStaff.clubDetail.statEvents")} value={stats?.events} />
          </div>

          <div style={sectionStyle}>
            <h2 style={{ margin: "0 0 12px", fontSize: "17px" }}>
              {t("platformStaff.clubDetail.sectionIdentity")}
            </h2>
            <Row label={t("platformStaff.clubDetail.slug")} value={club.slug} />
            <Row label={t("platformStaff.clubDetail.shortName")} value={club.short_name} />
            <Row label={t("platformStaff.clubDetail.description")} value={club.description} />
            <Row label={t("platformStaff.clubDetail.contactEmail")} value={club.contact_email} />
            <Row label={t("platformStaff.clubDetail.website")} value={club.website} />
            <Row label={t("platformStaff.clubDetail.phone")} value={club.phone} />
          </div>

          <div style={sectionStyle}>
            <h2 style={{ margin: "0 0 12px", fontSize: "17px" }}>
              {t("platformStaff.clubDetail.sectionDirectory")}
            </h2>
            <Row
              label={t("platformStaff.clubs.colDirectory")}
              value={
                club.platform_subscribed
                  ? t("platformStaff.clubs.listedYes")
                  : t("platformStaff.clubs.listedNo")
              }
            />
            <Row label={t("platformStaff.clubDetail.tagline")} value={dir?.tagline} />
            <Row
              label={t("platformStaff.clubDetail.location")}
              value={
                [dir?.location?.suburb, dir?.location?.state, dir?.location?.postcode]
                  .filter(Boolean)
                  .join(", ") || null
              }
            />
          </div>

          <div style={sectionStyle}>
            <h2 style={{ margin: "0 0 12px", fontSize: "17px" }}>
              {t("platformStaff.clubDetail.sectionPayments")}
            </h2>
            <Row
              label={t("platformStaff.clubDetail.stripeConfigured")}
              value={
                club.stripe_connect_account_id && club.stripe_connect_charges_enabled
                  ? t("platformStaff.clubDetail.yes")
                  : club.stripe_connect_account_id
                    ? t("platformStaff.clubDetail.stripePartial")
                    : t("platformStaff.clubDetail.no")
              }
            />
          </div>
        </>
      ) : null}
    </PlatformStaffPageShell>
  );
}