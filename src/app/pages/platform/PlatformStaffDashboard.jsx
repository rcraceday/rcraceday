import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import { useTranslation } from "@/app/i18n/I18nContext";
import { isPlatformStaffAdminActive } from "@/app/lib/platformStaffAdmin";
import {
  PLATFORM_STAFF_CLUB_SELECT,
  sortClubsForStaffDashboard,
} from "@/app/lib/platformStaffClubs";
import PlatformStaffPageShell from "./PlatformStaffPageShell";

const cardStyle = {
  backgroundColor: "#fff",
  border: "1px solid #e5e7eb",
  borderRadius: "8px",
  padding: "20px",
};

export default function PlatformStaffDashboard() {
  const { t } = useTranslation();
  const [clubs, setClubs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const metrics = useMemo(() => {
    const total = clubs.length;
    const listed = clubs.filter((c) => c.platform_subscribed).length;
    const supportOn = clubs.filter((c) => isPlatformStaffAdminActive(c)).length;
    return { total, listed, supportOn };
  }, [clubs]);

  return (
    <PlatformStaffPageShell
      title={t("platformStaff.overview.title")}
      subtitle={t("platformStaff.overview.subtitle")}
    >
      {error ? (
        <div style={{ ...cardStyle, borderColor: "#fecaca", color: "#991b1b", marginBottom: "16px" }}>
          {t("platformStaff.loadError")} {error}
          <p style={{ margin: "12px 0 0", fontSize: "13px", color: "#7f1d1d" }}>
            {t("platformStaff.rlsHint")}
          </p>
        </div>
      ) : null}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: "16px",
          marginBottom: "24px",
        }}
      >
        <div style={cardStyle}>
          <div style={{ fontSize: "13px", color: "#6b7280" }}>{t("platformStaff.metrics.clubs")}</div>
          <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "4px" }}>
            {loading ? "—" : metrics.total}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: "13px", color: "#6b7280" }}>{t("platformStaff.metrics.listed")}</div>
          <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "4px" }}>
            {loading ? "—" : metrics.listed}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: "13px", color: "#6b7280" }}>{t("platformStaff.metrics.supportOn")}</div>
          <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "4px" }}>
            {loading ? "—" : metrics.supportOn}
          </div>
        </div>
      </div>

      <div style={cardStyle}>
        <h2 style={{ margin: "0 0 12px", fontSize: "18px" }}>{t("platformStaff.overview.quickTitle")}</h2>
        <ul style={{ margin: 0, paddingLeft: "20px", color: "#374151", lineHeight: 1.7 }}>
          <li>{t("platformStaff.overview.quickClubs")}</li>
          <li>{t("platformStaff.overview.quickSupport")}</li>
          <li>{t("platformStaff.overview.quickMember")}</li>
        </ul>
        <p style={{ margin: "16px 0 0" }}>
          <Link to="/platform/clubs" style={{ color: "#ce0202", fontWeight: 600 }}>
            {t("platformStaff.nav.clubs")} →
          </Link>
        </p>
      </div>
    </PlatformStaffPageShell>
  );
}