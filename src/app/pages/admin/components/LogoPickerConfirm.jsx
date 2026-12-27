import CMSButton from "@cms/CMSButton";
import { DeleteButton } from "@cms/CMSButtonSet";
import "./LogoPicker.css";

export default function LogoPickerConfirm({
  open,
  title,
  message,
  confirmLabel = "Remove",
  cancelLabel = "Cancel",
  busy = false,
  danger = true,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  return (
    <div
      className="logo-picker-confirm-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="logo-picker-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="logo-picker-confirm-panel" onClick={(e) => e.stopPropagation()}>
        <h3 id="logo-picker-confirm-title" className="logo-picker-confirm-title">
          {title}
        </h3>
        <p className="logo-picker-confirm-message">{message}</p>
        <div className="logo-picker-confirm-actions">
          <CMSButton type="button" variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </CMSButton>
          {danger ? (
            <DeleteButton type="button" disabled={busy} onClick={onConfirm}>
              {busy ? "Working…" : confirmLabel}
            </DeleteButton>
          ) : (
            <CMSButton type="button" disabled={busy} onClick={onConfirm}>
              {busy ? "Working…" : confirmLabel}
            </CMSButton>
          )}
        </div>
      </div>
    </div>
  );
}