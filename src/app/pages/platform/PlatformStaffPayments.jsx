import PlatformStaffPageShell from "./PlatformStaffPageShell";
import { useTranslation } from "@/app/i18n/I18nContext";

export default function PlatformStaffPayments() {
  const { t } = useTranslation();

  return (
    <PlatformStaffPageShell
      title={t("platformStaff.payments.title")}
      subtitle={t("platformStaff.payments.subtitle")}
    >
      <div
        style={{
          backgroundColor: "#fff",
          border: "1px solid #e5e7eb",
          borderRadius: "8px",
          padding: "24px",
          color: "#374151",
          lineHeight: 1.6,
        }}
      >
        <p style={{ margin: 0 }}>{t("platformStaff.payments.body")}</p>
      </div>
    </PlatformStaffPageShell>
  );
}