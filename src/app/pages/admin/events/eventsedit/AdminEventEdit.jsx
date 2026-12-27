// src/app/pages/admin/events/eventsedit/AdminEventEdit.jsx
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/supabaseClient";

import CMSCard from "@cms/CMSCard";
import CMSToggle from "@cms/CMSToggle";
import CMSButton from "@cms/CMSButton";

import EventBasicsCard from "./components/EventBasicsCard";
import EventTimingCard from "./components/EventTimingCard";
import EventNominationsCard from "./components/EventNominationsCard";
import EventPricingCard from "./components/EventPricingCard";
import ClassesCard from "./components/ClassesCard";
import SaveActions from "./components/SaveActions";

import EventMerchandiseCard from "./components/EventMerchandiseCard";
import EventClassAddOnsCard from "./components/EventClassAddOnsCard";
import EventRequirementsCard from "./components/EventRequirementsCard";
import EventShareLinkActions from "./components/EventShareLinkActions";

import EventPreviewModal from "./components/EventPreviewModal";

import { cmsStyles } from "@cms/styles";
import { isRichTextEmpty, richTextToPlainText } from "@/app/lib/richText";
import { triggerNominationsOpenProcessing } from "@/app/lib/userNotifications";
import { formatEdgeFunctionInvokeError } from "@/app/lib/edgeFunctionErrors";
import { useAuth } from "@/app/providers/AuthProvider";
import { useClub } from "@/app/providers/ClubProvider";
import {
  cancelClubEvent,
  getCancellationPolicy,
  isEventCancelled,
  reinstateClubEvent,
} from "@/app/lib/eventCancellation";
import {
  applyEventTypeDefaults,
  applyNominationsFromTypeDefaults,
  dayDiffBetweenDates,
  emptyEventDefaults,
  findEventType,
  getEventAnchorDate,
  nominationsNeedAutofill,
  normalizeDayRecord,
  normalizeEventPricing,
  shiftEventNominationDates,
} from "@app/pages/admin/events/eventDefaults";
import { useTranslation } from "@/app/i18n/I18nContext";
import {
  datetimeLocalToIso,
  isoToDatetimeLocal,
  mergeNominationFieldsFromDom,
} from "@/app/lib/eventDatetime";
import { loadTrackAvailableClasses } from "@/app/lib/clubTrackClasses";
import { clubAssetPreviewUrl } from "@/app/lib/clubAssetStorage";
import { normalizeEventLogoForSave } from "@/app/pages/events/events-sections/eventLogo";
import {
  normalizeExternalEventUrl,
} from "@/app/pages/events/events-sections/helpers";

const EVENT_EDIT_SELECT =
  "*, pricing, late_entries_enabled, late_fee_activation, late_entries_close";

function flushFocusedFieldValue() {
  const el = document.activeElement;
  if (
    el &&
    (el.tagName === "INPUT" || el.tagName === "TEXTAREA") &&
    typeof el.blur === "function"
  ) {
    el.blur();
  }
}

function waitForInputCommit() {
  flushFocusedFieldValue();
  return new Promise((resolve) => {
    setTimeout(() => setTimeout(resolve, 0), 0);
  });
}

const initialEventState = {
  id: null,
  club_id: null,
  club_slug: null,
  name: "",
  description: "",
  event_type: "",
  event_date: "",
  is_multi_day: false,
  days: [],
  track: null,
  logourl: undefined,
  logo_file: null,
  classes: [],
  classes_by_day: [],
  class_entry_limits: {},
  class_minimum_entries: null,
  class_minimum_livetime_when_unmet: false,
  class_limit: 3,
  class_limit_per_day: null,
  class_limit_scope: "per_event",
  preference_enabled: true,
  nominations_open: "",
  nominations_close: "",
  nominations_customized: false,
  notify_nominations_open: false,
  notify_nominations_reminder: false,
  nominations_reminder_at: "",
  nominations_reminder_message: "",
  member_price: "",
  non_member_price: "",
  junior_price: "",
  is_published: true,
  is_calendar_poster: false,
  external_event_url: "",
  is_cancelled: false,
  cancelled_at: null,
  created_at: null,

  merchandise: [],
  class_add_ons: [],
  club_requirements: [],

  available_classes: [],
  pricing: normalizeEventPricing(emptyEventDefaults.pricing),
};

