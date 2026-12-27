// src/app/pages/admin/events/eventsedit/components/EventBasicsCard.jsx
import { useEffect } from "react";
import CMSInput from "@cms/CMSInput";
import CMSSelect from "@cms/CMSSelect";
import CMSRichTextEditor from "@/components/ui/CMSRichTextEditor";
import CMSToggle from "@cms/CMSToggle";

import { AddButton, DeleteButton } from "@cms/CMSButtonSet";
import { cmsLayout } from "@cms/layout";
import LogoPicker from "../../../components/LogoPicker";
import { supabase } from "@/supabaseClient";
import {
  eventLogoPath,
  formatClubAssetStorageError,
  removeClubAssetPath,
} from "@/app/lib/clubAssetStorage";
import { clubStorageFolder } from "@/app/lib/storageLayout";
import {
  eventLogoStoragePath,
  normalizeEventLogoForSave,
} from "@/app/pages/events/events-sections/eventLogo";
import { useTranslation } from "@/app/i18n/I18nContext";


export default function EventBasicsCard({
  event,
  onChange,
  onLogoChange,
  eventTypes = [],
  tracks = [],
}) {
  const { t } = useTranslation();
  const isMulti = !!event.is_multi_day;
  const posterOnly = !!event.is_calendar_poster;

  const days = Array.isArray(event.days)
    ? event.days.map((d) => (typeof d === "string" ? { date: d, label: "" } : d))
    : [];

  useEffect(() => {
    // If there's exactly one track available and the event has no track set,
    // ensure the track is present in the form immediately.
    if (
      !posterOnly &&
      tracks.length === 1 &&
      (event.track == null || event.track === "")
    ) {
      onChange("track", tracks[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks]);

  const addDay = () => {
    onChange("days", [...days, { date: "", label: "" }]);
  };

  const updateDayDate = (i, value) => {
    const next = [...days];
    next[i].date = value;
    onChange("days", next);
  };

  const updateDayLabel = (i, value) => {
    const next = [...days];
    next[i].label = value;
    onChange("days", next);
  };

  const removeDay = (i) => {
    const next = [...days];
    next.splice(i, 1);
    onChange("days", next);
  };

  const safeDescription =
    typeof event.description === "string"
      ? event.description
      : event.description?.value ||
        event.description?.text ||
        event.description?.richText ||
        "";

  const safeName =
    typeof event.name === "string"
      ? event.name
      : event.name?.value || event.name?.text || event.name?.richText || "";

  const trackOptions = tracks.map((t) => ({
    label: t.name,
    value: t.id,
  }));

  // helper to render label text with a red asterisk when required
  const requiredLabel = (text) => (
    <span>
      {text} <span style={{ color: "#DC2626" }}>*</span>
    </span>
  );

  // Build prefix for logos so each club's logos are grouped
  const logoPrefix = event.club_slug
    ? `${clubStorageFolder(event.club_slug)}/event-logos`
    : "";

  const fetchOtherEventsUsingLogo = async (storagePath) => {
    if (!storagePath) return { data: [], error: null };

    const { data, error } = await supabase
      .from("events")
      .select("id, name, logourl")
      .not("logourl", "is", null);

    if (error) return { data: null, error };

    const others = (data || []).filter(
      (row) =>
        row.id !== event.id && eventLogoStoragePath(row.logourl) === storagePath
    );

    return { data: others, error: null };
  };

  const releaseUnusedEventLogo = async (previousRaw) => {
    const previousPath = eventLogoStoragePath(previousRaw);
    if (!previousPath) return;
    const { data: others } = await fetchOtherEventsUsingLogo(previousPath);
    if (!others?.length) {
      const { error } = await removeClubAssetPath(supabase, previousPath);
      if (error) {
        console.warn(
          "[EventBasicsCard] releaseUnusedEventLogo:",
          formatClubAssetStorageError(error)
        );
      }
    }
  };

  const applyLogoState = (filePath, publicUrl) => {
    const nextPath = normalizeEventLogoForSave(filePath);
    if (typeof onLogoChange === "function") {
      onLogoChange(nextPath, publicUrl || null);
    } else {
      onChange("logourl", nextPath);
      onChange("logo_preview_url", publicUrl || null);
    }
  };

  const handleLogoPathChange = (filePath, publicUrl) => {
    const previousPath = eventLogoStoragePath(event.logourl);
    const nextPath = normalizeEventLogoForSave(filePath);
    applyLogoState(filePath, publicUrl);
    if (previousPath && previousPath !== nextPath) {
      releaseUnusedEventLogo(previousPath);
    }
  };

  const beforeDeleteEventLogoFromStorage = async (filePath) => {
    const { data, error } = await fetchOtherEventsUsingLogo(filePath);

    if (error) {
      return { allow: false, message: "Could not check whether any events use this logo." };
    }

    if (data?.length) {
      const sample = data
        .slice(0, 3)
        .map((row) => row.name?.replace(/<[^>]+>/g, "").trim() || "Event")
        .join(", ");
      const more = data.length > 3 ? ` (+${data.length - 3} more)` : "";
      return {
        allow: false,
        message: `Other events still use this logo (${sample}${more}). Remove it from those events first.`,
      };
    }

    return { allow: true };
  };

  const resolveRemoveEventLogoConfirmation = async () => {
    const previousPath = eventLogoStoragePath(event.logourl);
    if (!previousPath) return null;

    const { data: others, error } = await fetchOtherEventsUsingLogo(previousPath);
    if (error) {
      return { error: "Could not check whether other events use this logo." };
    }

    const canDeleteFile = !others?.length;
    return {
      title: "Remove event logo?",
      message: canDeleteFile
        ? "This removes the logo from this event and deletes the file from storage. Save the event when you are finished."
        : `This removes the logo from this event only. The file stays in storage because ${others.length} other event(s) still use it.`,
      confirmLabel: canDeleteFile ? "Remove and delete file" : "Remove from event",
    };
  };

  const performRemoveEventLogo = async () => {
    const previousPath = eventLogoStoragePath(event.logourl);
    if (!previousPath) return;

    const { error } = await fetchOtherEventsUsingLogo(previousPath);
    if (error) {
      throw new Error("Could not check whether other events use this logo.");
    }

    handleLogoPathChange(null, null);
  };

  const isTitleEvent =
    ["state_titles", "national_titles"].includes(
      (event.event_type || "").toLowerCase()
    );

  useEffect(() => {
    if (isTitleEvent && !event.requires_rcra_club) {
      onChange("requires_rcra_club", true);
    }
  }, [isTitleEvent, event.requires_rcra_club, onChange]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: cmsLayout.spacing.lg,
      }}
    >
      <div>
        <label style={{ display: "block", marginBottom: 6, fontWeight: 600 }}>
          {requiredLabel(t("cms.eventName"))}
        </label>
        <CMSRichTextEditor
          value={safeName}
          onChange={(value) => onChange("name", value)}
        />
      </div>

      <CMSToggle
        labelKey="cms.multiDayEvent"
        checked={isMulti}
        onChange={(checked) => {
          onChange("is_multi_day", checked);

          const first = days[0] || {};
          const firstDate = first.date || event.event_date || "";
          const timedDay = {
            date: firstDate,
            label: first.label || "",
            gates_open_at: first.gates_open_at || "",
            practice_at: first.practice_at || "",
            drivers_brief_at: first.drivers_brief_at || "",
            race_start_at: first.race_start_at || "",
            is_practice: !!first.is_practice,
          };

          const dayRow =
            firstDate || first.gates_open_at
              ? timedDay
              : {
                  ...timedDay,
                  date: "",
                };

          if (!checked) {
            onChange("event_date", firstDate);
            onChange("days", [dayRow]);
            onChange("class_limit_scope", "per_event");
            onChange("class_limit_per_day", null);
          } else {
            onChange("days", [dayRow]);
          }
        }}
      />

      {!isMulti && (
        <CMSInput
          label={requiredLabel(t("cms.eventDate"))}
          type="date"
          value={event.event_date || ""}
          onChange={(value) => onChange("event_date", value)}
          required
        />
      )}

      {isMulti && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: cmsLayout.spacing.md,
            padding: "12px",
            border: "1px solid #E5E7EB",
            borderRadius: "8px",
            background: "#FAFAFA",
          }}
        >
          <div style={{ fontWeight: 600 }}>Event Days</div>

          {days.length === 0 && <div style={cmsLayout.muted}>No days added yet.</div>}

          {days.map((day, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: cmsLayout.spacing.md,
              }}
            >
              <CMSInput
                label={requiredLabel(t("cms.dayNDate", { n: i + 1 }))}
                type="date"
                value={day.date || ""}
                onChange={(value) => updateDayDate(i, value)}
                required
              />

              <CMSInput
                label={t("cms.dayNName", { n: i + 1 })}
                value={day.label || ""}
                onChange={(value) => updateDayLabel(i, value)}
                action={
                  <DeleteButton type="button" onClick={() => removeDay(i)}>
                    Remove
                  </DeleteButton>
                }
              />
            </div>
          ))}

          <AddButton onClick={addDay}>Add Day</AddButton>
        </div>
      )}

      <CMSSelect
        label={requiredLabel(t("cms.eventType"))}
        value={event.event_type || ""}
        onChange={(value) => onChange("event_type", value)}
        options={eventTypes.map((t) => ({
          label: t.label,
          value: t.value,
        }))}
        placeholder="Select type..."
        required
      />

      <CMSToggle
        labelKey="admin.events.calendarPosterOnly"
        checked={posterOnly}
        onChange={(checked) => onChange("is_calendar_poster", checked)}
      />
      {posterOnly ? (
        <p style={{ margin: 0, fontSize: 13, color: "#6B7280", lineHeight: 1.45 }}>
          {t("admin.events.calendarPosterHint")}
        </p>
      ) : null}
      {posterOnly ? (
        <CMSInput
          label={t("admin.events.externalEventLink")}
          type="url"
          value={event.external_event_url || ""}
          placeholder={t("admin.events.externalEventLinkPlaceholder")}
          onChange={(value) => onChange("external_event_url", value)}
        />
      ) : null}

            <CMSToggle
        labelKey="cms.requiresRcra"
        checked={!!event.requires_rcra_club}
        onChange={(checked) => onChange("requires_rcra_club", checked)}
      />


      {/* Track: always visible. If only one track, ensure it's selected and show as read-only */}
      {tracks.length === 1 ? (
        <div>
          <label style={{ display: "block", marginBottom: "6px", fontWeight: 600 }}>
            {posterOnly ? t("cms.track") : requiredLabel(t("cms.track"))}
          </label>
          <div
            style={{
              padding: "8px 12px",
              border: "1px solid #E5E7EB",
              borderRadius: "6px",
              background: "#F9FAFB",
              color: "#111827",
            }}
          >
            {trackOptions[0]?.label || "Track"}
          </div>
          {/* Hidden input to ensure form libraries/readers can see the value */}
          <input type="hidden" value={event.track || trackOptions[0]?.value || ""} />
        </div>
      ) : (
        <CMSSelect
          label={posterOnly ? t("cms.track") : requiredLabel(t("cms.track"))}
          value={event.track || ""}
          options={trackOptions}
          placeholder="Select track..."
          onChange={(value) => onChange("track", value)}
          required={!posterOnly}
        />
      )}
      
<div>
  <label style={{ display: "block", marginBottom: 6, fontWeight: 600 }}>
    Description
  </label>

  <CMSRichTextEditor
    value={safeDescription}
    onChange={(value) => onChange("description", value)}
  />
</div>

      {/* Shared LogoPicker (lists bucket files and supports upload) */}
      <div>
        <label style={{ display: "block", marginBottom: 6, fontWeight: 600 }}>Event Logo</label>
        <LogoPicker
          bucketName="club-assets"
          prefix={logoPrefix}
          value={eventLogoStoragePath(event.logourl) || ""}
          previewUrlOverride={event.logo_preview_url || null}
          useSignedUrls={false}
          buildUploadPath={
            event.club_slug && event.id
              ? (file) => eventLogoPath(event.club_slug, event.id, file)
              : null
          }
          onSelect={handleLogoPathChange}
          onUpload={handleLogoPathChange}
          resolveClearConfirmation={resolveRemoveEventLogoConfirmation}
          onClearSelection={performRemoveEventLogo}
          beforeDeleteStorageFile={beforeDeleteEventLogoFromStorage}
          previewClassName="logo-picker-preview--event"
        />
      </div>

    </div>
  );
}
