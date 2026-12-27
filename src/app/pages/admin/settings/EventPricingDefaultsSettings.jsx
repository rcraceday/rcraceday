import { useNavigate } from "react-router-dom";
import { useClub } from "@/app/providers/ClubProvider";
import { cmsStyles } from "@cms/styles";
import CMSButton from "@cms/CMSButton";
import EventPricingDefaultsSettingsCard from "./components/EventPricingDefaultsSettingsCard";
import { useTranslation } from "@/app/i18n/I18nContext";

export default function EventPricingDefaultsSettings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { club } = useClub();

  return (
    <div style={cmsStyles.pageContainer}>
      <div style={cmsStyles.pageContent}>
        <div style={cmsStyles.sectionHeaderWithActions}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={cmsStyles.sectionHeaderTitle}>
              {t("admin.settings.eventPricingDefaults")}
            </h1>
            <p style={cmsStyles.sectionHeaderSubtitle}>
              {t("admin.settings.eventPricingDefaultsSubtitle")}
            </p>
          </div>

          <CMSButton
            variant="secondary"
            onClick={() => navigate(`/${club?.slug}/app/admin/settings`)}
            style={{
              padding: "4px 10px",
              fontSize: "12px",
              borderRadius: "4px",
              flexShrink: 0,
            }}
          >
            ← Back
          </CMSButton>
        </div>

        <EventPricingDefaultsSettingsCard club={club} />
      </div>
    </div>
  );
}