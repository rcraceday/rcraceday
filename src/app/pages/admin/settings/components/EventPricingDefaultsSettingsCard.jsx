import { useEffect, useState } from "react";
import { supabase } from "@/supabaseClient";
import CMSCard from "@cms/CMSCard";
import CMSSelect from "@cms/CMSSelect";
import CMSButton from "@cms/CMSButton";
import { cmsLayout } from "@cms/layout";
import EventPricingCard from "@app/pages/admin/events/eventsedit/components/EventPricingCard";
import { useTranslation } from "@/app/i18n/I18nContext";
import {
  emptyEventDefaults,
  getTrackPricingDefaults,
  mergeTrackPricingDefaults,
  normalizeEventDefaults,
  normalizeEventPricing,
} from "@app/pages/admin/events/eventDefaults";

const bannerStyle = (kind) => ({
  padding: "12px 16px",
  borderRadius: "6px",
  backgroundColor: kind === "error" ? "#FEE2E2" : "#DCFCE7",
  color: kind === "error" ? "#991B1B" : "#166534",
  fontSize: "14px",
});

const missingDefaultsMessage =
  "Event type defaults column is missing. Run scripts/add-event-type-defaults.sql in Supabase.";

export default function EventPricingDefaultsSettingsCard({ club }) {
  const { t } = useTranslation();
  const [eventTypes, setEventTypes] = useState([]);
  const [tracks, setTracks] = useState([]);
  const [trackClasses, setTrackClasses] = useState([]);
  const [selectedTypeId, setSelectedTypeId] = useState("");
  const [selectedTrackId, setSelectedTrackId] = useState("");
  const [pricing, setPricing] = useState(
    () => normalizeEventDefaults({ pricing: emptyEventDefaults.pricing }).pricing
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!club?.id) return;

    let mounted = true;

    async function load() {
      setLoading(true);
      setError(null);

      const [
        { data: types, error: typesError },
        { data: trackRows, error: trackError },
      ] = await Promise.all([
        supabase
          .from("club_event_types")
          .select("*, defaults")
          .eq("club_id", club.id)
          .order("sort_order", { ascending: true }),
        supabase
          .from("club_tracks")
          .select("*")
          .eq("club_id", club.id)
          .order("name", { ascending: true }),
      ]);

      if (!mounted) return;

      if (typesError || trackError) {
        setError(
          typesError?.message?.includes("defaults")
            ? missingDefaultsMessage
            : "Failed to load event types or tracks."
        );
        setLoading(false);
        return;
      }

      const nextTypes = types || [];
      const nextTracks = trackRows || [];
      setEventTypes(nextTypes);
      setTracks(nextTracks);

      const typeId = nextTypes[0]?.id || "";
      const trackId = nextTracks[0]?.id || "";
      setSelectedTypeId(typeId);
      setSelectedTrackId(trackId);

      if (nextTypes[0] && trackId) {
        setPricing(getTrackPricingDefaults(nextTypes[0], trackId));
      }

      setLoading(false);
    }

    load();

    return () => {
      mounted = false;
    };
  }, [club?.id]);

  useEffect(() => {
    if (!selectedTrackId) {
      setTrackClasses([]);
      return;
    }

    let mounted = true;

    async function loadTrackClasses() {
      const { data } = await supabase
        .from("club_track_classes")
        .select(
          `
          class_id,
          club_classes (
            id,
            name,
            description,
            order_index
          )
        `
        )
        .eq("track_id", selectedTrackId)
        .order("order_index", { foreignTable: "club_classes" });

      if (!mounted) return;

      setTrackClasses((data || []).map((row) => row.club_classes).filter(Boolean));
    }

    loadTrackClasses();

    return () => {
      mounted = false;
    };
  }, [selectedTrackId]);

  const selectedType = eventTypes.find((row) => row.id === selectedTypeId);

  const loadCombo = (typeId, trackId) => {
    const nextType = eventTypes.find((row) => row.id === typeId);
    setPricing(getTrackPricingDefaults(nextType, trackId));
    setStatus(null);
    setError(null);
  };

  const handleTypeChange = (typeId) => {
    setSelectedTypeId(typeId);
    loadCombo(typeId, selectedTrackId);
  };

  const handleTrackChange = (trackId) => {
    setSelectedTrackId(trackId);
    loadCombo(selectedTypeId, trackId);
  };

  const handlePricingChange = (field, value) => {
    if (field !== "pricing") return;
    setPricing(normalizeEventPricing(value));
    setStatus(null);
  };

  const handleSave = async () => {
    if (!selectedTypeId || !selectedTrackId || saving) return;

    setSaving(true);
    setError(null);
    setStatus(null);

    const payload = mergeTrackPricingDefaults(
      selectedType?.defaults,
      selectedTrackId,
      pricing
    );

    const { data: saved, error: saveError } = await supabase
      .from("club_event_types")
      .update({ defaults: payload })
      .eq("id", selectedTypeId)
      .eq("club_id", club.id)
      .select("id, defaults")
      .maybeSingle();

    setSaving(false);

    if (saveError) {
      setError(
        saveError.message?.includes("defaults")
          ? missingDefaultsMessage
          : saveError.message || "Failed to save pricing defaults."
      );
      return;
    }

    if (!saved) {
      setError(
        "Could not update event type defaults (no row changed). You need Settings or Events admin permission for this club. If RLS was never patched, run scripts/fix-club-event-types-update-rls.sql in Supabase."
      );
      return;
    }

    const savedDefaults = saved.defaults || payload;

    setEventTypes((prev) =>
      prev.map((row) =>
        row.id === selectedTypeId ? { ...row, defaults: savedDefaults } : row
      )
    );
    setPricing(
      getTrackPricingDefaults({ defaults: savedDefaults }, selectedTrackId)
    );
    setStatus(t("admin.settings.eventPricingDefaultsSaved"));
  };

  if (loading) {
    return (
      <CMSCard>
        <div style={{ padding: "8px 0", color: "#6B7280" }}>
          {t("admin.settings.eventPricingDefaultsLoading")}
        </div>
      </CMSCard>
    );
  }

  if (!eventTypes.length) {
    return (
      <CMSCard>
        <div style={{ color: "#6B7280", fontSize: "14px" }}>
          {t("admin.settings.eventPricingDefaultsNoTypes")}
        </div>
      </CMSCard>
    );
  }

  if (!tracks.length) {
    return (
      <CMSCard>
        <div style={{ color: "#6B7280", fontSize: "14px" }}>
          {t("admin.settings.eventPricingDefaultsNoTracks")}
        </div>
      </CMSCard>
    );
  }

  const eventForCard = {
    pricing,
    available_classes: trackClasses,
    is_multi_day: false,
    days: [],
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: cmsLayout.spacing.xl }}>
      {error && <div style={bannerStyle("error")}>{error}</div>}
      {status && <div style={bannerStyle("success")}>{status}</div>}

      <CMSCard titleKey="admin.events.typeAndTrack">
        <CMSSelect
          labelKey="cms.eventType"
          value={selectedTypeId}
          onChange={handleTypeChange}
          options={eventTypes.map((row) => ({
            label: row.label || row.name || row.value,
            value: row.id,
          }))}
          placeholder="Select event type…"
          sortOptions={false}
        />

        <CMSSelect
          labelKey="cms.track"
          value={selectedTrackId}
          onChange={handleTrackChange}
          options={tracks.map((row) => ({
            label: row.name,
            value: row.id,
          }))}
          placeholder="Select track…"
          sortOptions={false}
        />

        <div style={{ fontSize: "13px", color: "#6B7280" }}>
          {t("admin.settings.eventPricingDefaultsComboHint")}
        </div>
      </CMSCard>

      <EventPricingCard event={eventForCard} onChange={handlePricingChange} />

      <div style={{ display: "flex", justifyContent: "center" }}>
        <CMSButton
          onClick={handleSave}
          disabled={saving || !selectedTypeId || !selectedTrackId}
        >
          {saving
            ? t("admin.settings.eventPricingDefaultsSaving")
            : t("admin.settings.eventPricingDefaultsSave")}
        </CMSButton>
      </div>
    </div>
  );
}