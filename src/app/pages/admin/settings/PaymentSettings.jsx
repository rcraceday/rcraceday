import { useNavigate, useParams } from "react-router-dom";
import { useClub } from "@/app/providers/ClubProvider";
import { cmsStyles } from "../cms/styles";
import CMSButton from "@cms/CMSButton";
import PaymentSettingsCard from "./components/PaymentSettingsCard";
import { useTranslation } from "@/app/i18n/I18nContext";

export default function PaymentSettings() {
  const { clubSlug } = useParams();
  const navigate = useNavigate();
  const { club } = useClub();
  const { t } = useTranslation();

  return (
    <div style={cmsStyles.pageContainer}>
      <div style={cmsStyles.pageContent}>
        <div style={cmsStyles.sectionHeaderWithActions}>
          <header style={cmsStyles.sectionHeader}>
            <h1 style={cmsStyles.sectionHeaderTitle}>{t("admin.paymentSettings.pageTitle")}</h1>
            <p style={cmsStyles.sectionHeaderSubtitle}>{t("admin.paymentSettings.connectHint")}</p>
          </header>

          <CMSButton
            variant="secondary"
            onClick={() => navigate(`/${clubSlug}/app/admin/settings`)}
            style={{
              padding: "4px 10px",
              fontSize: "12px",
              borderRadius: "4px",
              flexShrink: 0,
            }}
          >
            ← {t("admin.settings.hubTitle")}
          </CMSButton>
        </div>

        <PaymentSettingsCard club={club} />
      </div>
    </div>
  );
}