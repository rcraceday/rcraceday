import { useNavigate, useParams } from "react-router-dom";
import { useClub } from "@/app/providers/ClubProvider";
import { cmsStyles } from "../cms/styles";
import CMSButton from "@cms/CMSButton";
import DriverSettingsCard from "./components/DriverSettingsCard";
import { useTranslation } from "@/app/i18n/I18nContext";

export default function DriverSettings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { clubSlug } = useParams();
  const { club } = useClub();

  return (
    <div style={cmsStyles.pageContainer}>
      <div
        style={{
          ...cmsStyles.pageContent,
          gap: "28px",
          paddingTop: "24px",
          paddingBottom: "48px",
        }}
      >
        <div
          style={{
            ...cmsStyles.sectionHeaderWithActions,
            width: "100%",
            alignItems: "center",
            paddingBottom: "20px",
            marginBottom: "4px",
            borderBottom: "1px solid #E5E7EB",
          }}
        >
          <header style={{ ...cmsStyles.sectionHeader, gap: "8px", flex: 1, minWidth: 0 }}>
            <h1 style={cmsStyles.sectionHeaderTitle}>{t("admin.settings.driver")}</h1>
            <p style={cmsStyles.sectionHeaderSubtitle}>{t("admin.settings.driverDesc")}</p>
          </header>

          <CMSButton
            variant="secondary"
            onClick={() => navigate(`/${clubSlug}/app/admin/settings`)}
            style={{
              padding: "8px 14px",
              fontSize: "13px",
              borderRadius: "6px",
              flexShrink: 0,
            }}
          >
            ← Back
          </CMSButton>
        </div>

        <DriverSettingsCard club={club} />
      </div>
    </div>
  );
}
