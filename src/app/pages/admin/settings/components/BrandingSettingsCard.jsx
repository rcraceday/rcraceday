import { useEffect, useState } from "react";
import { supabase } from "@/supabaseClient";
import {
  brandingLogoPath,
  removeClubAssetPath,
  uploadClubAsset,
} from "@/app/lib/clubAssetStorage";
import { useClub } from "@/app/providers/ClubProvider";
import CMSButton from "@cms/CMSButton";
import CMSColorPicker from "@cms/CMSColorPicker";
import CMSCard from "@cms/CMSCard";
import { useTranslation } from "@/app/i18n/I18nContext";

const getFormFromClub = (club) => ({
  logo_url: club?.logo_url || "",
  admin_logo_url: club?.admin_logo_url || "",
  use_club_logo_for_admin: !club?.admin_logo_url,
  primary_color: club?.primary_color || "#005BBB",
  text_color: club?.text_color || "#FFFFFF",
  button_color: club?.button_color || "",
  button_text_color: club?.button_text_color || "#FFFFFF",
  news_background_url: club?.news_background_url || "",
});

export default function BrandingSettingsCard({ club }) {
  const { t } = useTranslation();
  const { refreshClub } = useClub();
  const [form, setForm] = useState(() => getFormFromClub(club));

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const updateField = (field, value) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  useEffect(() => {
    setForm(getFormFromClub(club));
  }, [club]);

  // -------------------------------------------------------
  // FILE UPLOAD HELPERS
  // -------------------------------------------------------
  const uploadImage = async (file, fieldName, oldUrl, maxSizeMB, label) => {
    if (!file) return;

    const maxBytes = maxSizeMB * 1024 * 1024;
    if (file.size > maxBytes) {
      alert(`${label} must be under ${maxSizeMB}MB.`);
      return;
    }

    setUploading(true);

    try {
      const filePath = brandingLogoPath(club.slug, fieldName, file);
      const { publicUrl, error: uploadError } = await uploadClubAsset(supabase, {
        objectPath: filePath,
        file,
        previousUrlOrPath: oldUrl,
      });

      if (uploadError || !publicUrl) {
        alert("Upload failed.");
        return;
      }

      updateField(fieldName, publicUrl);
    } catch (error) {
      console.error(`Failed to upload ${label.toLowerCase()}:`, error);
      alert("Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    uploadImage(file, "logo_url", form.logo_url, 1, "Club logo");
  };

  const handleAdminLogoUpload = (e) => {
    const file = e.target.files?.[0];
    uploadImage(file, "admin_logo_url", form.admin_logo_url, 1, "Admin logo");
  };

  const handleNewsBackgroundUpload = (e) => {
    const file = e.target.files?.[0];
    uploadImage(file, "news_background_url", form.news_background_url, 2, "News background");
  };

  const handleClearNewsBackground = async () => {
    if (!form.news_background_url) return;
    const confirmed = window.confirm("Remove the news background image?");
    if (!confirmed) return;
    setUploading(true);
    try {
      await removeClubAssetPath(supabase, form.news_background_url);
      updateField("news_background_url", "");
    } finally {
      setUploading(false);
    }
  };

  const handleClearClubLogo = async () => {
    if (!form.logo_url) return;
    const confirmed = window.confirm("Remove the club logo?");
    if (!confirmed) return;
    const previousLogo = form.logo_url;
    setUploading(true);
    try {
      await removeClubAssetPath(supabase, previousLogo);
      updateField("logo_url", "");
      if (form.admin_logo_url === previousLogo) {
        updateField("admin_logo_url", "");
      }
    } finally {
      setUploading(false);
    }
  };

  const handleClearAdminLogo = async () => {
    if (!form.admin_logo_url || form.use_club_logo_for_admin) return;
    const confirmed = window.confirm("Remove the admin logo?");
    if (!confirmed) return;
    setUploading(true);
    try {
      if (form.admin_logo_url !== form.logo_url) {
        await removeClubAssetPath(supabase, form.admin_logo_url);
      }
      updateField("admin_logo_url", "");
      updateField("use_club_logo_for_admin", true);
    } finally {
      setUploading(false);
    }
  };

  // -------------------------------------------------------
  // SAVE
  // -------------------------------------------------------
  const handleSave = async () => {
    if (!club?.id) return;

    setSaving(true);

    const payload = {
      logo_url: form.logo_url || null,
      admin_logo_url: form.use_club_logo_for_admin
        ? form.logo_url || null
        : form.admin_logo_url || null,

      primary_color: form.primary_color,
      text_color: form.text_color,

      button_color: form.button_color || form.primary_color,
      button_text_color: form.button_text_color,
      news_background_url: form.news_background_url || null,
    };

    try {
      const { data: savedClub, error } = await supabase
        .from("clubs")
        .update(payload)
        .eq("id", club.id)
        .select(
          "id, logo_url, admin_logo_url, news_background_url, primary_color, text_color, button_color, button_text_color"
        )
        .maybeSingle();

      if (error || !savedClub) {
        console.error("Failed to save branding settings:", error || "No club row was updated");
        alert("Failed to save branding settings.");
        return;
      }

      await refreshClub();
      alert("Branding settings saved.");
    } catch (error) {
      console.error("Failed to save branding settings:", error);
      alert("Failed to save branding settings.");
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------
  // PREVIEW VALUES
  // -------------------------------------------------------
  const previewPrimary = form.primary_color;
  const previewHeaderText = form.text_color;

  const previewButton = form.button_color || form.primary_color;
  const previewButtonText = form.button_text_color;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "28px" }}>

      {/* ------------------------------------------------------- */}
      {/* CLUB LOGO */}
      {/* ------------------------------------------------------- */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label style={{ fontSize: "14px", fontWeight: 600 }}>Club Logo</label>

        {form.logo_url && (
          <img
            src={form.logo_url}
            alt="Club Logo"
            style={{
              height: "80px",
              objectFit: "contain",
              border: "1px solid #ddd",
              borderRadius: "6px",
            }}
          />
        )}

        <input type="file" accept="image/*" onChange={handleLogoUpload} />

        {form.logo_url && (
          <CMSButton
            type="button"
            variant="secondary"
            onClick={handleClearClubLogo}
            disabled={uploading || saving}
            style={{ alignSelf: "flex-start", fontSize: "12px", padding: "4px 10px" }}
          >
            Remove logo
          </CMSButton>
        )}

        <div style={{ fontSize: "12px", color: "#666" }}>
          Recommended: 400×400px • Max 1MB
        </div>
      </div>

      {/* ------------------------------------------------------- */}
      {/* ADMIN LOGO */}
      {/* ------------------------------------------------------- */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label style={{ fontSize: "14px", fontWeight: 600 }}>Admin Logo</label>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <input
            type="checkbox"
            checked={form.use_club_logo_for_admin}
            onChange={(e) =>
              updateField("use_club_logo_for_admin", e.target.checked)
            }
          />
          <span style={{ fontSize: "13px", color: "#555" }}>
            Use club logo for admin area
          </span>
        </div>

        {!form.use_club_logo_for_admin && (
          <>
            {form.admin_logo_url && (
              <img
                src={form.admin_logo_url}
                alt="Admin Logo"
                style={{
                  height: "80px",
                  objectFit: "contain",
                  border: "1px solid #ddd",
                  borderRadius: "6px",
                }}
              />
            )}

            <input
              type="file"
              accept="image/*"
              onChange={handleAdminLogoUpload}
            />

            {form.admin_logo_url && (
              <CMSButton
                type="button"
                variant="secondary"
                onClick={handleClearAdminLogo}
                disabled={uploading || saving}
                style={{ alignSelf: "flex-start", fontSize: "12px", padding: "4px 10px" }}
              >
                Remove logo
              </CMSButton>
            )}

            <div style={{ fontSize: "12px", color: "#666" }}>
              Recommended: 400×400px • Max 1MB
            </div>
          </>
        )}
      </div>

      {/* ------------------------------------------------------- */}
      {/* NEWS BACKGROUND */}
      {/* ------------------------------------------------------- */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label style={{ fontSize: "14px", fontWeight: 600 }}>News background</label>
        <p style={{ fontSize: "12px", color: "#666", margin: 0 }}>
          Shown behind news images on Home, News list, and article pages. Recommended:
          1600×900px (16:9) • Max 2MB
        </p>

        {form.news_background_url && (
          <img
            src={form.news_background_url}
            alt="News background preview"
            style={{
              width: "100%",
              maxHeight: "120px",
              objectFit: "cover",
              border: "1px solid #ddd",
              borderRadius: "6px",
            }}
          />
        )}

        <input type="file" accept="image/*" onChange={handleNewsBackgroundUpload} />

        {form.news_background_url && (
          <CMSButton
            type="button"
            variant="secondary"
            onClick={handleClearNewsBackground}
            disabled={uploading || saving}
            style={{ alignSelf: "flex-start", fontSize: "12px", padding: "4px 10px" }}
          >
            Remove background
          </CMSButton>
        )}
      </div>

      {/* ------------------------------------------------------- */}
      {/* PRIMARY COLOUR */}
      {/* ------------------------------------------------------- */}
      <CMSColorPicker
        labelKey="cms.primaryColour"
        value={form.primary_color}
        onChange={(val) => updateField("primary_color", val)}
      />

      {/* ------------------------------------------------------- */}
      {/* HEADER TEXT COLOUR (under primary) */}
      {/* ------------------------------------------------------- */}
      <CMSColorPicker
        labelKey="cms.textColour"
        value={form.text_color}
        onChange={(val) => updateField("text_color", val)}
      />

      {/* ------------------------------------------------------- */}
      {/* BUTTON COLOUR */}
      {/* ------------------------------------------------------- */}
      <CMSColorPicker
        labelKey="cms.buttonColour"
        value={form.button_color || form.primary_color}
        onChange={(val) => updateField("button_color", val)}
      />

      {/* ------------------------------------------------------- */}
      {/* BUTTON TEXT COLOUR */}
      {/* ------------------------------------------------------- */}
      <CMSColorPicker
        labelKey="cms.buttonTextColour"
        value={form.button_text_color}
        onChange={(val) => updateField("button_text_color", val)}
      />

      {/* ------------------------------------------------------- */}
      {/* PREVIEW CARD (360px) */}
      {/* ------------------------------------------------------- */}
      <div style={{ display: "flex", justifyContent: "center" }}>
        <div
          style={{
            width: "360px",
            border: `2px solid ${previewPrimary}`,
            borderRadius: "6px",
          }}
        >
          <CMSCard noPadding>

            {/* Header bar */}
            <div
              style={{
                width: "100%",
                height: "48px",
                backgroundColor: previewPrimary,
                borderTopLeftRadius: "6px",
                borderTopRightRadius: "6px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: previewHeaderText,
                fontSize: "16px",
                fontWeight: 600,
              }}
            >
              Preview Title
            </div>

            {/* Body */}
            <div
              style={{
                padding: "16px",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                textAlign: "left",
                color: "#444",
              }}
            >
              <div style={{ fontSize: "14px" }}>
                This is how your colours will look.
              </div>

              <CMSButton
                style={{
                  backgroundColor: previewButton,
                  color: previewButtonText,
                  border: "none",
                }}
              >
                Preview Button
              </CMSButton>
            </div>
          </CMSCard>
        </div>
      </div>

      {/* ------------------------------------------------------- */}
      {/* SAVE BUTTON */}
      {/* ------------------------------------------------------- */}
      <div style={{ display: "flex", justifyContent: "center" }}>
        <CMSButton onClick={handleSave} disabled={saving || uploading}>
          {saving || uploading ? "Saving…" : "Save Changes"}
        </CMSButton>
      </div>
    </div>
  );
}
