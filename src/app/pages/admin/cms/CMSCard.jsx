import { useTranslation } from "@/app/i18n/I18nContext";
import { cmsStyles } from "./styles";

export default function CMSCard({ title, titleKey, actions, children, style = {} }) {
  const { t } = useTranslation();
  const resolvedTitle = titleKey ? t(titleKey) : title;
  return (
    <div
      style={{
        width: "100%",
        background: "#FFFFFF",
        border: "1px solid #E5E7EB",
        borderRadius: "6px",
        padding: "20px 20px 22px",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: "14px",
        ...style,
      }}
    >
      {(resolvedTitle || actions) && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "8px",
          }}
        >
          <div style={{ fontSize: "17px", fontWeight: 600, color: "#111827", lineHeight: 1.35 }}>
            {resolvedTitle}
          </div>

          {actions && (
            <div style={{ display: "flex", alignItems: "center" }}>
              {actions}
            </div>
          )}
        </div>
      )}

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        {children}
      </div>
    </div>
  );
}
