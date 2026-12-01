import { useNavigate, useParams } from "react-router-dom";
import { useClub } from "@/app/providers/ClubProvider";
import PageTitle from "@/components/ui/PageTitle";
import { Cog6ToothIcon } from "@heroicons/react/24/solid";
import useTheme from "@app/providers/useTheme";
import BackNavButton from "@/components/ui/BackNavButton";
import PaymentSettingsCard from "./components/PaymentSettingsCard";
import { cmsLayout } from "@cms/layout";
import { useTranslation } from "@/app/i18n/I18nContext";

export default function PaymentSettings() {
  const { clubSlug } = useParams();
  const navigate = useNavigate();
  const { club } = useClub();
  const { palette } = useTheme();
  const { t } = useTranslation();
  const brand = palette?.primary || "#00438a";

  return (
    <div style={{ minHeight: "100vh", background: palette?.background || "#ffffff" }}>
      <PageTitle
        icon={Cog6ToothIcon}
        title={t("admin.paymentSettings.pageTitle")}
        style={{ color: brand }}
        actions={
          <BackNavButton
            label={t("admin.settings.hubTitle")}
            onClick={() => navigate(`/${clubSlug}/app/admin/settings`)}
          />
        }
      />
      <main style={{ ...cmsLayout.pageContent, maxWidth: 720, margin: "0 auto", padding: "24px 16px 48px" }}>
        <PaymentSettingsCard club={club} />
      </main>
    </div>
  );
}