import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import { useTranslation } from "@/app/i18n/I18nContext";
import { isPlatformStaffAdminActive } from "@/app/lib/platformStaffAdmin";
import {
  PLATFORM_STAFF_CLUB_SELECT,
  sortClubsForStaffDashboard,
  staffAccessLabel,
} from "@/app/lib/platformStaffClubs";
import PlatformStaffPageShell from "./PlatformStaffPageShell";

export default function PlatformStaffClubs() {
  const { t } = useTranslation();
  const [clubs, setClubs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      const { data, error: qError } = await supabase
        .from("clubs")
        .select(PLATFORM_STAFF_CLUB_SELECT)
        .order("name");
      if (cancelled) return;
      if (qError) {
        setError(qError.message);
        setClubs([]);
      } else {
        setClubs(sortClubsForStaffDashboard(data));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clubs;
    return clubs.filter(
      (c) =>
        String(c.name || "").toLowerCase().includes(q) ||
        String(c.slug || "").toLowerCase().includes(q)
    );
  }, [clubs, query]);

  return (
    <PlatformStaffPageShell
      title={t("platformStaff.clubs.title")}
      subtitle={t("platformStaff.clubs.subtitle")}
    >
      <div style={{ marginBottom: "16px" }}>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("platformStaff.clubs.searchPlaceholder")}
          style={{
            width: "100%",
            maxWidth: "400px",
            padding: "10px 12px",
            borderRadius: "6px",
            border: "1px solid #d1d5db",
            fontSize: "14px",
          }}
        />
      </div>

      {error ? (
        <p style={{ color: "#991b1b" }}>
          {t("platformStaff.loadError")} {error}
        </p>
      ) : null}

      {loading ? (
        <p style={{ color: "#6b7280" }}>{t("platformStaff.loading")}</p>
      ) : (
        <div style={{ overflowX: "auto", backgroundColor: "#fff", border: "1px solid #e5e7eb", borderRadius: "8px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "14px" }}>
            <thead>
              <tr style={{ backgroundColor: "#f9fafb", textAlign: "left" }}>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>
                  {t("platformStaff.clubs.colClub")}
                </th>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>
                  {t("platformStaff.clubs.colDirectory")}
                </th>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>
                  {t("platformStaff.clubs.colSupport")}
                </th>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>
                  {t("platformStaff.clubs.colActions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((club) => {
                const slug = club.slug;
                const supportActive = isPlatformStaffAdminActive(club);
                return (
                  <tr key={club.id}>
                    <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6" }}>
                      <Link
                        to={`/platform/clubs/${slug}`}
                        style={{ fontWeight: 600, color: "#111827", textDecoration: "none" }}
                      >
                        {club.name || slug}
                      </Link>
                      <div style={{ fontSize: "12px", color: "#6b7280" }}>{slug}</div>
                    </td>
                    <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6" }}>
                      {club.platform_subscribed
                        ? t("platformStaff.clubs.listedYes")
                        : t("platformStaff.clubs.listedNo")}
                    </td>
                    <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6" }}>
                      <span
                        style={{
                          color: supportActive ? "#166534" : "#6b7280",
                          fontSize: "13px",
                        }}
                      >
                        {staffAccessLabel(club, t)}
                      </span>
                    </td>
                    <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6" }}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        <Link
                          to={`/platform/clubs/${slug}`}
                          style={{ color: "#ce0202", fontWeight: 500 }}
                        >
                          {t("platformStaff.clubs.viewClub")}
                        </Link>
                        <a
                          href={`/${slug}/app`}
                          style={{ color: "#ce0202", fontWeight: 500 }}
                        >
                          {t("platformStaff.clubs.openApp")}
                        </a>
                        {supportActive ? (
                          <a
                            href={`/${slug}/app/admin`}
                            style={{ color: "#ce0202", fontWeight: 500 }}
                          >
                            {t("platformStaff.clubs.openAdmin")}
                          </a>
                        ) : (
                          <span
                            title={t("platformStaff.clubs.adminNeedsConsent")}
                            style={{ color: "#9ca3af", fontSize: "13px" }}
                          >
                            {t("platformStaff.clubs.adminLocked")}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filtered.length ? (
            <p style={{ padding: "16px", color: "#6b7280", margin: 0 }}>{t("platformStaff.clubs.empty")}</p>
          ) : null}
        </div>
      )}

      <p style={{ marginTop: "16px", fontSize: "13px", color: "#6b7280" }}>
        {t("platformStaff.clubs.consentNote")}{" "}
        <Link to="/platform" style={{ color: "#ce0202" }}>
          {t("platformStaff.nav.overview")}
        </Link>
      </p>
    </PlatformStaffPageShell>
  );
}