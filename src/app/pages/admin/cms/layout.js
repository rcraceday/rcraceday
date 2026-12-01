export const cmsLayout = {
  // Spacing scale (Tracks & Classes)
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
  },

  // Standard control height (inputs, selects, buttons)
  controlHeight: 38,

  // Standard row layout for forms
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "flex-end",
    gap: "12px",
  },

  // Standard column flex for responsive inputs
  column: {
    flex: "1 1 200px",
  },

  // Card padding (Tracks & Classes)
  cardPadding: {
    padding: "12px 16px",
  },

  // Section header spacing
  sectionHeader: {
    marginBottom: "24px",
  },

  // Labels
  label: {
    fontSize: "13px",
    fontWeight: 500,
    marginBottom: "4px",
  },

  // Muted text
  muted: {
    fontSize: "12px",
    color: "#6B7280",
  },

  /** Vertical stack between cards / major blocks */
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: "24px",
    width: "100%",
  },

  /** Tighter stack inside a single card */
  stackDense: {
    display: "flex",
    flexDirection: "column",
    gap: "18px",
    width: "100%",
  },

  /** CMSToggle groups */
  toggleGroup: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },

  hint: {
    fontSize: "13px",
    lineHeight: 1.55,
    color: "#6B7280",
    margin: 0,
  },

  subheading: {
    fontSize: "13px",
    fontWeight: 600,
    lineHeight: 1.4,
    color: "#374151",
    margin: "4px 0 0",
  },
};
