import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import Footer from "@/components/ui/Footer";
import { useProfile } from "@/app/providers/ProfileProvider";
import { useTranslation } from "@/app/i18n/I18nContext";
import rcracedayLogo from "@/assets/rcraceday_logo.png";

const navLinkStyle = ({ isActive }) => ({
  padding: "8px 14px",
  borderRadius: "6px",
  textDecoration: "none",
  fontSize: "14px",
  fontWeight: isActive ? 600 : 500,
  color: isActive ? "#fff" : "#374151",
  backgroundColor: isActive ? "#ce0202" : "transparent",
});

export default function PlatformStaffLayout() {
  const { profile } = useProfile();
  const { t } = useTranslation();
  const navigate = useNavigate();

  async function signOut() {
    await supabase.auth.signOut();
    navigate("/", { replace: true });
  }

  return (
    <div
      className="platform-staff-root"
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#f3f4f6",
        color: "#111827",
      }}
    >
      <header
        style={{
          backgroundColor: "#fff",
          borderBottom: "3px solid #ce0202",
          padding: "12px 20px",
        }}
      >
        <div
          style={{
            maxWidth: "1120px",
            margin: "0 auto",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "16px",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <Link to="/platform" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <img src={rcracedayLogo} alt="RCRaceday" style={{ height: "36px", width: "auto" }} />
              <span style={{ fontWeight: 700, fontSize: "15px", color: "#111827" }}>
                {t("platformStaff.brand")}
              </span>
            </Link>
            <nav style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
              <NavLink to="/platform" end style={navLinkStyle}>
                {t("platformStaff.nav.overview")}
              </NavLink>
              <NavLink to="/platform/clubs" style={navLinkStyle}>
                {t("platformStaff.nav.clubs")}
              </NavLink>
              <NavLink to="/platform/payments" style={navLinkStyle}>
                {t("platformStaff.nav.payments")}
              </NavLink>
              <NavLink to="/platform/staff" style={navLinkStyle}>
                {t("platformStaff.nav.staff")}
              </NavLink>
            </nav>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "13px" }}>
            <span style={{ color: "#6b7280" }}>{profile?.email || ""}</span>
            <button
              type="button"
              onClick={signOut}
              style={{
                border: "1px solid #d1d5db",
                background: "#fff",
                borderRadius: "6px",
                padding: "6px 12px",
                cursor: "pointer",
                fontSize: "13px",
              }}
            >
              {t("platformStaff.signOut")}
            </button>
          </div>
        </div>
      </header>

      <main style={{ flex: 1, width: "100%", boxSizing: "border-box" }}>
        <Outlet />
      </main>

      <Footer />
    </div>
  );
}