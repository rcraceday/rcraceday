export default function PlatformStaffPageShell({ title, subtitle, children }) {
  return (
    <div style={{ maxWidth: "1120px", margin: "0 auto", padding: "24px 20px 48px" }}>
      <header style={{ marginBottom: "24px" }}>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, color: "#111827" }}>{title}</h1>
        {subtitle ? (
          <p style={{ margin: "8px 0 0", fontSize: "15px", color: "#6b7280", lineHeight: 1.5 }}>
            {subtitle}
          </p>
        ) : null}
      </header>
      {children}
    </div>
  );
}