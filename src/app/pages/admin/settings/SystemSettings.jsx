import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useAdminAccess } from "@/app/providers/AdminAccessProvider";
import { cmsStyles } from "../cms/styles";
import { useTranslation } from "@/app/i18n/I18nContext";
import CMSButton from "@cms/CMSButton";
import PlatformStaffAccessCard from "./components/PlatformStaffAccessCard";

export default function SystemSettings() {
  const { t } = useTranslation();
  const { clubSlug } = useParams();
  const navigate = useNavigate();
  const { loadingAdminAccess, hasPermission } = useAdminAccess();

  if (!loadingAdminAccess && !hasPermission("settings")) {
    return <Navigate to={`/${clubSlug}/app/admin/settings`} replace />;
  }

  return (
    <div style={cmsStyles.pageContainer}>
      <div style={cmsStyles.pageContent}>
        <div style={cmsStyles.sectionHeader}>
          <CMSButton
            variant="secondary"
            onClick={() => navigate(`/${clubSlug}/app/admin/settings`)}
          >
            ← {t("common.back")}
          </CMSButton>
          <h1 style={{ ...cmsStyles.sectionHeaderTitle, marginTop: "16px" }}>
            {t("admin.settings.system")}
          </h1>
          <p style={cmsStyles.sectionHeaderSubtitle}>{t("admin.settings.systemDesc")}</p>
        </div>

        <PlatformStaffAccessCard />
      </div>
    </div>
  );
}