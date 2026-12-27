import { useEffect, useState } from "react";
import { supabase } from "@/supabaseClient";
import PlatformStaffPageShell from "./PlatformStaffPageShell";
import { useTranslation } from "@/app/i18n/I18nContext";

export default function PlatformStaffUsers() {
  const { t } = useTranslation();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      const { data, error: qError } = await supabase
        .from("profiles")
        .select("id, email, role, created_at")
        .eq("role", "superuser")
        .order("created_at", { ascending: true });
      if (cancelled) return;
      if (qError) {
        setError(qError.message);
        setRows([]);
      } else {
        setRows(
          (data || []).filter(
            (r) => String(r.role || "").toLowerCase() === "superuser"
          )
        );
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <PlatformStaffPageShell
      title={t("platformStaff.staff.title")}
      subtitle={t("platformStaff.staff.subtitle")}
    >
      {error ? (
        <div style={{ color: "#991b1b", marginBottom: "16px" }}>
          {t("platformStaff.loadError")} {error}
          <p style={{ fontSize: "13px", marginTop: "8px" }}>{t("platformStaff.staff.rlsHint")}</p>
        </div>
      ) : null}

      {loading ? (
        <p style={{ color: "#6b7280" }}>{t("platformStaff.loading")}</p>
      ) : (
        <div style={{ backgroundColor: "#fff", border: "1px solid #e5e7eb", borderRadius: "8px", overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "14px" }}>
            <thead>
              <tr style={{ backgroundColor: "#f9fafb", textAlign: "left" }}>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>Email</th>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>Role</th>
                <th style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6" }}>
                    {row.email || row.id}
                  </td>
                  <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6" }}>{row.role}</td>
                  <td style={{ padding: "12px 14px", borderBottom: "1px solid #f3f4f6", fontSize: "13px", color: "#6b7280" }}>
                    {row.created_at
                      ? new Date(row.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && !error ? (
            <p style={{ padding: "16px", margin: 0, color: "#6b7280" }}>{t("platformStaff.staff.empty")}</p>
          ) : null}
        </div>
      )}

      <p style={{ marginTop: "16px", fontSize: "13px", color: "#6b7280" }}>{t("platformStaff.staff.addHint")}</p>
    </PlatformStaffPageShell>
  );
}