export default function AdminEventEdit() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { clubSlug, id } = useParams();
  const { user } = useAuth();
  const { club } = useClub();
  const isNew = !id || id === "new";

  const [eventData, setEventData] = useState(initialEventState);
  const [eventTypes, setEventTypes] = useState([]);
  const [tracks, setTracks] = useState([]);
  const [trackClassCache, setTrackClassCache] = useState({});
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const [publishPromptOpen, setPublishPromptOpen] = useState(false);
  const [sendingOpenNotifications, setSendingOpenNotifications] = useState(false);
  const [sendingReminderNotifications, setSendingReminderNotifications] = useState(false);
  const [sendNotice, setSendNotice] = useState(null);
  const eventDataRef = useRef(eventData);
  const appliedDefaultsKeyRef = useRef(null);

  useEffect(() => {
    eventDataRef.current = eventData;
  }, [eventData]);

  const applyNewEventTypeDefaults = (prev, typeValue, trackId) => {
    const typeRow = findEventType(eventTypes, typeValue);
    if (!typeRow || !trackId) return prev;
    appliedDefaultsKeyRef.current = `${typeValue}:${trackId}`;
    return {
      ...applyEventTypeDefaults(
        { ...prev, event_type: typeValue, track: trackId },
        typeRow,
        trackId
      ),
      nominations_customized: prev.nominations_customized,
    };
  };

  // LOAD CLUB FOR NEW EVENT
  useEffect(() => {
    if (!isNew) return;

    async function loadClub() {
      try {
        const { data } = await supabase
          .from("clubs")
          .select("id")
          .eq("slug", clubSlug)
          .maybeSingle();

        if (data) {
          setEventData((prev) => ({
            ...prev,
            club_id: data.id,
            club_slug: clubSlug,
          }));
        }
      } catch {}
    }

    loadClub();
  }, [isNew, clubSlug]);

  // LOAD EVENT FOR EDITING
  useEffect(() => {
    if (isNew) return;

    async function loadEvent() {
      setLoading(true);
      setError(null);

      try {
        const { data, error } = await supabase
          .from("events")
          .select(EVENT_EDIT_SELECT)
          .eq("id", id)
          .maybeSingle();

        if (error || !data) {
          setError("Failed to load event.");
          setLoading(false);
          return;
        }

const normalizedDays = Array.isArray(data.days)
  ? data.days.map((d) =>
      typeof d === "string"
        ? {
            date: d,
            label: "",
            gates_open_at: "",
            practice_at: "",
            drivers_brief_at: "",
            race_start_at: "",
            is_practice: false,
          }
        : {
            date: d.date || "",
            label: d.label || "",
            gates_open_at: d.gates_open_at || "",
            practice_at: d.practice_at || "",
            drivers_brief_at: d.drivers_brief_at || "",
            race_start_at: d.race_start_at || "",
            is_practice: !!d.is_practice,
          }
    )
  : [];

        const normalizedClassesByDay = Array.isArray(data.classes_by_day)
          ? data.classes_by_day.map((entry, index) => ({
              ...entry,
              classes: Array.isArray(entry?.classes) ? entry.classes : [],
              is_practice: !!(
                entry?.is_practice ?? normalizedDays[index]?.is_practice
              ),
            }))
          : [];

        setEventData({
          ...initialEventState,
          ...data,
          logourl: normalizeEventLogoForSave(data.logourl),
          logo_preview_url: normalizeEventLogoForSave(data.logourl)
            ? clubAssetPreviewUrl(supabase, data.logourl)
            : null,
          club_slug: clubSlug,
          nominations_open: isoToDatetimeLocal(data.nominations_open),
          nominations_close: isoToDatetimeLocal(data.nominations_close),
          late_entries_enabled: !!data.late_entries_enabled,
          notify_nominations_open: !!data.notify_nominations_open,
          notify_nominations_reminder: !!data.notify_nominations_reminder,
          nominations_reminder_at: isoToDatetimeLocal(data.nominations_reminder_at),
          nominations_reminder_message: data.nominations_reminder_message || "",
          nominations_customized: !!(data.nominations_open || data.nominations_close),
          late_fee_activation: isoToDatetimeLocal(data.late_fee_activation),
          late_entries_close: isoToDatetimeLocal(data.late_entries_close),
          days: normalizedDays,
          classes_by_day: normalizedClassesByDay,
          merchandise: Array.isArray(data.merchandise)
            ? data.merchandise
            : [],
          class_add_ons: Array.isArray(data.class_add_ons)
            ? data.class_add_ons
            : [],
          club_requirements: Array.isArray(data.club_requirements)
            ? data.club_requirements
            : [],
          classes: Array.isArray(data.classes) ? data.classes : [],
          class_entry_limits:
            data.class_entry_limits && typeof data.class_entry_limits === "object"
              ? data.class_entry_limits
              : {},
          is_multi_day: !!data.is_multi_day,
          is_calendar_poster: !!data.is_calendar_poster,
          external_event_url: data.external_event_url || "",
          class_limit_scope:
            data.class_limit_scope === "per_day" ? "per_day" : "per_event",
          class_limit:
            !!data.is_multi_day && data.class_limit_scope === "per_day"
              ? null
              : data.class_limit,
          class_limit_per_day:
            data.class_limit_per_day != null && data.class_limit_per_day !== ""
              ? Number(data.class_limit_per_day)
              : !!data.is_multi_day && data.class_limit_scope === "per_day"
                ? data.class_limit ?? 3
                : null,
          available_classes: [],
          pricing: normalizeEventPricing(data.pricing),
        });

        setLoading(false);
      } catch {
        setError("Failed to load event.");
        setLoading(false);
      }
    }

    loadEvent();
  }, [id, isNew]);

  // LOAD EVENT TYPES
  useEffect(() => {
    if (!eventData.club_id) return;

    async function loadEventTypes() {
      try {
        const { data } = await supabase
          .from("club_event_types")
          .select("*, defaults")
          .eq("club_id", eventData.club_id)
          .order("sort_order", { ascending: true });

        if (data) setEventTypes(data);
      } catch {}
    }

    loadEventTypes();
  }, [eventData.club_id]);

  useEffect(() => {
    if (!eventTypes.length) return;

    setEventData((prev) => {
      if (!prev.event_type || !prev.track || !getEventAnchorDate(prev)) return prev;
      if (prev.nominations_customized) return prev;
      if (!isNew && (prev.nominations_open || prev.nominations_close)) return prev;
      if (!nominationsNeedAutofill(prev)) return prev;

      const next = applyNominationsFromTypeDefaults(prev, eventTypes, { overwrite: true });
      if (
        next.nominations_open === prev.nominations_open &&
        next.nominations_close === prev.nominations_close &&
        next.late_fee_activation === prev.late_fee_activation &&
        next.late_entries_close === prev.late_entries_close &&
        next.late_entries_enabled === prev.late_entries_enabled
      ) {
        return prev;
      }
      return next;
    });
  }, [eventTypes, isNew]);

  // New event: type + track can be set before club_event_types finishes loading.
  useEffect(() => {
    if (!isNew || !eventTypes.length) return;

    setEventData((prev) => {
      if (!prev.event_type || !prev.track) return prev;
      const key = `${prev.event_type}:${prev.track}`;
      if (appliedDefaultsKeyRef.current === key) return prev;
      return applyNewEventTypeDefaults(prev, prev.event_type, prev.track);
    });
  }, [eventTypes, isNew]);

  // LOAD TRACKS
  useEffect(() => {
    if (!eventData.club_id) return;

    async function loadTracks() {
      try {
        const { data } = await supabase
          .from("club_tracks")
          .select("*")
          .eq("club_id", eventData.club_id)
          .order("name", { ascending: true });

        if (data) setTracks(data);
      } catch {}
    }

    loadTracks();
  }, [eventData.club_id]);

  // LOAD CLASSES FOR TRACK
  const loadClassesForTrack = async (trackId) => {
    if (!trackId) return [];

    const cached = trackClassCache[trackId];
    if (cached?.version === "v3") return cached.classes;

    const clubId = eventDataRef.current?.club_id || club?.id;
    const classes = await loadTrackAvailableClasses(supabase, { trackId, clubId });

    setTrackClassCache((prev) => ({
      ...prev,
      [trackId]: { version: "v3", classes },
    }));

    return classes;
  };

  // AUTO-SET TRACK IF ONLY ONE EXISTS
  useEffect(() => {
    if (eventData.is_calendar_poster) return;
    if (tracks.length !== 1 || eventData.track != null) return;

    const trackId = tracks[0].id;
    setEventData((prev) => {
      const next = { ...prev, track: trackId };
      if (!isNew || !prev.event_type) return next;
      return applyNewEventTypeDefaults(next, prev.event_type, trackId);
    });
  }, [tracks, eventData.track, eventData.is_calendar_poster, isNew, eventTypes]);

  // LOAD AVAILABLE CLASSES WHEN TRACK CHANGES
  useEffect(() => {
    const trackId = eventData.track;
    if (!trackId) {
      setEventData((prev) => ({ ...prev, available_classes: [] }));
      return;
    }

    let mounted = true;
    (async () => {
      const classes = await loadClassesForTrack(trackId);
      if (!mounted) return;

      setEventData((prev) => ({
        ...prev,
        available_classes: classes,
      }));
    })();

    return () => {
      mounted = false;
    };
  }, [eventData.track, eventData.club_id, club?.id]);

  // FIELD CHANGE HANDLER
  const nominationScheduleFields = new Set([
    "nominations_open",
    "nominations_close",
    "late_fee_activation",
    "late_entries_close",
    "late_entries_enabled",
  ]);

  const handleLogoChange = (logourl, logo_preview_url) => {
    setEventData((prev) => ({
      ...prev,
      logourl: normalizeEventLogoForSave(logourl),
      logo_preview_url: logo_preview_url || null,
    }));
  };

  const handleFieldChange = (field, value) => {
    setEventData((prev) => {
      let next = { ...prev, [field]: value };

      if (field === "logourl") {
        next.logourl = normalizeEventLogoForSave(value);
      }

      if (field === "pricing") {
        next.pricing = normalizeEventPricing(value);
      }

      if (nominationScheduleFields.has(field)) {
        next.nominations_customized = true;
        eventDataRef.current = next;
      }

      if (field === "event_date" && !prev.is_multi_day) {
        const dayDelta = dayDiffBetweenDates(prev.event_date, value);
        if (Array.isArray(prev.days) && prev.days.length > 0) {
          const days = [...prev.days];
          days[0] = { ...days[0], date: value };
          next.days = days;
        }
        if (nominationsNeedAutofill(prev)) {
          next = applyNominationsFromTypeDefaults(next, eventTypes, { overwrite: true });
        } else if (dayDelta !== 0) {
          next = shiftEventNominationDates(next, dayDelta);
        }
      }

      if (field === "days" && prev.is_multi_day && nominationsNeedAutofill(prev)) {
        next = applyNominationsFromTypeDefaults(next, eventTypes, { overwrite: true });
      }

      if (
        nominationsNeedAutofill(prev) &&
        (field === "event_type" || field === "track")
      ) {
        next = applyNominationsFromTypeDefaults(next, eventTypes, { overwrite: true });
      }

      if (!isNew || (field !== "event_type" && field !== "track")) {
        return next;
      }

      const typeValue = field === "event_type" ? value : next.event_type;
      const trackId = field === "track" ? value : next.track;

      return applyNewEventTypeDefaults(next, typeValue, trackId);
    });
  };

  // CLASSES CHANGE HANDLER
  const handleClassesChange = (classesByDay) => {
    setEventData((prev) => {
      const next = {
        ...prev,
        classes_by_day: classesByDay,
      };
      if (!prev.is_multi_day) {
        const dayClasses = Array.isArray(classesByDay?.[0]?.classes)
          ? classesByDay[0].classes
          : [];
        next.classes = dayClasses;
      }
      return next;
    });
  };

  const formatDeleteError = (error) => {
    const message = String(error?.message || "").trim();
    const code = String(error?.code || "").trim();
    if (!message) return t("cms.deleteEventFailed");
    if (code === "42501") {
      return `${t("cms.deleteEventFailed")} ${t("cms.deleteEventNoPermission")}`;
    }
    return `${t("cms.deleteEventFailed")} ${message}`;
  };

  // DELETE HANDLER
  const handleDelete = async () => {
    if (isNew) return;

    const confirmed = window.confirm(t("cms.deleteEventConfirm"));
    if (!confirmed) return;

    setSaving(true);
    setError(null);

    const clubId = eventData?.club_id;

    try {
      const { error: nominationsError } = await supabase
        .from("nominations")
        .delete()
        .eq("event_id", id);

      if (nominationsError) {
        setError(formatDeleteError(nominationsError));
        setSaving(false);
        return;
      }

      const { error: resultsError } = await supabase
        .from("event_results")
        .delete()
        .eq("event_id", id);

      if (resultsError) {
        setError(formatDeleteError(resultsError));
        setSaving(false);
        return;
      }

      let eventDelete = supabase.from("events").delete().eq("id", id);
      if (clubId) {
        eventDelete = eventDelete.eq("club_id", clubId);
      }

      const { data: deletedRows, error: eventError } = await eventDelete.select("id");

      if (eventError) {
        setError(formatDeleteError(eventError));
        setSaving(false);
        return;
      }

      if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
        setError(formatDeleteError({ message: t("cms.deleteEventNoPermission"), code: "42501" }));
        setSaving(false);
        return;
      }

      setSaving(false);
      navigate(`/${clubSlug}/app/admin/events`);
    } catch (err) {
      setError(formatDeleteError(err));
      setSaving(false);
    }
  };

  // CANCEL HANDLER (leave editor)
  const handleCancel = () => {
    navigate(`/${clubSlug}/app/admin/events`);
  };

  const handleCancelEvent = async () => {
    if (isNew || !id) return;
    if (isEventCancelled(eventData)) {
      setError(t("cms.cancelEventAlready"));
      return;
    }

    const policy = getCancellationPolicy(club);
    const confirmed = window.confirm(
      policy.refundRequestUntilNextMeeting
        ? t("cms.cancelEventConfirmRefund", {
            months: policy.creditExpiryMonths || 6,
          })
        : t("cms.cancelEventConfirm")
    );
    if (!confirmed) return;

    setSaving(true);
    setError(null);
    setSendNotice(null);

    const result = await cancelClubEvent({
      supabase,
      event: eventData,
      club: club || { id: eventData.club_id, slug: clubSlug },
      clubSlug,
      senderUserId: user?.id,
    });

    if (result.error) {
      setError(result.error.message || t("cms.cancelEventFailed"));
      setSaving(false);
      return;
    }

    setEventData((prev) => ({
      ...prev,
      is_cancelled: true,
      cancelled_at: new Date().toISOString(),
      cancelled_by: user?.id || null,
    }));
    setSendNotice(
      t("cms.cancelEventDone", {
        credited: result.creditedHouseholds || 0,
        notified: result.notifiedHouseholds || 0,
      })
    );
    setSaving(false);
  };

  const handleReinstateEvent = async () => {
    if (isNew || !id) return;
    if (!isEventCancelled(eventData)) {
      setError(t("cms.reinstateEventNotCancelled"));
      return;
    }

    const eventName = richTextToPlainText(eventData.name) || t("admin.nominations.eventFallback");
    const confirmed = window.confirm(
      t("cms.reinstateEventConfirm", { eventName })
    );
    if (!confirmed) return;

    setSaving(true);
    setError(null);
    setSendNotice(null);

    const result = await reinstateClubEvent({
      supabase,
      event: eventData,
      club: club || { id: eventData.club_id, slug: clubSlug },
      clubSlug,
      senderUserId: user?.id,
    });

    if (result.error) {
      if (result.error.code === "CREDIT_SPENT") {
        setError(t("cms.reinstateEventCreditSpent"));
      } else {
        setError(result.error.message || t("cms.reinstateEventFailed"));
      }
      setSaving(false);
      return;
    }

    setEventData((prev) => ({
      ...prev,
      is_cancelled: false,
      cancelled_at: null,
      cancelled_by: null,
    }));
    setSendNotice(
      t("cms.reinstateEventDone", {
        reversed: result.reversedHouseholds || 0,
        notified: result.notifiedHouseholds || 0,
      })
    );
    setSaving(false);
  };

  // SAVE HANDLER
  const normalizeDate = (v) => {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) return v.toISOString();
    const s = String(v).trim();
    if (s === "") return null;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
      return datetimeLocalToIso(s);
    }
    return s;
  };

  const requestSave = async () => {
    if (saving) return;
    await waitForInputCommit();
    if (!eventDataRef.current.is_published) {
      setPublishPromptOpen(true);
      return;
    }
    handleSave(true);
  };

  function applyNotificationSummary(data, emptyLabel) {
    const row = Array.isArray(data?.summary)
      ? data.summary.find((item) => item?.inApp != null) || data.summary[0]
      : null;
    if (!row) {
      setSendNotice(emptyLabel);
      return;
    }
    const bits = `In-app: ${row.inApp}. Email: ${row.email}. Push: ${row.push}.`;
    if (row.push === 0) {
      setSendNotice(
        `${bits} No devices are registered for lock-screen alerts yet. Phone Settings → Apps → RaceDay (or RCRaceday) is not enough. Each member must open the RCRaceday app, go to Settings, tap Enable push on this device, and Allow. Then send again.${row.pushNote ? ` (${row.pushNote})` : ""}`
      );
    } else {
      setSendNotice(bits);
    }
  }

  async function runNominationsOpenNotifications(eventId, { force = false } = {}) {
    if (!eventId) return null;
    setSendingOpenNotifications(true);
    setSendNotice(null);
    try {
      const { data, error: fnError } = await triggerNominationsOpenProcessing(
        supabase,
        eventId,
        { force }
      );
      if (fnError) {
        setError(
          formatEdgeFunctionInvokeError(fnError, "process-nominations-open") ||
            "Could not run nominations-open notifications. Check Edge Function logs."
        );
        return null;
      }
      if (data?.error) {
        setError(String(data.error));
        return null;
      }
      applyNotificationSummary(data);
      return data;
    } finally {
      setSendingOpenNotifications(false);
    }
  }

  async function runNominationsReminderNotifications(eventId, { force = false } = {}) {
    if (!eventId) return null;
    setSendingReminderNotifications(true);
    setSendNotice(null);
    try {
      const { data, error: fnError } = await triggerNominationsOpenProcessing(
        supabase,
        eventId,
        { force, type: "nominations_reminder" }
      );
      if (fnError) {
        setError(
          formatEdgeFunctionInvokeError(fnError, "process-nominations-open") ||
            "Could not run nomination reminder notifications. Check Edge Function logs."
        );
        return null;
      }
      if (data?.error) {
        setError(String(data.error));
        return null;
      }
      applyNotificationSummary(data, "No un-nominated members to remind.");
      return data;
    } finally {
      setSendingReminderNotifications(false);
    }
  }

  const handleSendOpenNotificationsNow = async () => {
    if (isNew || !id) {
      setError("Save the event first, then send notifications.");
      return;
    }
    setError(null);
    await runNominationsOpenNotifications(id, { force: true });
  };

  const handleSendReminderNotificationsNow = async () => {
    if (isNew || !id) {
      setError("Save the event first, then send the reminder.");
      return;
    }
    setError(null);
    await runNominationsReminderNotifications(id, { force: true });
  };

  const handleSave = async (
    isPublished = eventDataRef.current.is_published,
    { navigateAfter = true } = {}
  ) => {
    if (saving) return false;
    await waitForInputCommit();
    const snapshot = mergeNominationFieldsFromDom(eventDataRef.current);
    eventDataRef.current = snapshot;
    setPublishPromptOpen(false);
    setSaving(true);
    setError(null);

    console.log("DEBUG classes_by_day:", snapshot.classes_by_day);

    const err = validateEvent(snapshot);
    if (err) {
      setError(err);
      setSaving(false);
      return false;
    }

    const finalLogoUrl = normalizeEventLogoForSave(snapshot.logourl);

// Normalize days
const normalizedDays = (snapshot.days || []).map((d, index) => ({
  date: normalizeDate(d?.date),
  label: d?.label ?? "",
  gates_open_at: d?.gates_open_at ?? "",
  practice_at: d?.practice_at ?? "",
  drivers_brief_at: d?.drivers_brief_at ?? "",
  race_start_at: d?.race_start_at ?? "",
  is_practice: !!(
    d?.is_practice ?? snapshot.classes_by_day?.[index]?.is_practice
  ),
}));

// FIX: classes_by_day must match normalizedDays
const normalizedClassesByDay = normalizedDays.map((d, index) => ({
  date: d.date,
  label: d.label,
  classes: Array.isArray(snapshot.classes_by_day?.[index]?.classes)
    ? snapshot.classes_by_day[index].classes
    : [],
  is_practice: !!(
    snapshot.classes_by_day?.[index]?.is_practice ?? d.is_practice
  ),
}));

const payload = {
  club_id: snapshot.club_id ?? null,
  name: snapshot.name ?? "",
  description: snapshot.description ?? null,
  event_type: snapshot.event_type ?? null,
  track: snapshot.is_calendar_poster ? null : snapshot.track ?? null,
  logourl: finalLogoUrl,
  is_multi_day: !!snapshot.is_multi_day,
  event_date: snapshot.is_multi_day
    ? null
    : normalizeDate(snapshot.event_date || snapshot.days?.[0]?.date),
  days: normalizedDays,
  nominations_open: normalizeDate(snapshot.nominations_open),
  nominations_close: normalizeDate(snapshot.nominations_close),
  late_entries_enabled: !!snapshot.late_entries_enabled,
  notify_nominations_open: !!snapshot.notify_nominations_open,
  notify_nominations_reminder: !!snapshot.notify_nominations_reminder,
  nominations_reminder_at: snapshot.notify_nominations_reminder
    ? normalizeDate(snapshot.nominations_reminder_at)
    : null,
  nominations_reminder_message: snapshot.notify_nominations_reminder
    ? String(snapshot.nominations_reminder_message || "").trim().slice(0, 160)
    : null,
  late_fee_activation: normalizeDate(snapshot.late_fee_activation),
  late_entries_close: normalizeDate(snapshot.late_entries_close),

  classes_by_day: normalizedClassesByDay,
  classes: snapshot.is_multi_day
    ? []
    : normalizedClassesByDay[0]?.classes ?? snapshot.classes ?? [],
  class_entry_limits: snapshot.class_entry_limits ?? {},
  class_minimum_entries:
    snapshot.class_minimum_entries == null || snapshot.class_minimum_entries === ""
      ? null
      : Number(snapshot.class_minimum_entries),
  class_minimum_livetime_when_unmet: !!snapshot.class_minimum_livetime_when_unmet,
  merchandise: snapshot.merchandise ?? [],
  class_add_ons: snapshot.class_add_ons ?? [],
  club_requirements: snapshot.club_requirements ?? [],

  // ⭐ THIS WAS MISSING
  pricing: snapshot.pricing ?? {},

  is_published: !!isPublished,
  is_calendar_poster: !!snapshot.is_calendar_poster,
  external_event_url: snapshot.is_calendar_poster
    ? normalizeExternalEventUrl(snapshot.external_event_url)
    : null,
  class_limit:
    snapshot.class_limit == null || snapshot.class_limit === ""
      ? 3
      : Number(snapshot.class_limit),
  class_limit_per_day: snapshot.is_multi_day
    ? snapshot.class_limit_per_day == null || snapshot.class_limit_per_day === ""
      ? null
      : snapshot.class_limit_per_day
    : null,
  class_limit_scope: snapshot.is_multi_day
    ? snapshot.class_limit_per_day != null &&
      snapshot.class_limit_per_day !== "" &&
      (snapshot.class_limit == null || snapshot.class_limit === "")
      ? "per_day"
      : "per_event"
    : "per_event",
  preference_enabled:
    typeof snapshot.preference_enabled === "boolean"
     ? snapshot.preference_enabled
      : true,
    requires_rcra_club: // <--- Add this line
    typeof snapshot.requires_rcra_club === "boolean" // <--- Add this line
     ? snapshot.requires_rcra_club // <--- Add this line
    : false, // <--- Add this line
};
    Object.keys(payload).forEach(
      (k) => payload[k] === undefined && delete payload[k]
    );

    try {
      let res;
      if (isNew) {
        res = await supabase
          .from("events")
          .insert(payload)
          .select(EVENT_EDIT_SELECT)
          .maybeSingle();
      } else {
        res = await supabase
          .from("events")
          .update(payload)
          .eq("id", id)
          .select(EVENT_EDIT_SELECT)
          .maybeSingle();
      }

      if (res.error) {
        setError(res.error.message || "Failed to save event.");
        setSaving(false);
        return false;
      }

      if (!res.data) {
        setError("Save completed but no event was returned.");
        setSaving(false);
        return false;
      }

      const nominationsOpenAt = res.data.nominations_open
        ? new Date(res.data.nominations_open)
        : null;
      if (nominationsOpenAt && nominationsOpenAt <= new Date()) {
        await runNominationsOpenNotifications(res.data.id);
      }
      const reminderAt = res.data.nominations_reminder_at
        ? new Date(res.data.nominations_reminder_at)
        : null;
      if (
        res.data.notify_nominations_reminder &&
        reminderAt &&
        reminderAt <= new Date()
      ) {
        await runNominationsReminderNotifications(res.data.id);
      }

      setEventData((prev) => ({
        ...prev,
        ...res.data,
        logourl: normalizeEventLogoForSave(res.data.logourl),
        logo_preview_url: normalizeEventLogoForSave(res.data.logourl)
          ? clubAssetPreviewUrl(supabase, res.data.logourl)
          : null,
        club_slug: clubSlug,
        nominations_open: isoToDatetimeLocal(res.data.nominations_open),
        nominations_close: isoToDatetimeLocal(res.data.nominations_close),
        late_fee_activation: isoToDatetimeLocal(res.data.late_fee_activation),
        late_entries_close: isoToDatetimeLocal(res.data.late_entries_close),
        late_entries_enabled: !!res.data.late_entries_enabled,
        notify_nominations_open: !!res.data.notify_nominations_open,
        notify_nominations_reminder: !!res.data.notify_nominations_reminder,
        nominations_reminder_at: isoToDatetimeLocal(res.data.nominations_reminder_at),
        nominations_reminder_message: res.data.nominations_reminder_message || "",
        nominations_customized:
          snapshot.nominations_customized ||
          !!(res.data.nominations_open || res.data.nominations_close),
      }));
      setSaving(false);
      if (navigateAfter) {
        navigate(`/${clubSlug}/app/admin/events`);
      }
      return true;
    } catch {
      setError("Unexpected error saving event.");
      setSaving(false);
      return false;
    }
  };

  const handlePreview = async () => {
    if (isNew || saving) return;
    const saved = await handleSave(eventDataRef.current.is_published, { navigateAfter: false });
    if (!saved) return;
    setPreviewRefreshKey(Date.now());
    setPreviewOpen(true);
  };

  // VALIDATION
  const validateEvent = (data = eventDataRef.current) => {
    if (isRichTextEmpty(data.name)) return "Event name is required.";
    if (!data.event_type) return "Event type is required.";
    if (!data.is_calendar_poster && !data.track) return "Track is required.";

    if (data.notify_nominations_reminder) {
      if (!data.nominations_reminder_at)
        return "Reminder date and time is required.";
      if (!String(data.nominations_reminder_message || "").trim())
        return "Reminder message is required.";
    }

    if (!data.is_multi_day && !data.event_date)
      return "Event date is required for single-day events.";

    if (data.is_multi_day) {
      if (!Array.isArray(data.days) || data.days.length === 0)
        return "At least one day is required.";

      for (const d of data.days) {
        if (!d.date) return "Each day must have a date.";
        if (typeof d.label !== "string") return "Day label must be a string.";
      }
    }

if (data.is_multi_day) {
  if (!Array.isArray(data.classes_by_day))
    return "classes_by_day must be an array.";

  for (const item of data.classes_by_day) {
    if (!Array.isArray(item.classes))
      return "each classes_by_day entry must contain a classes array.";
  }
}

    return null;
  };

  const posterOnly = !!eventData.is_calendar_poster;

  // RENDER
  return (
    <div style={cmsStyles.pageContainer}>
      <div style={cmsStyles.pageContent}>
        <div style={cmsStyles.sectionHeader}>
          <h1 style={cmsStyles.sectionHeaderTitle}>
            {isNew ? "Create Event" : "Edit Event"}
          </h1>
          <p style={cmsStyles.sectionHeaderSubtitle}>
            Configure event details, track, nominations, pricing, merchandise, and classes.
          </p>
        </div>

        {error && (
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "6px",
              backgroundColor: "#FEE2E2",
              color: "#991B1B",
              fontSize: "14px",
              marginBottom: "20px",
            }}
          >
            {error}
          </div>
        )}

        {isEventCancelled(eventData) && (
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "6px",
              backgroundColor: "#FEF3C7",
              color: "#92400E",
              fontSize: "14px",
              marginBottom: "20px",
            }}
          >
            {t("cms.eventCancelledBanner")}
          </div>
        )}

        {sendNotice && (
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "6px",
              backgroundColor: "#FEF3C7",
              color: "#92400E",
              fontSize: "14px",
              marginBottom: "20px",
            }}
          >
            {sendNotice}
          </div>
        )}

        {loading ? (
          <CMSCard>
            <div style={{ padding: "16px" }}>Loading event…</div>
          </CMSCard>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <CMSCard
              title="Event Details"
              actions={
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-end",
                    gap: 12,
                  }}
                >
                  <CMSToggle
                    label="Published"
                    checked={eventData.is_published}
                    onChange={(checked) =>
                      handleFieldChange("is_published", checked)
                    }
                  />
                  {!isNew && id && !posterOnly ? (
                    <EventShareLinkActions event={eventData} compact showHelp={false} />
                  ) : null}
                </div>
              }
            >
              <EventBasicsCard
                event={eventData}
                onChange={handleFieldChange}
                onLogoChange={handleLogoChange}
                eventTypes={eventTypes}
                tracks={tracks}
              />
            </CMSCard>

            <CMSCard titleKey="admin.events.eventTiming">
              <EventTimingCard event={eventData} onChange={handleFieldChange} />
            </CMSCard>

            {!posterOnly ? (
              <CMSCard titleKey="admin.events.nominations">
                <EventNominationsCard
                  event={eventData}
                  onChange={handleFieldChange}
                  onSendOpenNotifications={handleSendOpenNotificationsNow}
                  sendingOpenNotifications={sendingOpenNotifications}
                  canSendOpenNotifications={!isNew && !!id}
                  onSendReminderNotifications={handleSendReminderNotificationsNow}
                  sendingReminderNotifications={sendingReminderNotifications}
                  canSendReminderNotifications={!isNew && !!id}
                />
              </CMSCard>
            ) : null}

            {!posterOnly ? (
              <CMSCard titleKey="admin.common.classes">
                <ClassesCard
                  event={eventData}
                  onChange={handleFieldChange}
                  onClassesChange={handleClassesChange}
                />
              </CMSCard>
            ) : null}

            {!posterOnly ? (
              <CMSCard titleKey="admin.events.pricing">
                <EventPricingCard event={eventData} onChange={handleFieldChange} />
              </CMSCard>
            ) : null}

            {!posterOnly ? (
              <CMSCard titleKey="admin.common.clubRequirements">
                <EventRequirementsCard
                  event={eventData}
                  onChange={handleFieldChange}
                />
              </CMSCard>
            ) : null}

            {!posterOnly ? (
              <CMSCard titleKey="admin.events.merchandise">
                <EventMerchandiseCard
                  event={eventData}
                  onChange={handleFieldChange}
                />
              </CMSCard>
            ) : null}

            {!posterOnly ? (
              <CMSCard titleKey="admin.events.classAddOns">
                <EventClassAddOnsCard
                  event={eventData}
                  onChange={handleFieldChange}
                  availableClasses={eventData.available_classes}
                />
              </CMSCard>
            ) : null}

            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <CMSButton
                variant="primary"
                disabled={isNew || saving}
                onClick={handlePreview}
                style={{ width: "100%", justifyContent: "center" }}
              >
                {saving ? "Saving…" : "Preview Event"}
              </CMSButton>

              <SaveActions
                isNew={isNew}
                saving={saving}
                onSave={requestSave}
                onCancel={handleCancel}
                onDelete={handleDelete}
                onCancelEvent={handleCancelEvent}
                onReinstateEvent={handleReinstateEvent}
                isCancelled={isEventCancelled(eventData)}
              />
            </div>
          </div>
        )}

        {previewOpen && !isNew && (
          <EventPreviewModal
            clubSlug={clubSlug}
            eventId={id}
            refreshKey={previewRefreshKey}
            onClose={() => setPreviewOpen(false)}
          />
        )}

        {publishPromptOpen && (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100vw",
              height: "100vh",
              background: "rgba(0,0,0,0.5)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 99999,
              padding: "20px",
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: "420px",
                background: "#FFF",
                borderRadius: "12px",
                padding: "20px",
                boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
                display: "flex",
                flexDirection: "column",
                gap: "16px",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>
                Event is not published
              </h2>
              <p style={{ margin: 0, fontSize: "14px", color: "#4B5563" }}>
                Would you like to publish the event?
              </p>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <CMSButton
                  variant="secondary"
                  onClick={async () => {
                    await waitForInputCommit();
                    handleSave(false);
                  }}
                  disabled={saving}
                >
                  No
                </CMSButton>
                <CMSButton
                  variant="primary"
                  onClick={async () => {
                    await waitForInputCommit();
                    setEventData((prev) => {
                      const next = { ...prev, is_published: true };
                      eventDataRef.current = next;
                      return next;
                    });
                    await waitForInputCommit();
                    handleSave(true);
                  }}
                  disabled={saving}
                >
                  Yes
                </CMSButton>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}