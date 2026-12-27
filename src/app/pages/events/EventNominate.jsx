import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ClipboardDocumentCheckIcon,
  ArrowLeftIcon,
  ClockIcon,
  FlagIcon,
  BanknotesIcon,
  ShoppingBagIcon,
  PlusCircleIcon,
  UserIcon,
  ChatBubbleLeftRightIcon,
} from "@heroicons/react/24/solid";
import { supabase } from "@/supabaseClient";
import DOMPurify from "dompurify";
import { richTextToPlainText } from "@/app/lib/richText";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import PageTitle from "@/components/ui/PageTitle";
import { useTranslation } from "@/app/i18n/I18nContext";
import Input from "@/components/ui/Input";
import FilterDropdown from "@/components/ui/FilterDropdown";
import TransponderCombobox from "@/components/ui/TransponderCombobox";
import Textarea from "@/components/ui/Textarea";
import { useClub } from "@/app/providers/ClubProvider";
import { useMembership } from "@/app/providers/MembershipProvider";
import { useAuth } from "@/app/providers/AuthProvider";
import { sendMemberClubMessage } from "@/app/lib/clubMessages";
import { useDrivers } from "@/app/providers/DriverProvider";
import { useUserTransponders } from "@/app/providers/UserTranspondersProvider";
import { persistDriverClassTransponder, sanitizeTransponderNumber } from "@/app/lib/userTransponders";
import EventNominateDriverGate from "@/app/pages/events/EventNominateDriverGate";
import { normalizeMembershipProductType } from "@/app/pages/profile/householdDriverLimits";
import { driverNominationBlockReason } from "@/app/lib/driverNominationValidation";
import {
  loadDriverNominationEventIds,
  loadUpcomingClubEventIds,
} from "@/app/lib/driverAccessRestriction";
import {
  juniorTagInParens,
  resolveDriverProfilePolicy,
  resolveNominationCodeOfConduct,
} from "@/app/lib/driverClubSettings";
import {
  anyOnlineCheckoutAvailable,
  getPaymentSettings,
  stripeCheckoutAvailable,
} from "@/app/lib/clubPaymentSettings";
import {
  createNominationCheckout,
  fetchNominationCheckoutStatus,
  finalizePayAtTrackCheckout,
} from "@/app/lib/nominationCheckout";
import useTheme from "@app/providers/useTheme";
import { calculateUserPricing } from "@app/pages/events/events-sections/calculatePricing";
import {
  isCalendarPosterEvent,
  isEventCancelled,
  isMajorEventType,
  resolveEventPricing,
} from "@app/pages/events/events-sections/helpers";
import {
  fetchCreditRefundSchedule,
  fetchNominationCreditBalance,
  notifyNominationCredit,
  refundWindowCopy,
} from "@/app/lib/eventCancellation";
import useRcraClubs from "@app/providers/useRcraClubs";
import SearchableClubSelect from "@components/SearchableClubSelect";
import {
  aggregateMerchEntryCounts,
  getMerchItemId,
  isMerchItemVisibleForDriver,
  numericEntryLimit,
  remainingMerchEntrySlots,
  sanitizeSelectionMerch,
} from "@app/pages/events/merchandiseEntryLimit";
import {
  flattenMultiDaySelections,
  getClassLimitNumber,
  getDayClassLimit,
  getDayClassSlots,
  getEventClassLimit,
  getAllEventAssignedClassIds,
  getEffectiveDayClassIds,
  isOpenPracticeDay,
  isPracticeDay,
  multiDayClassLimitError,
  multiDaySlotsPerDay,
  countSelectionsForDay,
  countMultiDaySelectionsForEventLimit,
  validateDriverClassSelections,
} from "@/app/lib/eventClassLimit";
import { MANUFACTURERS } from "@/data/manufacturers";
import ManufacturerSelect from "@/components/ui/ManufacturerSelect";
import {
  DriverCountryFlag,
  DriverPermanentNumber,
} from "@/app/pages/nominations/components/NominationDriverExportMeta";

const money = (value) => Number(value || 0).toLocaleString("en-AU", { style: "currency", currency: "AUD" });
const moneyAmount = (value) => Math.round(Number(value || 0) * 100) / 100;

async function insertNominationCredit(row) {
  const amount = moneyAmount(row.amount);
  if (!row.group_id || !row.club_id || !amount) return "";
  const payload = {
    group_id: row.group_id,
    club_id: row.club_id,
    amount,
    source_event_id: row.source_event_id || null,
    applied_event_id: row.applied_event_id || null,
    notes: row.notes || null,
    refund_deadline: row.refund_deadline || null,
    expires_at: row.expires_at || null,
  };
  const { error } = await supabase.from("nomination_credits").insert(payload);
  if (!error) return "";
  if (/refund_deadline|expires_at/i.test(error.message || "")) {
    const { refund_deadline: _deadline, expires_at: _expires, ...rest } = payload;
    const retry = await supabase.from("nomination_credits").insert(rest);
    if (!retry.error) return "";
    return retry.error.message || "Unable to update nomination credit.";
  }
  return error.message || "Unable to update nomination credit.";
}
const emptySelection = () => ({
  classSlots: [],
  classesByDay: {},
  racingDays: {},
  preference: "",
  preferencesByDay: {},
  merch: {},
  addons: {},
  transponders: {},
  chassisManufacturers: {},
  visibleClassSlotsByDay: {},
  visibleClassSlots: 0,
});

function nominateDraftKey(eventId, membershipId) {
  return `rcraceday:nominate-draft:${eventId}:${membershipId}`;
}

function readNominateDraft(eventId, membershipId) {
  if (!eventId || !membershipId) return null;
  try {
    const raw = sessionStorage.getItem(nominateDraftKey(eventId, membershipId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeNominateDraft(eventId, membershipId, draft) {
  if (!eventId || !membershipId) return;
  try {
    sessionStorage.setItem(nominateDraftKey(eventId, membershipId), JSON.stringify(draft));
  } catch {
    /* ignore quota / private mode */
  }
}

function clearNominateDraft(eventId, membershipId) {
  if (!eventId || !membershipId) return;
  try {
    sessionStorage.removeItem(nominateDraftKey(eventId, membershipId));
  } catch {
    /* ignore */
  }
}

function nominationSelectionSnapshot(selection) {
  if (!selection || typeof selection !== "object") return {};
  return {
    classSlots: selection.classSlots,
    classesByDay: selection.classesByDay,
    racingDays: selection.racingDays,
    preference: selection.preference,
    preferencesByDay: selection.preferencesByDay,
    merch: selection.merch,
    addons: selection.addons,
    transponders: selection.transponders,
    chassisManufacturers: selection.chassisManufacturers,
    visibleClassSlotsByDay: selection.visibleClassSlotsByDay,
    visibleClassSlots: selection.visibleClassSlots,
  };
}

function selectionFromNominationEntries(event, entries, classLimit) {
  const sorted = (entries || []).slice().sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
  const selection = emptySelection();
  if (!event?.is_multi_day) {
    const classIds = sorted.filter((entry) => !entry.is_preference).map((entry) => entry.class_id);
    const slots = [...classIds];
    while (slots.length < classLimit) slots.push("");
    selection.classSlots = slots.slice(0, classLimit);
    selection.visibleClassSlots = Math.min(classLimit, classIds.length);
    const preferenceEntry = sorted.find((entry) => entry.is_preference);
    selection.preference = preferenceEntry?.class_id || "";
    return selection;
  }
  return selection;
}

function applySavedMerchandiseToSelection(selection, merch, event) {
  if (!merch || typeof merch !== "object") return selection;
  const next = { ...selection };
  if (merch.merch && typeof merch.merch === "object") next.merch = merch.merch;
  if (merch.addons && typeof merch.addons === "object") next.addons = merch.addons;
  if (!event?.is_multi_day) return next;
  const practiceDays = merch.practice_days;
  if (!Array.isArray(practiceDays)) return next;
  next.racingDays = { ...(next.racingDays || {}) };
  practiceDays.forEach((dayIndex) => {
    next.racingDays[dayIndex] = true;
  });
  return next;
}

function pricingRowIdentity(row) {
  return [
    row?.kind || "",
    row?.driverId || "",
    row?.classId || "",
    row?.itemId || "",
    row?.lineIndex ?? "",
    row?.slotIndex ?? "",
    row?.label || "",
  ].join("::");
}

function additionalPricingRows(currentRows, settledRows) {
  const settledByKey = new Map(
    (settledRows || []).map((row) => [pricingRowIdentity(row), Number(row.amount || 0)])
  );
  return (currentRows || []).filter((row) => {
    const key = pricingRowIdentity(row);
    if (!settledByKey.has(key)) return true;
    return Number(row.amount || 0) > settledByKey.get(key) + 0.005;
  });
}

function collectSelectionClassIds(selectionsMap) {
  const ids = new Set();
  Object.values(selectionsMap || {}).forEach((selection) => {
    (selection?.classSlots || []).filter(Boolean).forEach((id) => ids.add(id));
    Object.values(selection?.classesByDay || {}).forEach((value) => {
      if (Array.isArray(value)) value.filter(Boolean).forEach((id) => ids.add(id));
      else if (value) ids.add(value);
    });
    if (selection?.preference) ids.add(selection.preference);
    Object.values(selection?.preferencesByDay || {}).forEach((id) => {
      if (id) ids.add(id);
    });
  });
  return Array.from(ids);
}

function padDriverSelectionsForEvent(current, event, drivers, classLimit) {
  const next = { ...current };
  const dayCount = event?.is_multi_day ? (event.days || []).length : 0;
  drivers.forEach((driver) => {
    const existing = next[driver.id];
    if (!existing) {
      const classesByDay = {};
      const racingDays = {};
      if (event?.is_multi_day) {
        for (let i = 0; i < dayCount; i += 1) {
          const slotsPerDay = multiDaySlotsPerDay(event, i);
          classesByDay[i] = Array.from({ length: slotsPerDay }, () => "");
          racingDays[i] = false;
        }
      }
      next[driver.id] = {
        ...emptySelection(),
        classesByDay,
        racingDays,
        classSlots: Array.from({ length: classLimit }, () => ""),
        visibleClassSlots: 0,
      };
      return;
    }
    if (!existing.transponders) existing.transponders = {};
    if (!existing.chassisManufacturers) existing.chassisManufacturers = {};
    if (!existing.racingDays) existing.racingDays = {};
    if (!existing.visibleClassSlotsByDay) existing.visibleClassSlotsByDay = {};
    if (event?.is_multi_day) {
      const classesByDay = { ...existing.classesByDay };
      const racingDays = { ...existing.racingDays };
      for (let i = 0; i < dayCount; i += 1) {
        const slotsPerDay = multiDaySlotsPerDay(event, i);
        classesByDay[i] = getDayClassSlots(classesByDay, i, slotsPerDay);
        if (racingDays[i] == null) racingDays[i] = (classesByDay[i] || []).some(Boolean);
      }
      next[driver.id] = { ...existing, classesByDay, racingDays };
    } else {
      const slots = (existing.classSlots || []).slice();
      while (slots.length < classLimit) slots.push("");
      const chosen = slots.filter(Boolean);
      const visibleRaw = existing.visibleClassSlots;
      const visibleFromRaw = visibleRaw == null ? 0 : Math.max(0, Number(visibleRaw) || 0);
      const visibleClassSlots = Math.min(classLimit, Math.max(visibleFromRaw, chosen.length));
      next[driver.id] = {
        ...existing,
        classSlots: slots.slice(0, classLimit),
        visibleClassSlots,
      };
    }
  });
  return next;
}

function formatDate(iso) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return null;
  }
}

function formatEventDate(event) {
  if (!event?.is_multi_day || !Array.isArray(event.days)) return formatDate(event?.event_date);
  const dates = event.days
    .map((day) => day?.date)
    .filter((date) => date && !Number.isNaN(new Date(date).getTime()))
    .sort();
  if (dates.length === 0) return formatDate(event.event_date);
  if (dates.length === 1 || dates[0] === dates.at(-1)) return formatDate(dates[0]);
  return `${formatDate(dates[0])} - ${formatDate(dates.at(-1))}`;
}

function formatTimeOnly(date, timeStr) {
  if (!timeStr) return null;
  try {
    const d = new Date(`${date}T${timeStr}:00`);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch {
    return timeStr;
  }
}

function dayHeading(day, index) {
  const dateLabel = day?.date
    ? new Date(day.date).toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
  const label = day?.label?.trim();
  if (label && dateLabel) return `${dateLabel} - ${label}`;
  return label || dateLabel || `Day ${index + 1}`;
}

function optionExtra(group, selectedLabel) {
  const value = group?.values?.find((v) => v.label === selectedLabel);
  return Number(value?.price || 0);
}

function optionSignature(options = {}) {
  return Object.entries(options)
    .filter(([, value]) => value)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value}`)
    .join("|");
}

function itemUnitPrice(item, options) {
  const base = item?.included ? 0 : Number(item?.price || 0);
  const extras = Array.isArray(item?.options)
    ? item.options.reduce((sum, group) => sum + optionExtra(group, options?.[group.name]), 0)
    : 0;
  return base + extras;
}

function itemSelectionLabel(item, options) {
  const parts = (item?.options || []).map((group) => options?.[group.name]).filter(Boolean);
  return parts.length ? `${item.name} - ${parts.join(" / ")}` : item?.name || "";
}

function numericMaxQty(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 99;
}

function normalizePurchaseLines(entry) {
  if (Array.isArray(entry?.lines)) {
    const fromLines = entry.lines.filter((line) => Number(line?.qty || 0) > 0);
    if (fromLines.length) return fromLines;
  }
  const qty = Number(entry?.qty || 0);
  if (qty <= 0) return [];
  return [{ options: entry?.options || {}, qty }];
}

function totalLineQty(lines) {
  return (lines || []).reduce((sum, line) => sum + Number(line?.qty || 0), 0);
}

function preferenceOrdinalLabel(slotsPerDay, t) {
  const n = Number(slotsPerDay) + 1;
  const suffix =
    n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  return t("nominate.classPreferenceNth", { n: `${n}${suffix}` });
}

function optionsComplete(groups, options) {
  if (!Array.isArray(groups) || groups.length === 0) return true;
  return groups.every((group) => !!options?.[group.name]);
}

function preferenceMapForSelection(event, selection) {
  const map = {};
  if (event?.is_multi_day) {
    Object.values(selection.preferencesByDay || {}).forEach((classId) => {
      if (classId) map[classId] = true;
    });
  } else if (selection.preference) {
    map[selection.preference] = true;
  }
  return map;
}

function commitCurrentPurchaseLine(entry, groups, maxQty) {
  if (!optionsComplete(groups, entry?.options)) return entry;
  const lines = normalizePurchaseLines(entry).map((line) => ({ ...line }));
  const max = maxQty || 99;
  if (totalLineQty(lines) >= max) return entry;
  const sig = optionSignature(entry.options);
  const idx = lines.findIndex((line) => optionSignature(line.options) === sig);
  if (idx >= 0) {
    lines[idx] = { ...lines[idx], qty: Number(lines[idx].qty || 0) + 1 };
  } else {
    lines.push({ options: { ...(entry.options || {}) }, qty: 1 });
  }
  const nextTotal = totalLineQty(lines);
  return { ...entry, lines, qty: nextTotal, options: {}, selected: nextTotal > 0 };
}

function removePurchaseLine(entry, lineIndex) {
  const lines = normalizePurchaseLines(entry).filter((_, idx) => idx !== lineIndex);
  const nextTotal = totalLineQty(lines);
  return { ...entry, lines, qty: nextTotal, options: entry?.options || {}, selected: nextTotal > 0 };
}

function setPurchaseLineQty(entry, lineIndex, qty, maxQty) {
  let lines = normalizePurchaseLines(entry).map((line) => ({ ...line }));
  if (!lines.length) {
    lines = [{ options: entry?.options || {}, qty: 0 }];
    lineIndex = 0;
  } else if (lineIndex < 0 || lineIndex >= lines.length) {
    lineIndex = 0;
  }
  const otherQty = lines.reduce(
    (sum, line, idx) => (idx === lineIndex ? sum : sum + Number(line.qty || 0)),
    0
  );
  const max = numericMaxQty(maxQty);
  const clamped = Math.max(0, Math.min(Number(qty) || 0, max - otherQty));
  if (clamped <= 0) lines.splice(lineIndex, 1);
  else lines[lineIndex] = { ...lines[lineIndex], qty: clamped };
  const nextTotal = totalLineQty(lines);
  return { ...entry, lines, qty: nextTotal, options: entry?.options || {}, selected: nextTotal > 0 };
}

function purchaseMapEntry(map, id) {
  if (!map || id == null) return {};
  if (map[id]) return map[id];
  const matchKey = Object.keys(map).find((key) => String(key) === String(id));
  return matchKey ? map[matchKey] : {};
}

function dayClassCapacity(event, dayIndex) {
  const slotsPerDay = multiDaySlotsPerDay(event, dayIndex);
  if (isPracticeDay(event, dayIndex)) return slotsPerDay;
  const dayLimit = getDayClassLimit(event);
  if (dayLimit != null) return Math.min(slotsPerDay, dayLimit);
  return slotsPerDay;
}

function remainingClassAddsForDay(event, selection, dayIndex) {
  const dayCount = countSelectionsForDay(selection.classesByDay, dayIndex);
  const capacity = dayClassCapacity(event, dayIndex);
  if (isPracticeDay(event, dayIndex)) return Math.max(0, capacity - dayCount);
  const eventCount = countMultiDaySelectionsForEventLimit(event, selection.classesByDay);
  const eventLimit = getEventClassLimit(event);
  let remaining = capacity - dayCount;
  if (eventLimit != null) {
    remaining = Math.min(remaining, eventLimit - eventCount);
  }
  return Math.max(0, remaining);
}

function shouldShowMultiDayPreference(event, selection, dayIndex) {
  if (isPracticeDay(event, dayIndex)) return false;
  const dayCount = countSelectionsForDay(selection.classesByDay, dayIndex);
  if (dayCount === 0) return false;
  const dayLimit = getDayClassLimit(event) ?? multiDaySlotsPerDay(event, dayIndex);
  const eventLimit = getEventClassLimit(event);
  const eventCount = countMultiDaySelectionsForEventLimit(event, selection.classesByDay);
  if (dayCount >= dayLimit) return true;
  if (eventLimit != null && eventCount >= eventLimit) return true;
  return false;
}

function preferenceSlotCountForDay(event, dayIndex) {
  return getDayClassLimit(event) ?? multiDaySlotsPerDay(event, dayIndex);
}

function formatDayDate(iso) {
  if (!iso) return "";
  try {
    const date = String(iso).includes("T") ? new Date(iso) : new Date(`${iso}T00:00:00`);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-AU", {
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function flattenRequirements(requirements) {
  if (!Array.isArray(requirements)) return [];
  return requirements.flatMap((requirement, groupIndex) => {
    const descriptor = typeof requirement?.descriptor === "string"
      ? requirement.descriptor.trim()
      : typeof requirement?.description === "string"
        ? requirement.description.trim()
        : "";
    const items = Array.isArray(requirement?.items)
      ? requirement.items
          .map((item) => (typeof item === "string" ? item.trim() : String(item?.label ?? "").trim()))
          .filter(Boolean)
      : typeof requirement?.item === "string" && requirement.item.trim()
        ? [requirement.item.trim()]
        : [];
    const requirementId = requirement?.id || `requirement-${groupIndex}`;
    return items.map((item, itemIndex) => ({
      id: `${requirementId}-${itemIndex}`,
      requirementId,
      descriptor,
      item,
    }));
  });
}

function Section({ title, icon: SectionIcon, brand, children, highlighted, id }) {
  if (!children) return null;
  return (
    <section
      id={id}
      style={{ marginTop: "16px" }}
      className={
        highlighted
          ? "rounded-md border border-red-300 bg-red-50 p-3 ring-2 ring-red-200"
          : undefined
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
        <SectionIcon className="h-5 w-5" style={{ color: brand }} />
        <h2 style={{ fontSize: "16px", fontWeight: 600 }}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function QtyControl({ value, min = 0, max = 99, onChange, disabled, brand }) {
  const cap = Number(max);
  const limit = Number.isFinite(cap) ? cap : 99;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={disabled || value <= min}
        className="h-8 w-8 rounded-md border text-sm font-semibold disabled:opacity-40"
        style={{ borderColor: brand, color: brand, background: "#fff" }}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <span className="min-w-[1.5rem] text-center text-sm font-semibold">{value}</span>
      <button
        type="button"
        disabled={disabled || value >= limit}
        className="h-8 w-8 rounded-md border text-sm font-semibold disabled:opacity-40"
        style={{ borderColor: brand, color: "#fff", background: brand }}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}

function OptionPicker({ groups, selected, committed = [], onChange, palette, brand }) {
  const { t } = useTranslation();
  if (!Array.isArray(groups) || groups.length === 0) return null;
  const committedMaps = Array.isArray(committed) ? committed : [];
  return (
    <div className="mt-2 space-y-4">
      {groups.map((group, gi) => (
        <div
          key={group.name || gi}
          className="border rounded-md p-3"
          style={{ background: palette?.surface || "#ffffff", borderColor: palette?.surfaceBorder || "#e5e7eb" }}
        >
          <div className="font-semibold text-base mb-2">{group.name || t("nominate.optionGroup")}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {(group.values || []).map((v, vi) => {
              const isSelected =
                selected?.[group.name] === v.label ||
                committedMaps.some((options) => options?.[group.name] === v.label);
              return (
                <button
                  key={v.label || vi}
                  type="button"
                  className="flex flex-col items-center gap-2 border rounded-md p-2 text-left"
                  style={{
                    background: isSelected ? `${brand}14` : palette?.surfaceAlt || "#f9fafb",
                    borderColor: isSelected ? brand : palette?.surfaceBorder || "#e5e7eb",
                    borderWidth: isSelected ? 2 : 1,
                  }}
                  onClick={() => onChange(group.name, isSelected && selected?.[group.name] === v.label ? "" : v.label)}
                >
                  {v.photo_url && (
                    <img src={v.photo_url} alt={v.label} className="w-full h-24 object-contain rounded border border-gray-200" />
                  )}
                  <div className="text-sm font-medium text-center">
                    {v.label}
                    {typeof v.price === "number" && v.price > 0 ? ` (+$${v.price})` : ""}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function PurchaseLineEditor({
  label,
  amount,
  qty,
  minQty = 0,
  maxQty = 99,
  onQtyChange,
  onRemove,
  brand,
  palette,
  qtyEditable = true,
  removable = true,
}) {
  const { t } = useTranslation();
  return (
    <div
      className="rounded-md p-3 space-y-2"
      style={{
        background: palette?.surface || "#ffffff",
        border: `1px solid ${palette?.surfaceBorder || "#e5e7eb"}`,
      }}
    >
      <div className="flex items-start justify-between gap-3 text-sm">
        <span>
          {label}
          {qty > 1 ? ` × ${qty}` : ""}
        </span>
        <span className="font-medium whitespace-nowrap">{money(amount)}</span>
      </div>
      {(qtyEditable || removable) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {qtyEditable && (
            <QtyControl value={qty} min={minQty} max={maxQty} brand={brand} onChange={onQtyChange} />
          )}
          {removable && (
            <Button type="button" variant="secondary" size="sm" onClick={onRemove}>
              {t("nominate.remove")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function EventNominate() {
  const { eventId, clubSlug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { club } = useClub();
  const { membership } = useMembership();
  const { drivers, loadingDrivers, refreshDrivers } = useDrivers();
  const { transponders, mergeSuggestions, ensureTransponderNumber } =
    useUserTransponders();
  const { palette } = useTheme();
  const brand = palette?.primary || "#00438a";
  const contentText = palette?.text || "#1f2937";
  const juniorParens = juniorTagInParens(club);
  const codeOfConduct = useMemo(() => resolveNominationCodeOfConduct(club), [club]);
  const paymentSettings = useMemo(() => getPaymentSettings(club), [club]);
  const { clubs: rcraClubs } = useRcraClubs();

  const chassisManufacturerOptions = useMemo(
    () => [
      { value: "", label: t("nominate.noChassisManufacturer") },
      ...MANUFACTURERS.map((item) => ({ value: item.name, label: item.name })),
    ],
    [t]
  );

  const [event, setEvent] = useState(null);
  const [trackName, setTrackName] = useState("");
  const [clubClasses, setClubClasses] = useState([]);
  const [classCatalog, setClassCatalog] = useState([]);
  const [trackClassIds, setTrackClassIds] = useState([]);
  const [selections, setSelections] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorPlacement, setErrorPlacement] = useState("page");
  const [focusSection, setFocusSection] = useState("");
  const checkoutErrorRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [assignedDriverClasses, setAssignedDriverClasses] = useState([]);
  const [saved, setSaved] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [pendingCheckoutId, setPendingCheckoutId] = useState("");
  const [paymentStarting, setPaymentStarting] = useState(false);
  const [checkoutCompleting, setCheckoutCompleting] = useState(false);
  const [otherEntryCounts, setOtherEntryCounts] = useState({});
  const [externalMerchEntryCounts, setExternalMerchEntryCounts] = useState({});
  const [requirementSelections, setRequirementSelections] = useState({});
  const [codeOfConductAccepted, setCodeOfConductAccepted] = useState(false);
  const [affiliatedClubId, setAffiliatedClubId] = useState("");
  const [rcraNonMember, setRcraNonMember] = useState(false);
  const [nonRcraIndemnityAccepted, setNonRcraIndemnityAccepted] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [familyEditorOpen, setFamilyEditorOpen] = useState(false);
  const [familyEditorDriverId, setFamilyEditorDriverId] = useState("");
  const familyEditorBaselineRef = useRef(null);
  const [draftScope, setDraftScope] = useState("");
  const [hydrationReady, setHydrationReady] = useState(false);
  const [priorHouseholdPaid, setPriorHouseholdPaid] = useState(0);
  const [hadPaidNominations, setHadPaidNominations] = useState(false);
  const [paymentSettledForDue, setPaymentSettledForDue] = useState(null);
  const [paidBreakdownSnapshot, setPaidBreakdownSnapshot] = useState([]);
  const [accountCreditBalance, setAccountCreditBalance] = useState(0);
  const paidSnapshotCapturedRef = useRef(false);
  const [clubMessageNote, setClubMessageNote] = useState("");
  const [nominationReloadToken, setNominationReloadToken] = useState(0);
  const [upcomingClubEventIds, setUpcomingClubEventIds] = useState([]);
  const [driverNominatedEventIds, setDriverNominatedEventIds] = useState({});
  const [creditRefundSchedule, setCreditRefundSchedule] = useState(null);
  const [cancelNominationsModalOpen, setCancelNominationsModalOpen] = useState(false);
  const { user } = useAuth();

  function accessContextForDriver(driverId) {
    return {
      eventId: event?.id,
      upcomingEventIds: upcomingClubEventIds,
      nominatedEventIds: driverNominatedEventIds[driverId] || [],
    };
  }

  const logoSrc = event?.logourl
    ? event.logourl.startsWith("http")
      ? event.logourl
      : `https://mvcttnmclrvaatdgzhpb.supabase.co/storage/v1/object/public/club-assets/${event.logourl}`
    : null;

  function showPageError(message) {
    setError(message);
    setErrorPlacement("page");
    setFocusSection("");
  }

  function showCheckoutError(message, section = "") {
    setError(message);
    setErrorPlacement("checkout");
    setFocusSection(section);
  }

  useEffect(() => {
    if (!error || errorPlacement !== "checkout") return;
    const focusEl = focusSection ? document.getElementById(`nominate-focus-${focusSection}`) : null;
    const target = focusEl || checkoutErrorRef.current;
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error, errorPlacement, focusSection]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const checkoutId = params.get("checkout_id");
    const checkoutState = params.get("checkout");
    if (!checkoutId || !checkoutState || !eventId || !membership?.id) return;

    if (checkoutState === "cancelled") {
      showCheckoutError(t("nominate.checkoutCancelled"));
      navigate(location.pathname, { replace: true });
      return;
    }
    if (checkoutState !== "success") return;

    let cancelled = false;
    setCheckoutCompleting(true);

    (async () => {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (cancelled) return;
        const { status, error: statusError } = await fetchNominationCheckoutStatus(
          supabase,
          checkoutId
        );
        if (statusError) {
          showCheckoutError(statusError);
          setCheckoutCompleting(false);
          navigate(location.pathname, { replace: true });
          return;
        }
        if (status === "paid") {
          clearNominateDraft(eventId, membership.id);
          setCheckoutCompleting(false);
          navigate(`/${clubSlug}/app/nominations`, { replace: true });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      setCheckoutCompleting(false);
      showCheckoutError(t("nominate.checkoutPending"));
      navigate(location.pathname, { replace: true });
    })();

    return () => {
      cancelled = true;
    };
  }, [location.search, eventId, membership?.id, clubSlug, navigate, location.pathname, t]);

  useEffect(() => {
    if (!club?.id) {
      setUpcomingClubEventIds([]);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const ids = await loadUpcomingClubEventIds(supabase, club.id);
      if (!cancelled) setUpcomingClubEventIds(ids);
    })();
    return () => {
      cancelled = true;
    };
  }, [club?.id, nominationReloadToken]);

  useEffect(() => {
    if (!club?.id) {
      setCreditRefundSchedule(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const schedule = await fetchCreditRefundSchedule(supabase, club);
      if (!cancelled) setCreditRefundSchedule(schedule);
    })();
    return () => {
      cancelled = true;
    };
  }, [club?.id]);

  useEffect(() => {
    if (!club?.id || !drivers?.length) {
      setDriverNominatedEventIds({});
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const byDriver = await loadDriverNominationEventIds(
        supabase,
        club.id,
        drivers.map((row) => row.id)
      );
      if (!cancelled) setDriverNominatedEventIds(byDriver);
    })();
    return () => {
      cancelled = true;
    };
  }, [club?.id, drivers, nominationReloadToken]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const { data: eventRow, error: eventError } = await supabase.from("events").select("*").eq("id", eventId).single();
      if (cancelled) return;
      if (eventError) showPageError(t("nominate.errLoadEvent"));
      if (eventRow && isCalendarPosterEvent(eventRow)) {
        navigate(`/${clubSlug}/app/events/${eventId}`, { replace: true });
        return;
      }
      setEvent(eventRow || null);

      if (eventRow?.track) {
        const { data: trackRow } = await supabase.from("club_tracks").select("name").eq("id", eventRow.track).maybeSingle();
        if (cancelled) return;
        setTrackName(trackRow?.name || "");
      } else {
        setTrackName("");
      }

      const eventClassIds = getAllEventAssignedClassIds(eventRow);

      let trackIds = [];
      if (eventRow?.track) {
        const { data: trackClassRows } = await supabase
          .from("club_track_classes")
          .select("class_id, club_classes ( id, name )")
          .eq("track_id", eventRow.track);
        trackIds = (trackClassRows || []).map((row) => row.club_classes?.id).filter(Boolean);
      }
      if (cancelled) return;
      setTrackClassIds(trackIds);

      const nominateClassIds = eventClassIds.length > 0 ? eventClassIds : trackIds;
      const nominateClassIdSet = new Set(nominateClassIds);

      const nameLookupIds = new Set([...eventClassIds, ...trackIds]);
      if (nameLookupIds.size) {
        const { data: classRows, error: classError } = await supabase
          .from("club_classes")
          .select("id, name")
          .in("id", Array.from(nameLookupIds));
        if (cancelled) return;
        if (classError) showPageError(t("nominate.errLoadEvent"));
        const rows = classRows || [];
        setClassCatalog(rows);
        setClubClasses(rows.filter((row) => nominateClassIdSet.has(row.id)));
      } else if (!cancelled) {
        setClassCatalog([]);
        setClubClasses([]);
      }
      if (!cancelled) setLoading(false);
    }
    load();
    const refetch = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", refetch);
    window.addEventListener("focus", refetch);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refetch);
      window.removeEventListener("focus", refetch);
    };
  }, [clubSlug, eventId, navigate, t]);

  useEffect(() => {
    async function fetchAssignedDriverClasses() {
      if (!drivers.length) return;
      const driverIds = drivers.map((d) => d.id);
      const { data, error: dcError } = await supabase
        .from("driver_classes")
        .select("id, driver_id, class_id, transponder_number, chassis_manufacturer")
        .in("driver_id", driverIds);
      if (dcError) {
        console.error("Error fetching assigned driver classes:", dcError);
        return;
      }
      setAssignedDriverClasses(data || []);
      setSelections((current) => {
        const next = { ...current };
        (data || []).forEach((dc) => {
          if (!next[dc.driver_id]) next[dc.driver_id] = emptySelection();
          next[dc.driver_id].transponders = {
            ...next[dc.driver_id].transponders,
            [dc.class_id]: dc.transponder_number || "",
          };
          next[dc.driver_id].chassisManufacturers = {
            ...next[dc.driver_id].chassisManufacturers,
            [dc.class_id]: dc.chassis_manufacturer || "",
          };
        });
        return next;
      });
    }
    fetchAssignedDriverClasses();
  }, [drivers]);

  useEffect(() => {
    async function loadCounts() {
      const limits = event?.class_entry_limits;
      if (!event?.id || !limits || Object.keys(limits).length === 0) {
        setOtherEntryCounts({});
        return;
      }
      const { data: nominationRows } = await supabase.from("nominations").select("id, group_id").eq("event_id", event.id);
      const otherIds = (nominationRows || []).filter((row) => row.group_id !== membership?.id).map((row) => row.id);
      if (!otherIds.length) {
        setOtherEntryCounts({});
        return;
      }
      const { data: entryRows } = await supabase.from("nomination_entries").select("class_id").in("nomination_id", otherIds).eq("is_preference", false);
      const counts = {};
      (entryRows || []).forEach((row) => {
        counts[row.class_id] = (counts[row.class_id] || 0) + 1;
      });
      setOtherEntryCounts(counts);
    }
    loadCounts();
  }, [event, membership?.id]);

  useEffect(() => {
    const items = Array.isArray(event?.merchandise) ? event.merchandise : [];
    if (!event?.id || !items.some((m) => numericEntryLimit(m.max_entries))) {
      setExternalMerchEntryCounts({});
      return;
    }

    let cancelled = false;
    async function loadMerchEntryCounts() {
      const { data } = await supabase
        .from("nominations")
        .select("group_id, merchandise")
        .eq("event_id", event.id);
      if (cancelled) return;
      setExternalMerchEntryCounts(
        aggregateMerchEntryCounts(items, data || [], membership?.id)
      );
    }

    loadMerchEntryCounts();
    return () => {
      cancelled = true;
    };
  }, [event?.id, event?.merchandise, membership?.id]);

  const classMap = useMemo(() => new Map(classCatalog.map((item) => [item.id, item.name])), [classCatalog]);
  const classLimit = getClassLimitNumber(event);
  const classLimitPerDay = getDayClassLimit(event);
  const preferenceEnabled = !!event?.preference_enabled;
  const requireRcraForAll = !!event?.requires_rcra_club;
  const isClubEvent = event ? !isMajorEventType(event) : true;
  const isHostClubMember = membership?.isMember === true;
  const showRcraAffiliationSection =
    isClubEvent && (requireRcraForAll || !isHostClubMember);
  const merchandise = Array.isArray(event?.merchandise) ? event.merchandise : [];
  const addOns = Array.isArray(event?.class_add_ons) ? event.class_add_ons : [];

  const merchLimitContext = useMemo(
    () => ({
      merchandise,
      externalCounts: externalMerchEntryCounts,
      selections,
      drivers,
      hasRacingClasses: (selection) => racingSelectionIds(selection).length > 0,
    }),
    [merchandise, externalMerchEntryCounts, selections, drivers]
  );

  function visibleMerchandiseForDriver(driverId) {
    return merchandise.filter((item, idx) =>
      isMerchItemVisibleForDriver(item, idx, driverId, merchLimitContext)
    );
  }
  const pricing = useMemo(() => resolveEventPricing(event), [event]);
  const entryLimits = event?.class_entry_limits || {};
  const isFamily =
    normalizeMembershipProductType(membership?.membership_type) === "family" ||
    drivers.length > 1;

  function racingSelectionIds(selection) {
    if (!selection) return [];
    if (!event?.is_multi_day) return (selection.classSlots || []).filter(Boolean);
    const ids = [];
    Object.entries(selection.classesByDay || {}).forEach(([dayIndex, value]) => {
      if (isPracticeDay(event, dayIndex)) return;
      if (Array.isArray(value)) ids.push(...value.filter(Boolean));
      else if (value) ids.push(value);
    });
    return ids;
  }

  function localSelectionCount(classId) {
    return Object.values(selections).reduce(
      (count, selection) => count + racingSelectionIds(selection).filter((id) => id === classId).length,
      0
    );
  }

  function classUsage(classId) {
    if (!classId || entryLimits[classId] == null || entryLimits[classId] === "") return null;
    const limit = Number(entryLimits[classId]);
    const taken = (otherEntryCounts[classId] || 0) + localSelectionCount(classId);
    return { limit, taken };
  }

  function classOptionLabel(classId) {
    const name = classMap.get(classId) || classId;
    const usage = classUsage(classId);
    return usage ? `${name} (${usage.taken}/${usage.limit})` : name;
  }

  function classOptionDisabled(classId, currentValue) {
    if (classId === currentValue) return false;
    const usage = classUsage(classId);
    return !!usage && usage.taken >= usage.limit;
  }

  function transponderFor(driverId, classId) {
    const fromSelection = selections[driverId]?.transponders?.[classId];
    if (fromSelection) return fromSelection;
    const assigned = assignedDriverClasses.find((dc) => dc.driver_id === driverId && dc.class_id === classId);
    return assigned?.transponder_number || "";
  }

  function chassisFor(driverId, classId) {
    const fromSelection = selections[driverId]?.chassisManufacturers?.[classId];
    if (fromSelection != null) return fromSelection;
    const assigned = assignedDriverClasses.find((dc) => dc.driver_id === driverId && dc.class_id === classId);
    return assigned?.chassis_manufacturer || "";
  }

  function updateChassisManufacturer(driverId, classId, value) {
    const chassis = String(value ?? "").trim();
    updateSelection(driverId, (current) => ({
      chassisManufacturers: { ...current.chassisManufacturers, [classId]: value },
    }));
    const rowClubId = event?.club_id ?? club?.id;
    if (!rowClubId || !driverId || !classId) return;
    const assigned = assignedDriverClasses.find(
      (dc) => dc.driver_id === driverId && dc.class_id === classId
    );
    const transponder =
      selections[driverId]?.transponders?.[classId] ?? assigned?.transponder_number ?? "";
    supabase
      .from("driver_classes")
      .upsert(
        {
          driver_id: driverId,
          club_id: rowClubId,
          class_id: classId,
          chassis_manufacturer: chassis,
          transponder_number: transponder || "",
        },
        { onConflict: "driver_id,class_id" }
      )
      .then(({ error }) => {
        if (error) {
          console.error("Error saving chassis manufacturer:", error);
          return;
        }
        setAssignedDriverClasses((prev) => {
          const idx = prev.findIndex((dc) => dc.driver_id === driverId && dc.class_id === classId);
          if (idx >= 0) {
            const next = prev.slice();
            next[idx] = { ...next[idx], chassis_manufacturer: chassis };
            return next;
          }
          return [
            ...prev,
            {
              driver_id: driverId,
              class_id: classId,
              club_id: rowClubId,
              chassis_manufacturer: chassis,
              transponder_number: transponder || "",
            },
          ];
        });
      });
  }

  function savedTranspondersFor(driverId) {
    const local = [];
    assignedDriverClasses.forEach((row) => {
      if (row.driver_id !== driverId) return;
      const trimmed = (row.transponder_number || "").trim();
      if (trimmed) local.push(trimmed);
    });
    Object.values(selections[driverId]?.transponders || {}).forEach((value) => {
      const trimmed = String(value || "").trim();
      if (trimmed) local.push(trimmed);
    });
    return mergeSuggestions(local);
  }

  useEffect(() => {
    setHydrationReady(false);
    setPriorHouseholdPaid(0);
    setHadPaidNominations(false);
    setPaymentSettledForDue(null);
    setPaidBreakdownSnapshot([]);
    setAccountCreditBalance(0);
    paidSnapshotCapturedRef.current = false;
  }, [eventId, membership?.id, location.key, nominationReloadToken]);

  useEffect(() => {
    if (!eventId || !membership?.id || !event || loadingDrivers || !drivers.length) return;
    let cancelled = false;

    async function hydrateFromSavedOrDraft() {
      const { data: nominationRows } = await supabase
        .from("nominations")
        .select("id, driver_id, paid, merchandise")
        .eq("event_id", eventId)
        .eq("group_id", membership.id);

      if (cancelled) return;

      const scope = `${eventId}:${membership.id}`;

      const creditClubId = event?.club_id ?? club?.id;
      const creditBalance = await fetchNominationCreditBalance(membership.id, creditClubId);
      if (cancelled) return;
      setAccountCreditBalance(creditBalance);

      if (nominationRows?.length) {
        const nominationIds = nominationRows.map((row) => row.id);
        const { data: entryRows } = await supabase
          .from("nomination_entries")
          .select("nomination_id, class_id, is_preference, order_index")
          .in("nomination_id", nominationIds);

        const entriesByNomination = new Map();
        (entryRows || []).forEach((entry) => {
          if (!entriesByNomination.has(entry.nomination_id)) entriesByNomination.set(entry.nomination_id, []);
          entriesByNomination.get(entry.nomination_id).push(entry);
        });

        let nextSelections = {};
        nominationRows.forEach((nomination) => {
          const merch = nomination.merchandise && typeof nomination.merchandise === "object" ? nomination.merchandise : {};
          const entries = entriesByNomination.get(nomination.id) || [];
          let selection;
          if (merch.selection_snapshot && typeof merch.selection_snapshot === "object") {
            selection = { ...emptySelection(), ...merch.selection_snapshot };
          } else {
            selection = selectionFromNominationEntries(event, entries, classLimit);
          }
          selection = applySavedMerchandiseToSelection(selection, merch, event);
          nextSelections[nomination.driver_id] = selection;
        });

        nextSelections = padDriverSelectionsForEvent(nextSelections, event, drivers, classLimit);

        const savedClassIds = collectSelectionClassIds(nextSelections);
        if (savedClassIds.length) {
          const { data: savedClassRows } = await supabase.from("club_classes").select("id, name").in("id", savedClassIds);
          if (!cancelled && savedClassRows?.length) {
            setClubClasses((prev) => {
              const byId = new Map((prev || []).map((row) => [row.id, row]));
              savedClassRows.forEach((row) => byId.set(row.id, row));
              return Array.from(byId.values()).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
            });
          }
        }

        const firstMerch =
          nominationRows[0]?.merchandise && typeof nominationRows[0].merchandise === "object" && !Array.isArray(nominationRows[0].merchandise)
            ? nominationRows[0].merchandise
            : {};
        const feeSum = nominationRows.reduce((sum, row) => sum + Number(row.total_fee || 0), 0);
        const storedPaid = Number(firstMerch.household_paid_total || firstMerch.prior_household_paid || 0);
        setPriorHouseholdPaid(feeSum > 0 ? feeSum : storedPaid);
        setHadPaidNominations(true);

        setSelections(nextSelections);
        if (firstMerch.requirements && typeof firstMerch.requirements === "object") {
          setRequirementSelections(firstMerch.requirements);
        }
        if (firstMerch.rcra_non_member === true) {
          setRcraNonMember(true);
          setAffiliatedClubId("");
          setNonRcraIndemnityAccepted(firstMerch.rcra_non_member_indemnity_accepted === true);
        } else {
          const rcraId =
            typeof firstMerch.affiliated_rcra_club_id === "string" ? firstMerch.affiliated_rcra_club_id : "";
          if (rcraId) {
            setAffiliatedClubId(rcraId);
          } else if (typeof firstMerch.affiliated_club_name === "string" && firstMerch.affiliated_club_name.trim()) {
            const match = rcraClubs.find((item) => item.name === firstMerch.affiliated_club_name.trim());
            if (match?.id) setAffiliatedClubId(match.id);
          }
        }
        if (typeof firstMerch.payment_method === "string" && firstMerch.payment_method) {
          setPaymentMethod(firstMerch.payment_method);
        } else {
          setPaymentMethod("");
        }
        if (Array.isArray(firstMerch.paid_checkout_breakdown)) {
          setPaidBreakdownSnapshot(firstMerch.paid_checkout_breakdown);
        } else {
          setPaidBreakdownSnapshot([]);
        }
        setCodeOfConductAccepted(firstMerch.code_of_conduct_accepted === true);
        setDraftScope(scope);
        setHydrationReady(true);
        return;
      }

      setHadPaidNominations(false);
      setPriorHouseholdPaid(0);
      const draft = readNominateDraft(eventId, membership.id);
      if (draft?.selections && typeof draft.selections === "object") {
        setSelections(padDriverSelectionsForEvent(draft.selections, event, drivers, classLimit));
      } else {
        setSelections(padDriverSelectionsForEvent({}, event, drivers, classLimit));
      }
      if (draft?.requirementSelections && typeof draft.requirementSelections === "object") {
        setRequirementSelections(draft.requirementSelections);
      }
      if (typeof draft?.codeOfConductAccepted === "boolean") {
        setCodeOfConductAccepted(draft.codeOfConductAccepted);
      }
      if (typeof draft?.affiliatedClubId === "string") setAffiliatedClubId(draft.affiliatedClubId);
      if (typeof draft?.rcraNonMember === "boolean") setRcraNonMember(draft.rcraNonMember);
      if (typeof draft?.nonRcraIndemnityAccepted === "boolean") {
        setNonRcraIndemnityAccepted(draft.nonRcraIndemnityAccepted);
      }
      if (typeof draft?.selectedDriverId === "string") setSelectedDriverId(draft.selectedDriverId);
      if (typeof draft?.familyEditorOpen === "boolean") setFamilyEditorOpen(draft.familyEditorOpen);
      if (typeof draft?.familyEditorDriverId === "string") {
        setFamilyEditorDriverId(draft.familyEditorDriverId);
      }
      setPaymentMethod("");
      setPaymentConfirmed(false);
      setPaymentSettledForDue(null);
      setDraftScope(scope);
      const familyMode =
        normalizeMembershipProductType(membership?.membership_type) === "family" ||
        drivers.length > 1;
      if (familyMode && drivers[0]?.id) {
        setFamilyEditorOpen(true);
        setFamilyEditorDriverId(drivers[0].id);
      }
      setHydrationReady(true);
    }

    hydrateFromSavedOrDraft();
    return () => {
      cancelled = true;
    };
  }, [eventId, membership?.id, event, drivers, loadingDrivers, classLimit, rcraClubs, club?.id, location.key, nominationReloadToken]);

  useEffect(() => {
    if (!hydrationReady || !event || !drivers.length) return;
    setSelections((current) => padDriverSelectionsForEvent(current, event, drivers, classLimit));
  }, [hydrationReady, event, drivers, classLimit, classLimitPerDay]);

  useEffect(() => {
    const scope = eventId && membership?.id ? `${eventId}:${membership.id}` : "";
    if (!hydrationReady || !scope || draftScope !== scope) return;
    writeNominateDraft(eventId, membership.id, {
      selections,
      requirementSelections,
      codeOfConductAccepted,
      affiliatedClubId,
      rcraNonMember,
      nonRcraIndemnityAccepted,
      selectedDriverId,
      familyEditorOpen,
      familyEditorDriverId,
    });
  }, [
    eventId,
    membership?.id,
    draftScope,
    selections,
    requirementSelections,
    codeOfConductAccepted,
    affiliatedClubId,
    rcraNonMember,
    nonRcraIndemnityAccepted,
    selectedDriverId,
    familyEditorOpen,
    familyEditorDriverId,
    hydrationReady,
  ]);

  useEffect(() => {
    if (!drivers.length) return;
    const multiDriverHousehold =
      normalizeMembershipProductType(membership?.membership_type) === "family" ||
      drivers.length > 1;
    if (multiDriverHousehold) return;
    setSelectedDriverId((current) =>
      current && drivers.some((d) => d.id === current) ? current : drivers[0].id
    );
  }, [drivers, membership?.membership_type]);

  function updateSelection(driverId, update) {
    setSelections((current) => {
      const existing = { ...emptySelection(), ...current[driverId] };
      const patch = typeof update === "function" ? update(existing) : update;
      return { ...current, [driverId]: { ...existing, ...patch } };
    });
  }

  function fillTransponder(driverId, classId, currentTransponders) {
    const next = { ...currentTransponders };
    if (!classId || next[classId]) return next;
    const existingDc = assignedDriverClasses.find((dc) => dc.class_id === classId && dc.driver_id === driverId);
    next[classId] = existingDc?.transponder_number || "";
    return next;
  }

  function fillChassisManufacturer(driverId, classId, currentChassis) {
    const next = { ...currentChassis };
    if (!classId || next[classId]) return next;
    const existingDc = assignedDriverClasses.find((dc) => dc.class_id === classId && dc.driver_id === driverId);
    next[classId] = existingDc?.chassis_manufacturer || "";
    return next;
  }

  function setDayRacing(driverId, dayIndex, racing) {
    const current = selections[driverId] || emptySelection();
    const racingDays = { ...current.racingDays, [dayIndex]: racing };
    const slotsPerDay = multiDaySlotsPerDay(event, dayIndex);
    const nextByDay = { ...current.classesByDay };
    const preferencesByDay = { ...(current.preferencesByDay || {}) };
    if (!racing) {
      nextByDay[dayIndex] = Array.from({ length: slotsPerDay }, () => "");
      delete preferencesByDay[dayIndex];
    }
    const visibleClassSlotsByDay = { ...(current.visibleClassSlotsByDay || {}) };
    if (!racing) delete visibleClassSlotsByDay[dayIndex];
    updateSelection(driverId, { racingDays, classesByDay: nextByDay, preferencesByDay, visibleClassSlotsByDay });
  }

  function setDayClass(driverId, dayIndex, classId, slotIndex = 0) {
    const current = selections[driverId] || emptySelection();
    const slotsPerDay = multiDaySlotsPerDay(event, dayIndex);
    const nextByDay = { ...current.classesByDay };
    const currentValue = getDayClassSlots(current.classesByDay, dayIndex, slotsPerDay)[slotIndex] || "";
    const limitErr = multiDayClassLimitError({
      event,
      classesByDay: current.classesByDay,
      dayIndex,
      classId,
      currentValue,
    });
    if (limitErr) {
      showPageError(limitErr);
      setTimeout(() => {
        setError("");
        setErrorPlacement("page");
        setFocusSection("");
      }, 2500);
      return;
    }
    const slots = getDayClassSlots(nextByDay, dayIndex, slotsPerDay);
    slots[slotIndex] = classId || "";
    const visibleClassSlotsByDay = { ...(current.visibleClassSlotsByDay || {}) };
    if (!classId) {
      const packed = slots.filter(Boolean);
      nextByDay[dayIndex] = Array.from({ length: slotsPerDay }, (_, i) => packed[i] || "");
      visibleClassSlotsByDay[dayIndex] = packed.length;
    } else {
      nextByDay[dayIndex] = slots;
      visibleClassSlotsByDay[dayIndex] = Math.max(
        Number(current.visibleClassSlotsByDay?.[dayIndex] || 0),
        slots.filter(Boolean).length
      );
    }
    const packedForPref = (nextByDay[dayIndex] || []).filter(Boolean);
    const flat = flattenMultiDaySelections(nextByDay);
    const stillSelected = flat.includes(current.preference);
    const preferencesByDay = { ...(current.preferencesByDay || {}) };
    const dayPref = preferencesByDay[dayIndex];
    if (dayPref && packedForPref.includes(dayPref)) {
      preferencesByDay[dayIndex] = "";
    }
    if (!shouldShowMultiDayPreference(event, { ...current, classesByDay: nextByDay, preferencesByDay }, dayIndex)) {
      preferencesByDay[dayIndex] = "";
    }
    const newTransponders = fillTransponder(driverId, classId, current.transponders);
    const newChassis = fillChassisManufacturer(driverId, classId, current.chassisManufacturers);
    updateSelection(driverId, {
      classesByDay: nextByDay,
      racingDays: { ...current.racingDays, [dayIndex]: true },
      preference: stillSelected ? current.preference : "",
      preferencesByDay,
      transponders: newTransponders,
      chassisManufacturers: newChassis,
      visibleClassSlotsByDay,
    });
  }

  function setDayPreference(driverId, dayIndex, value) {
    updateSelection(driverId, (current) => ({
      preferencesByDay: { ...(current.preferencesByDay || {}), [dayIndex]: value },
    }));
  }

  function removeMerchLine(driverId, itemId, lineIndex) {
    updateSelection(driverId, (current) => ({
      merch: {
        ...current.merch,
        [itemId]: removePurchaseLine(current.merch[itemId] || {}, lineIndex),
      },
    }));
  }

  function removeAddonLine(driverId, addonId, lineIndex) {
    updateSelection(driverId, (current) => ({
      addons: {
        ...current.addons,
        [addonId]: removePurchaseLine(current.addons[addonId] || {}, lineIndex),
      },
    }));
  }

  function updateMerchLineQty(driverId, itemId, lineIndex, qty, maxQty) {
    updateSelection(driverId, (current) => ({
      merch: {
        ...current.merch,
        [itemId]: setPurchaseLineQty(purchaseMapEntry(current.merch, itemId), lineIndex, qty, maxQty),
      },
    }));
  }

  function updateAddonLineQty(driverId, addonId, lineIndex, qty, maxQty) {
    updateSelection(driverId, (current) => ({
      addons: {
        ...current.addons,
        [addonId]: setPurchaseLineQty(purchaseMapEntry(current.addons, addonId), lineIndex, qty, maxQty),
      },
    }));
  }

  function setClassSlot(driverId, slotIndex, classId) {
    const current = selections[driverId] || emptySelection();
    const slots = current.classSlots.slice();
    while (slots.length < classLimit) slots.push("");
    slots[slotIndex] = classId || "";
    let visibleClassSlots = Math.max(0, Number(current.visibleClassSlots ?? 0) || 0);
    if (!classId) {
      const packed = slots.filter(Boolean);
      for (let i = 0; i < classLimit; i += 1) {
        slots[i] = packed[i] || "";
      }
      visibleClassSlots = packed.length;
    } else {
      visibleClassSlots = Math.max(
        visibleClassSlots,
        slotIndex + 1,
        slots.filter(Boolean).length
      );
    }
    const stillSelected = slots.includes(current.preference);
    const newTransponders = fillTransponder(driverId, classId, current.transponders);
    const newChassis = fillChassisManufacturer(driverId, classId, current.chassisManufacturers);
    updateSelection(driverId, {
      classSlots: slots.slice(0, classLimit),
      visibleClassSlots: Math.min(visibleClassSlots, classLimit),
      preference: stillSelected ? current.preference : "",
      transponders: newTransponders,
      chassisManufacturers: newChassis,
    });
  }

  function removeClassEntry(driverId, row) {
    if (event?.is_multi_day) {
      const dayIndex = row.dayIndex;
      if (dayIndex == null) return;
      const slotsPerDay = multiDaySlotsPerDay(event, dayIndex);
      const slots = getDayClassSlots(
        (selections[driverId] || emptySelection()).classesByDay,
        dayIndex,
        slotsPerDay
      );
      const slotIndex =
        row.slotIndex != null && row.slotIndex >= 0
          ? row.slotIndex
          : slots.findIndex((id) => id === row.classId);
      if (slotIndex < 0) return;
      setDayClass(driverId, dayIndex, "", slotIndex);
    } else {
      const slots = (selections[driverId] || emptySelection()).classSlots || [];
      const slotIndex =
        row.slotIndex != null && row.slotIndex >= 0
          ? row.slotIndex
          : slots.findIndex((id) => id === row.classId);
      if (slotIndex < 0) return;
      setClassSlot(driverId, slotIndex, "");
    }
    setPaymentConfirmed(false);
    setPaymentMethod("");
    setPaymentSettledForDue(null);
    setPendingCheckoutId("");
  }

  function selectedClassIds(selection) {
    if (!selection) return [];
    return Array.from(
      new Set(event?.is_multi_day ? flattenMultiDaySelections(selection.classesByDay) : (selection.classSlots || []).filter(Boolean))
    );
  }

  function selectedClassEntries(selection) {
    if (!selection) return [];
    if (!event?.is_multi_day) {
      return (selection.classSlots || [])
        .map((classId, slotIndex) => ({ classId, isPractice: false, slotIndex }))
        .filter((entry) => entry.classId);
    }
    const dayCount = (event.days || event.classes_by_day || []).length;
    const entries = [];
    for (let dayIndex = 0; dayIndex < dayCount; dayIndex += 1) {
      if (!selection.racingDays?.[dayIndex]) continue;
      if (isOpenPracticeDay(event, dayIndex)) {
        entries.push({ classId: null, isPractice: true, openPractice: true, dayIndex });
        continue;
      }
      const isPractice = isPracticeDay(event, dayIndex);
      const slots = selection.classesByDay?.[dayIndex];
      if (!Array.isArray(slots)) continue;
      slots.forEach((classId, slotIndex) => {
        if (!classId) return;
        entries.push({ classId, isPractice, dayIndex, slotIndex });
      });
    }
    return entries;
  }

  function hasNominationActivity(selection) {
    if (!selection) return false;
    if (selectedClassIds(selection).length > 0) return true;
    if (!event?.is_multi_day) return false;
    const dayCount = (event.days || event.classes_by_day || []).length;
    for (let dayIndex = 0; dayIndex < dayCount; dayIndex += 1) {
      if (selection.racingDays?.[dayIndex] && isOpenPracticeDay(event, dayIndex)) {
        return true;
      }
    }
    return false;
  }

  function isWithdrawingAllNominations(active) {
    return Array.isArray(active) && active.length === 0 && hadPaidNominations;
  }

  function driverHasSavedNomination(driverId) {
    return hasNominationActivity(selections[driverId] || emptySelection());
  }

  function nominationSummaryLines(driverId) {
    const selection = selections[driverId] || emptySelection();
    const lines = [];
    if (!event?.is_multi_day) {
      (selection.classSlots || []).filter(Boolean).forEach((classId) => {
        lines.push(classMap.get(classId) || classId);
      });
      if (selection.preference) {
        const prefName = classMap.get(selection.preference) || selection.preference;
        lines.push(`${prefName} (${t("nominate.preferenceShort")})`);
      }
      return lines;
    }
    const dayList = event.is_multi_day ? event.days || [] : [];
    dayList.forEach((day, dayIndex) => {
      if (!selection.racingDays?.[dayIndex]) return;
      if (isOpenPracticeDay(event, dayIndex)) {
        lines.push(t("nominate.openPracticeDay"));
        return;
      }
      const slots = selection.classesByDay?.[dayIndex];
      if (!Array.isArray(slots)) return;
      slots.filter(Boolean).forEach((classId) => {
        lines.push(classMap.get(classId) || classId);
      });
      const dayPref = selection.preferencesByDay?.[dayIndex];
      if (dayPref) {
        const prefName = classMap.get(dayPref) || dayPref;
        lines.push(`${prefName} (${t("nominate.preferenceShort")})`);
      }
    });
    return lines;
  }

  function openFamilyEditor(driverId) {
    const nextId =
      driverId || drivers.find((d) => !driverHasSavedNomination(d.id))?.id || "";
    familyEditorBaselineRef.current = nextId
      ? JSON.stringify(selections[nextId] || emptySelection())
      : null;
    setFamilyEditorDriverId(nextId);
    setFamilyEditorOpen(true);
    setError("");
    setErrorPlacement("page");
  }

  function cancelFamilyEditor() {
    const id = familyEditorDriverId;
    if (id && familyEditorBaselineRef.current) {
      try {
        const parsed = JSON.parse(familyEditorBaselineRef.current);
        setSelections((current) => ({
          ...current,
          [id]: { ...emptySelection(), ...parsed },
        }));
      } catch {
        /* ignore */
      }
    }
    setFamilyEditorOpen(false);
    setFamilyEditorDriverId("");
    familyEditorBaselineRef.current = null;
  }

  function saveFamilyEditor() {
    const driver = drivers.find((d) => d.id === familyEditorDriverId);
    if (!driver) return;
    const sel = selections[driver.id] || emptySelection();
    if (!hasNominationActivity(sel)) {
      setFamilyEditorOpen(false);
      setFamilyEditorDriverId("");
      familyEditorBaselineRef.current = null;
      setError("");
      setErrorPlacement("page");
      setFocusSection("");
      setPaymentConfirmed(false);
      setPaymentMethod("");
      setPaymentSettledForDue(null);
      setPendingCheckoutId("");
      return;
    }
    const purchaseErr = validatePurchaseSelection(sel, driver.id);
    if (purchaseErr) {
      showCheckoutError(
        t("nominate.errDriverPrefix", {
          driverName: `${driver.first_name} ${driver.last_name}`,
          message: purchaseErr.message,
        }),
        purchaseErr.section
      );
      return;
    }
    setFamilyEditorOpen(false);
    setFamilyEditorDriverId("");
    familyEditorBaselineRef.current = null;
    setError("");
    setErrorPlacement("page");
    setFocusSection("");
  }

  function removeFamilyNomination(driverId) {
    setSelections((current) =>
      padDriverSelectionsForEvent({ ...current, [driverId]: emptySelection() }, event, drivers, classLimit)
    );
    if (familyEditorDriverId === driverId) {
      setFamilyEditorOpen(false);
      setFamilyEditorDriverId("");
      familyEditorBaselineRef.current = null;
    }
    setPaymentConfirmed(false);
    setPaymentMethod("");
    setPaymentSettledForDue(null);
    setPendingCheckoutId("");
  }

  function clearAllHouseholdNominations() {
    setSelections((current) => {
      const cleared = { ...current };
      drivers.forEach((driver) => {
        cleared[driver.id] = emptySelection();
      });
      return padDriverSelectionsForEvent(cleared, event, drivers, classLimit);
    });
    setFamilyEditorOpen(false);
    setFamilyEditorDriverId("");
    familyEditorBaselineRef.current = null;
    setPaymentConfirmed(false);
    setPaymentMethod("");
    setPaymentSettledForDue(null);
    setPendingCheckoutId("");
    setError("");
    setErrorPlacement("page");
    setFocusSection("");
  }

  function practiceMetaForSelection(selection) {
    const practice_class_ids = [];
    const practice_days = [];
    if (!event?.is_multi_day) {
      return { practice_class_ids, practice_days };
    }
    const dayCount = (event.days || event.classes_by_day || []).length;
    for (let dayIndex = 0; dayIndex < dayCount; dayIndex += 1) {
      if (!selection.racingDays?.[dayIndex]) continue;
      if (isOpenPracticeDay(event, dayIndex)) {
        practice_days.push(dayIndex);
        continue;
      }
      if (!isPracticeDay(event, dayIndex)) continue;
      const slots = selection.classesByDay?.[dayIndex];
      if (!Array.isArray(slots)) continue;
      slots.filter(Boolean).forEach((classId) => practice_class_ids.push(classId));
    }
    return { practice_class_ids, practice_days };
  }

  function buildNominationEntries(selection) {
    const rows = [];
    let order = 1;
    if (!event?.is_multi_day) {
      (selection.classSlots || [])
        .filter(Boolean)
        .forEach((classId) => {
          rows.push({
            class_id: classId,
            is_preference: false,
            order_index: order,
          });
          order += 1;
        });
      return rows;
    }
    const dayCount = (event.days || event.classes_by_day || []).length;
    for (let dayIndex = 0; dayIndex < dayCount; dayIndex += 1) {
      if (!selection.racingDays?.[dayIndex]) continue;
      if (isOpenPracticeDay(event, dayIndex)) continue;
      const slots = selection.classesByDay?.[dayIndex];
      if (!Array.isArray(slots)) continue;
      slots.filter(Boolean).forEach((classId) => {
        rows.push({
          class_id: classId,
          is_preference: false,
          order_index: order,
        });
        order += 1;
      });
    }
    return rows;
  }

  function setPurchaseQty(entry, qty, maxQty, currentOptions) {
    const options = currentOptions || entry?.options || {};
    const sig = optionSignature(options);
    const lines = normalizePurchaseLines(entry);
    const otherQty = lines.reduce(
      (sum, line) => (optionSignature(line.options) === sig ? sum : sum + Number(line.qty || 0)),
      0
    );
    const clamped = Math.max(0, Math.min(Number(qty) || 0, (maxQty || 99) - otherQty));
    const nextLines = lines.filter((line) => optionSignature(line.options) !== sig);
    if (clamped > 0) nextLines.push({ options, qty: clamped });
    const total = totalLineQty(nextLines);
    return { ...entry, options, qty: total, lines: nextLines, selected: total > 0 };
  }

  function setPurchaseOption(entry, groupName, value, maxQty, groups) {
    const options = { ...(entry?.options || {}), [groupName]: value };
    const max = maxQty || 99;
    const hasGroups = Array.isArray(groups) && groups.length > 0;
    if (hasGroups && max > 1 && optionsComplete(groups, options) && value) {
      return commitCurrentPurchaseLine({ ...entry, options }, groups, max);
    }
    const lines = normalizePurchaseLines(entry).map((line) => ({ ...line }));
    const total = totalLineQty(lines);
    const sig = optionSignature(options);
    if (max === 1) {
      const nextLines = value || Object.values(options).some(Boolean) ? [{ options, qty: Math.max(1, total || 1) }] : [];
      const nextTotal = totalLineQty(nextLines);
      return { ...entry, options, qty: nextTotal, lines: nextLines, selected: nextTotal > 0 };
    }
    const existingIndex = lines.findIndex((line) => optionSignature(line.options) === sig);
    const blankIndex = lines.findIndex((line) => !optionSignature(line.options));
    if (existingIndex < 0 && blankIndex >= 0 && value) {
      lines[blankIndex] = { ...lines[blankIndex], options };
    } else if (existingIndex < 0 && total === 0 && value && max > 0) {
      lines.push({ options, qty: 1 });
    }
    const nextTotal = totalLineQty(lines);
    return { ...entry, options, qty: nextTotal, lines, selected: nextTotal > 0 };
  }

  function purchaseQtyForOptions(entry, options, hasOptionGroups) {
    const lines = normalizePurchaseLines(entry);
    if (!hasOptionGroups) return totalLineQty(lines) || Number(entry?.qty || 0);
    const match = lines.find((line) => optionSignature(line.options) === optionSignature(options || {}));
    return Number(match?.qty || 0);
  }

  function updateMerchQty(driverId, itemId, qty, maxQty, currentOptions) {
    updateSelection(driverId, (current) => ({
      merch: {
        ...current.merch,
        [itemId]: setPurchaseQty(current.merch[itemId] || {}, qty, maxQty, currentOptions),
      },
    }));
  }

  function updateMerchOption(driverId, itemId, groupName, value, maxQty, groups) {
    updateSelection(driverId, (current) => ({
      merch: {
        ...current.merch,
        [itemId]: setPurchaseOption(current.merch[itemId] || {}, groupName, value, maxQty, groups),
      },
    }));
  }

  function updateAddonQty(driverId, addonId, qty, maxQty, currentOptions) {
    updateSelection(driverId, (current) => ({
      addons: {
        ...current.addons,
        [addonId]: setPurchaseQty(current.addons[addonId] || {}, qty, maxQty, currentOptions),
      },
    }));
  }

  function updateAddonOption(driverId, addonId, groupName, value, maxQty, groups) {
    updateSelection(driverId, (current) => ({
      addons: {
        ...current.addons,
        [addonId]: setPurchaseOption(current.addons[addonId] || {}, groupName, value, maxQty, groups),
      },
    }));
  }

  function updateTransponder(driverId, classId, value) {
    updateSelection(driverId, (current) => ({
      transponders: { ...current.transponders, [classId]: value },
    }));
    persistDriverClassTransponder(supabase, {
      driverId,
      classId,
      number: value,
      inventoryRows: transponders,
      ensureTransponderNumber,
    }).then(({ error: updateError }) => {
      if (updateError) console.error("Error updating transponder number:", updateError);
    });
  }

  function merchandiseCostFor(selection, driverId) {
    return merchandise.reduce((sum, item, idx) => {
      if (driverId && !isMerchItemVisibleForDriver(item, idx, driverId, merchLimitContext)) {
        return sum;
      }
      const itemId = getMerchItemId(item, idx);
      const entry = selection.merch[itemId] || selection.merch[item.id];
      if (item.included) return sum;
      const lines = item.compulsory && !normalizePurchaseLines(entry).length
        ? [{ options: entry?.options || {}, qty: 1 }]
        : normalizePurchaseLines(entry);
      return sum + lines.reduce((lineSum, line) => lineSum + itemUnitPrice(item, line.options) * Number(line.qty || 0), 0);
    }, 0);
  }

  function addonsFor(selection) {
    const classIds = selectedClassIds(selection);
    return addOns.filter((addon) => {
      const classes = Array.isArray(addon.classes) ? addon.classes : [];
      if (classes.length === 0) return true;
      return classes.some((cid) => classIds.includes(typeof cid === "string" ? cid : cid?.id));
    });
  }

  function addonCostFor(selection) {
    return addonsFor(selection).reduce((sum, addon, idx) => {
      const entry = selection.addons[addon.id || `addon-${idx}`] || selection.addons[addon.id];
      const lines = addon.required && !normalizePurchaseLines(entry).length
        ? [{ options: entry?.options || {}, qty: 1 }]
        : normalizePurchaseLines(entry);
      return sum + lines.reduce((lineSum, line) => lineSum + itemUnitPrice(addon, line.options) * Number(line.qty || 0), 0);
    }, 0);
  }

  function driverTotal(driver) {
    const selection = selections[driver.id] || emptySelection();
    const classIds = selectedClassIds(selection);
    const membershipType = driver.is_junior ? "junior" : membership?.isMember ? "member" : "non_member";
    const classResult = calculateUserPricing({
      event,
      pricing,
      selectedClasses: classIds,
      selectedClassEntries: selectedClassEntries(selection),
      membershipType,
      preferenceMap: preferenceMapForSelection(event, selection),
    });
    return (classResult.total || 0) + merchandiseCostFor(selection, driver.id) + addonCostFor(selection);
  }

  function purchaseLinesForItem(item, entry, { locked }) {
    if (locked && !normalizePurchaseLines(entry).length) {
      return [{ options: entry?.options || {}, qty: 1 }];
    }
    return normalizePurchaseLines(entry);
  }

  function validatePurchaseSelection(selection, driverId) {
    for (let idx = 0; idx < merchandise.length; idx += 1) {
      const item = merchandise[idx];
      if (driverId && !isMerchItemVisibleForDriver(item, idx, driverId, merchLimitContext)) {
        continue;
      }
      const itemId = getMerchItemId(item, idx);
      const entry = selection.merch[itemId] || selection.merch[item.id];
      const locked = item.included || item.compulsory;
      const hasOptions = Array.isArray(item.options) && item.options.length > 0;
      const lines = purchaseLinesForItem(item, entry, { locked });
      if (locked) {
        if (hasOptions && !lines.every((line) => optionsComplete(item.options, line.options))) {
          return { message: t("nominate.errChooseOptions", { name: item.name }), section: "merchandise" };
        }
        if (!hasOptions && totalLineQty(lines) < 1) {
          return { message: t("nominate.errItemRequired", { name: item.name }), section: "merchandise" };
        }
        continue;
      }
      if (totalLineQty(lines) <= 0) continue;
      if (hasOptions && !lines.every((line) => optionsComplete(item.options, line.options))) {
        return { message: t("nominate.errChooseOptions", { name: item.name }), section: "merchandise" };
      }
    }

    const addons = addonsFor(selection);
    for (let idx = 0; idx < addons.length; idx += 1) {
      const addon = addons[idx];
      const addonId = addon.id || `addon-${idx}`;
      const entry = selection.addons[addonId] || selection.addons[addon.id];
      const locked = !!addon.required;
      const hasOptions = Array.isArray(addon.options) && addon.options.length > 0;
      const lines = purchaseLinesForItem(addon, entry, { locked });
      if (locked) {
        if (hasOptions && !lines.every((line) => optionsComplete(addon.options, line.options))) {
          return { message: t("nominate.errChooseOptions", { name: addon.name }), section: "addons" };
        }
        if (!hasOptions && totalLineQty(lines) < 1) {
          return { message: t("nominate.errItemRequired", { name: addon.name }), section: "addons" };
        }
        continue;
      }
      if (totalLineQty(lines) <= 0) continue;
      if (hasOptions && !lines.every((line) => optionsComplete(addon.options, line.options))) {
        return { message: t("nominate.errChooseOptions", { name: addon.name }), section: "addons" };
      }
    }
    return null;
  }

  function validateActiveDriversPurchases(active) {
    for (const { driver, selection } of active) {
      const purchaseErr = validatePurchaseSelection(selection, driver.id);
      if (purchaseErr) {
        return {
          message: t("nominate.errDriverPrefix", {
            driverName: `${driver.first_name} ${driver.last_name}`,
            message: purchaseErr.message,
          }),
          section: purchaseErr.section,
        };
      }
    }
    return null;
  }

  function checkoutBreakdownFor(driver, selection) {
    const membershipType = driver.is_junior ? "junior" : membership?.isMember ? "member" : "non_member";
    const preferenceMap = preferenceMapForSelection(event, selection);
    const classResult = calculateUserPricing({
      event,
      pricing,
      selectedClasses: selectedClassIds(selection),
      selectedClassEntries: selectedClassEntries(selection),
      membershipType,
      preferenceMap,
    });
    const rows = [];
    const mode = pricing.mode || "per_entry";
    const entries = selectedClassEntries(selection);
    const chargePrefs = pricing.charge_preferences;

    if (mode === "per_class") {
      const classPrices = pricing.class_prices || {};
      entries.forEach((entry) => {
        if (entry?.openPractice) {
          rows.push({ kind: "class", driverId: driver.id, label: t("nominate.openPracticeDay"), amount: 0, dayIndex: entry.dayIndex });
          return;
        }
        const classId = entry?.classId;
        if (!classId) return;
        if (preferenceMap[classId] && !chargePrefs) return;
        const override = classPrices[classId];
        let amount = 0;
        if (override) {
          if (entry.isPractice) {
            const practicePrice = override.practice?.[membershipType];
            amount = practicePrice != null && practicePrice !== "" ? Math.max(0, Number(practicePrice)) : 0;
          } else if (!override.free) {
            amount = Math.max(0, Number(override[membershipType] || 0));
          }
        }
        const suffix = entry.isPractice ? " (practice)" : preferenceMap[classId] ? " (preference)" : "";
        rows.push({
          kind: "class",
          driverId: driver.id,
          classId,
          dayIndex: entry.dayIndex,
          slotIndex: entry.slotIndex,
          label: `${classMap.get(classId) || classId}${suffix}`,
          amount,
        });
      });
    } else if (mode === "tiered") {
      const tier = pricing.tiered?.[membershipType] || {};
      const firstClassPrice = Math.max(0, Number(tier.first_class || 0));
      const additionalClassPrice = Math.max(0, Number(tier.additional_class || 0));
      let racingClassCount = 0;
      entries.forEach((entry) => {
        if (entry?.openPractice) {
          const practicePrice = tier.practice;
          const amount =
            practicePrice != null && practicePrice !== "" ? Math.max(0, Number(practicePrice)) : 0;
          rows.push({ kind: "class", driverId: driver.id, label: t("nominate.openPracticeDay"), amount, dayIndex: entry.dayIndex });
          return;
        }
        const classId = entry?.classId;
        if (!classId) return;
        if (preferenceMap[classId] && !chargePrefs) return;
        if (entry.isPractice) {
          const practicePrice = tier.practice;
          const amount =
            practicePrice != null && practicePrice !== "" ? Math.max(0, Number(practicePrice)) : 0;
          rows.push({
            kind: "class",
            driverId: driver.id,
            classId,
            dayIndex: entry.dayIndex,
            slotIndex: entry.slotIndex,
            label: `${classMap.get(classId) || classId} (practice)`,
            amount,
          });
          return;
        }
        const amount = racingClassCount === 0 ? firstClassPrice : additionalClassPrice;
        racingClassCount += 1;
        const suffix = preferenceMap[classId] ? " (preference)" : "";
        rows.push({
          kind: "class",
          driverId: driver.id,
          classId,
          dayIndex: entry.dayIndex,
          slotIndex: entry.slotIndex,
          label: `${classMap.get(classId) || classId}${suffix}`,
          amount,
        });
      });
    } else {
      const billable = entries.filter((entry) => {
        if (entry?.openPractice) return true;
        if (!entry?.classId) return false;
        const isPref = preferenceMap[entry.classId] === true;
        return !(isPref && !chargePrefs);
      });
      const entryPrice = Math.max(0, Number(pricing.global?.[membershipType] || 0));
      const practiceUnit = pricing.global?.practice?.[membershipType];
      billable.forEach((entry) => {
        if (entry?.openPractice) {
          const amount =
            practiceUnit != null && practiceUnit !== "" ? Math.max(0, Number(practiceUnit)) : 0;
          rows.push({ kind: "class", driverId: driver.id, label: t("nominate.openPracticeDay"), amount, dayIndex: entry.dayIndex });
          return;
        }
        const classId = entry?.classId;
        if (!classId) return;
        if (entry.isPractice) {
          const amount =
            practiceUnit != null && practiceUnit !== "" ? Math.max(0, Number(practiceUnit)) : 0;
          rows.push({
            kind: "class",
            driverId: driver.id,
            classId,
            dayIndex: entry.dayIndex,
            slotIndex: entry.slotIndex,
            label: `${classMap.get(classId) || classId} (practice)`,
            amount,
          });
          return;
        }
        const suffix = preferenceMap[classId] ? " (preference)" : "";
        rows.push({
          kind: "fee",
          driverId: driver.id,
          classId,
          dayIndex: entry.dayIndex,
          slotIndex: entry.slotIndex,
          label: `Event entry${classMap.get(classId) ? ` — ${classMap.get(classId)}` : ""}${suffix}`,
          amount: entryPrice,
        });
      });
    }

    const appendPreferenceRow = (classId) => {
      if (!classId) return;
      let amount = 0;
      if (chargePrefs) {
        if (mode === "per_class") {
          const override = pricing.class_prices?.[classId];
          if (override && !override.free) {
            amount = Math.max(0, Number(override[membershipType] || 0));
          }
        } else if (mode === "tiered") {
          const tier = pricing.tiered?.[membershipType] || {};
          const racingCount = entries.filter(
            (entry) => entry?.classId && !entry.isPractice && !entry.openPractice && !(preferenceMap[entry.classId] && !chargePrefs)
          ).length;
          amount = racingCount === 0 ? Math.max(0, Number(tier.first_class || 0)) : Math.max(0, Number(tier.additional_class || 0));
        } else if (mode === "per_entry") {
          amount = Math.max(0, Number(pricing.global?.[membershipType] || 0));
        }
      }
        rows.push({
          kind: "class",
          driverId: driver.id,
          classId,
          dayIndex: event?.is_multi_day ? Number(dayIndex) : undefined,
          slotIndex: event?.is_multi_day ? undefined : (selection.classSlots || []).indexOf(classId),
          label: `${classMap.get(classId) || classId} (preference)`,
          amount,
        });
    };

    if (event?.is_multi_day) {
      Object.entries(selection.preferencesByDay || {}).forEach(([dayIndex, classId]) => {
        if (!selection.racingDays?.[dayIndex]) return;
        appendPreferenceRow(classId);
      });
    } else {
      appendPreferenceRow(selection.preference);
    }

    merchandise.forEach((item, idx) => {
      if (!isMerchItemVisibleForDriver(item, idx, driver.id, merchLimitContext)) return;
      const itemId = getMerchItemId(item, idx);
      const entry = selection.merch[itemId] || selection.merch[item.id];
      const lines = normalizePurchaseLines(entry);
      lines.forEach((line, lineIndex) => {
        const qty = Number(line.qty || 0);
        if (qty <= 0) return;
        const unit = item.included ? 0 : itemUnitPrice(item, line.options);
        const totalQty = totalLineQty(lines);
        const maxQty = numericMaxQty(item.max_qty);
        rows.push({
          kind: "merch",
          driverId: driver.id,
          itemId,
          lineIndex,
          qty,
          maxQty,
          remainingQty: Math.max(0, maxQty - (totalQty - qty)),
          included: !!item.included,
          label: itemSelectionLabel(item, line.options),
          amount: unit * qty,
        });
      });
    });

    addonsFor(selection).forEach((addon, idx) => {
      const addonId = addon.id || `addon-${idx}`;
      const entry = selection.addons[addonId] || selection.addons[addon.id];
      const lines = normalizePurchaseLines(entry);
      lines.forEach((line, lineIndex) => {
        const qty = Number(line.qty || 0);
        if (qty <= 0) return;
        const unit = itemUnitPrice(addon, line.options);
        const totalQty = totalLineQty(lines);
        const maxQty = numericMaxQty(addon.max_qty);
        rows.push({
          kind: "addon",
          driverId: driver.id,
          itemId: addonId,
          lineIndex,
          qty,
          maxQty,
          remainingQty: Math.max(0, maxQty - (totalQty - qty)),
          included: false,
          label: itemSelectionLabel(addon, line.options),
          amount: unit * qty,
        });
      });
    });

    if (classResult.isLate && pricing.late_fee) {
      rows.push({ label: t("nominate.lateEntryFee"), amount: Math.max(0, Number(pricing.late_fee)) });
    }

    return rows;
  }

  function householdCheckoutBreakdown(selectionsMap = selections, driverList = drivers) {
    const family =
      normalizeMembershipProductType(membership?.membership_type) === "family" ||
      driverList.length > 1;
    return driverList.flatMap((driver) => {
      const driverSelection = selectionsMap[driver.id] || emptySelection();
      if (!hasNominationActivity(driverSelection)) return [];
      const prefix = family ? `${driver.first_name} ${driver.last_name}` : "";
      return checkoutBreakdownFor(driver, driverSelection).map((row) => ({
        ...row,
        label: prefix ? `${prefix}: ${row.label}` : row.label,
      }));
    });
  }

  const householdTotal = drivers.reduce((sum, driver) => sum + driverTotal(driver), 0);
  const cartDue = moneyAmount(Math.max(0, householdTotal - priorHouseholdPaid));
  const reductionCredit = moneyAmount(Math.max(0, priorHouseholdPaid - householdTotal));
  const creditApplied = moneyAmount(Math.min(Math.max(0, accountCreditBalance), cartDue));
  const amountToPay = moneyAmount(Math.max(0, cartDue - creditApplied));
  const amountDue = cartDue;
  const nominationCredit = reductionCredit;
  const onlineCheckoutAvailable = anyOnlineCheckoutAvailable(paymentSettings, club);
  const stripeAvailable = stripeCheckoutAvailable(paymentSettings, club);
  const payAtTrackReady =
    paymentMethod === "pay_at_track" && pendingCheckoutId && amountToPay > 0.005;
  const zeroDueNominationUpdate = hadPaidNominations && amountToPay <= 0.005;
  // Zero balance: show Update / Cancel without an extra “pay” click. Paid balance due still
  // requires Stripe or pay-at-track before confirm.
  const checkoutReady =
    payAtTrackReady ||
    zeroDueNominationUpdate ||
    amountToPay <= 0.005 ||
    (paymentConfirmed && paymentSettledForDue === amountToPay);
  const showPayStripeButton = amountToPay <= 0.005 || stripeAvailable;
  const showPayAtTrackButton = amountToPay > 0.005 && paymentSettings.allow_pay_at_track;
  const showAnyPayButton = showPayStripeButton || showPayAtTrackButton;
  const flatRequirements = useMemo(() => flattenRequirements(event?.club_requirements), [event?.club_requirements]);

  useEffect(() => {
    if (!hydrationReady || paidSnapshotCapturedRef.current) return;
    if (!hadPaidNominations) return;
    paidSnapshotCapturedRef.current = true;
    if (priorHouseholdPaid <= 0 && householdTotal > 0) {
      setPriorHouseholdPaid(householdTotal);
    }
    if (paidBreakdownSnapshot.length === 0) {
      const rows = householdCheckoutBreakdown();
      if (rows.length) setPaidBreakdownSnapshot(rows);
    }
  }, [hydrationReady, hadPaidNominations]);

  function buildEntryRowsWithPreferences(selection) {
    const classRows = buildNominationEntries(selection);
    const entries = [...classRows];
    if (preferenceEnabled && !event?.is_multi_day && selection.preference) {
      entries.push({
        class_id: selection.preference,
        is_preference: true,
        order_index: classRows.length + 1,
      });
    }
    if (preferenceEnabled && event?.is_multi_day) {
      const dayCount = (event.days || event.classes_by_day || []).length;
      let prefOrder = classRows.length + 1;
      for (let dayIndex = 0; dayIndex < dayCount; dayIndex += 1) {
        const classId = selection.preferencesByDay?.[dayIndex];
        if (!classId || !selection.racingDays?.[dayIndex]) continue;
        entries.push({
          class_id: classId,
          is_preference: true,
          order_index: prefOrder,
        });
        prefOrder += 1;
      }
    }
    return entries;
  }

  async function buildNominationCheckoutPayload(active, method) {
    const affiliatedClubName =
      showRcraAffiliationSection && !rcraNonMember && affiliatedClubId
        ? rcraClubs.find((item) => item.id === affiliatedClubId)?.name || null
        : null;
    const rcraIndemnityAt =
      showRcraAffiliationSection && rcraNonMember && nonRcraIndemnityAccepted
        ? new Date().toISOString()
        : null;
    const checkoutBreakdownAtSave = householdCheckoutBreakdown();
    const creditClubId = event?.club_id ?? club?.id;
    const schedule = creditRefundSchedule || (await fetchCreditRefundSchedule(supabase, club));

    const driverPayloads = active.map(({ driver, selection }) => {
      const practiceMeta = practiceMetaForSelection(selection);
      return {
        driver_id: driver.id,
        total_fee: driverTotal(driver),
        entries: buildEntryRowsWithPreferences(selection),
        merchandise: {
          merch: sanitizeSelectionMerch(merchandise, selection, driver.id, merchLimitContext),
          addons: selection.addons,
          requirements: requirementSelections,
          payment_method: method,
          practice_days: practiceMeta.practice_days,
          practice_class_ids: practiceMeta.practice_class_ids,
          affiliated_club_name: affiliatedClubName,
          affiliated_rcra_club_id:
            showRcraAffiliationSection && !rcraNonMember ? affiliatedClubId || null : null,
          rcra_non_member: showRcraAffiliationSection && rcraNonMember === true,
          rcra_non_member_indemnity_accepted:
            showRcraAffiliationSection && rcraNonMember && nonRcraIndemnityAccepted === true,
          rcra_non_member_indemnity_accepted_at: rcraIndemnityAt,
          code_of_conduct_accepted: codeOfConductAccepted === true,
          code_of_conduct_accepted_at: codeOfConductAccepted ? new Date().toISOString() : null,
          selection_snapshot: nominationSelectionSnapshot(selection),
          prior_household_paid: priorHouseholdPaid,
          household_amount_due: amountToPay,
          nomination_credit_amount: reductionCredit,
          credit_applied: creditApplied,
          household_paid_total: method === "pay_at_track" ? priorHouseholdPaid : householdTotal,
          paid_checkout_breakdown: checkoutBreakdownAtSave,
        },
      };
    });

    const hostClubId = event?.club_id ?? club?.id;
    const driverClassUpdates = [];
    active.forEach(({ driver, selection }) => {
      const rowClubId = hostClubId ?? driver.club_id;
      if (!rowClubId) return;
      const classIdSet = new Set([
        ...Object.keys(selection.transponders || {}),
        ...Object.keys(selection.chassisManufacturers || {}),
      ]);
      for (const classId of classIdSet) {
        if (!classId) continue;
        driverClassUpdates.push({
          driver_id: driver.id,
          club_id: rowClubId,
          class_id: classId,
          transponder_number: selection.transponders?.[classId] ?? "",
          chassis_manufacturer: String(selection.chassisManufacturers?.[classId] ?? "").trim(),
        });
      }
    });

    return {
      event_id: eventId,
      club_id: creditClubId,
      group_id: membership.id,
      drivers: driverPayloads,
      credits: {
        reduction_amount: reductionCredit,
        credit_applied: creditApplied,
        source_event_id: eventId,
        applied_event_id: eventId,
        reduction_notes: `Credit from reduced nomination (${event?.name || eventId})`,
        applied_notes: `Credit applied to nomination (${event?.name || eventId})`,
        refund_deadline: schedule?.refundDeadline ? schedule.refundDeadline.toISOString() : null,
        expires_at: schedule?.expiresAt ? schedule.expiresAt.toISOString() : null,
      },
      driver_class_updates: driverClassUpdates,
      club_message_note: clubMessageNote.trim() || null,
      checkout_totals: {
        prior_household_paid: priorHouseholdPaid,
        household_total: householdTotal,
        amount_due: amountToPay,
      },
    };
  }

  function rcraCheckoutError(withdrawingPaid) {
    if (withdrawingPaid || !showRcraAffiliationSection) return null;
    if (affiliatedClubId) return null;
    if (rcraNonMember) {
      if (!nonRcraIndemnityAccepted) {
        return { message: t("nominate.errRcraIndemnity"), section: "rcra" };
      }
      return null;
    }
    return { message: t("nominate.errRcraClubOrDeclare"), section: "rcra" };
  }

  async function startPayment(method) {
    const active = drivers
      .map((driver) => ({ driver, selection: selections[driver.id] || emptySelection() }))
      .filter(({ selection }) => hasNominationActivity(selection));
    const withdrawingAll = isWithdrawingAllNominations(active);
    if (!withdrawingAll) {
      const rcraErr = rcraCheckoutError(false);
      if (rcraErr) {
        showCheckoutError(rcraErr.message, rcraErr.section);
        return;
      }
      if (codeOfConduct.required && !codeOfConductAccepted) {
        showCheckoutError(t("nominate.errCodeOfConduct"), "conduct");
        return;
      }
      const purchaseErr = validateActiveDriversPurchases(active);
      if (purchaseErr) {
        showCheckoutError(purchaseErr.message, purchaseErr.section);
        return;
      }
      for (const { driver } of active) {
        const block = driverNominationBlockReason(
          club,
          driver,
          [],
          t,
          accessContextForDriver(driver.id)
        );
        if (block) {
          showCheckoutError(block);
          return;
        }
      }
      if (!active.length) {
        showCheckoutError(t("nominate.errSelectClassOrPractice"), "classes");
        return;
      }
    }

    if (amountToPay > 0.005) {
      if (method === "stripe" && !stripeCheckoutAvailable(paymentSettings, club)) {
        showCheckoutError(t("nominate.errPaymentsNotConfigured"));
        return;
      }
      if (method === "pay_at_track" && !paymentSettings.allow_pay_at_track) {
        showCheckoutError(t("nominate.errPaymentsNotConfigured"));
        return;
      }
      if (
        method !== "pay_at_track" &&
        !stripeCheckoutAvailable(paymentSettings, club) &&
        !paymentSettings.allow_pay_at_track
      ) {
        showCheckoutError(t("nominate.errPaymentsNotConfigured"));
        return;
      }
    }

    if (
      amountToPay > 0.005 &&
      (method === "stripe" ||
        method === "pay_at_track" ||
        anyOnlineCheckoutAvailable(paymentSettings, club) ||
        paymentSettings.allow_pay_at_track)
    ) {
      setPaymentStarting(true);
      setError("");
      setErrorPlacement("page");
      setFocusSection("");
      try {
        const payload = await buildNominationCheckoutPayload(active, method);
        const { data, error: checkoutError } = await createNominationCheckout(supabase, {
          clubId: event?.club_id ?? club?.id,
          eventId,
          groupId: membership.id,
          clubSlug,
          provider: method,
          amountDue: amountToPay,
          creditApplied,
          currency: "aud",
          payload,
        });
        if (checkoutError) {
          showCheckoutError(checkoutError.message || t("nominate.errCheckoutStart"));
          setPaymentStarting(false);
          return;
        }
        setPaymentMethod(method);
        setPendingCheckoutId(data?.checkoutId || "");
        if (method === "pay_at_track") {
          setPaymentStarting(false);
          return;
        }
        if (data?.redirectUrl) {
          window.location.href = data.redirectUrl;
          return;
        }
        showCheckoutError(data?.error || t("nominate.errCheckoutStart"));
      } catch (err) {
        showCheckoutError(err?.message || t("nominate.errCheckoutStart"));
      }
      setPaymentStarting(false);
      return;
    }

    setError("");
    setErrorPlacement("page");
    setFocusSection("");
    setPaymentMethod(method);
    setPaymentSettledForDue(amountToPay);
    setPaymentConfirmed(true);
  }

  function cancelNominationEdits() {
    if (!eventId || !membership?.id) return;
    clearNominateDraft(eventId, membership.id);
    setFamilyEditorOpen(false);
    setFamilyEditorDriverId("");
    familyEditorBaselineRef.current = null;
    setPaymentConfirmed(false);
    setPaymentMethod("");
    setPaymentSettledForDue(null);
    setPendingCheckoutId("");
    setError("");
    setErrorPlacement("page");
    setFocusSection("");
    setNominationReloadToken((token) => token + 1);
  }

  async function confirmPaymentAndNominations({ withdrawAll = false } = {}) {
    if (isEventCancelled(event)) return showCheckoutError(t("nominate.eventCancelled"));
    if (!membership?.id) return showCheckoutError(t("nominate.errMembershipUnavailable"));
    const active = withdrawAll
      ? []
      : drivers
          .map((driver) => ({ driver, selection: selections[driver.id] || emptySelection() }))
          .filter(({ selection }) => hasNominationActivity(selection));
    const withdrawingAll = withdrawAll || isWithdrawingAllNominations(active);
    if (!withdrawingAll) {
      if (amountToPay > 0.005 && paymentMethod === "stripe") {
        return showCheckoutError(t("nominate.errPayBalanceFirst", { amount: money(amountToPay) }));
      }
      if (amountToPay > 0.005 && paymentMethod === "pay_at_track") {
        if (!pendingCheckoutId) {
          return showCheckoutError(t("nominate.errPayBalanceFirst", { amount: money(amountToPay) }));
        }
      }
      if (amountToPay > 0.005 && !paymentConfirmed && paymentMethod !== "pay_at_track") {
        return showCheckoutError(t("nominate.errPayBalanceFirst", { amount: money(amountToPay) }));
      }
    }
    if (!active.length && !withdrawingAll) {
      return showCheckoutError(t("nominate.errSelectClassOrPractice"), "classes");
    }
    const rcraErr = rcraCheckoutError(withdrawingAll);
    if (rcraErr) return showCheckoutError(rcraErr.message, rcraErr.section);
    if (!withdrawingAll && codeOfConduct.required && !codeOfConductAccepted) {
      return showCheckoutError(t("nominate.errCodeOfConduct"), "conduct");
    }

    for (const { selection } of active) {
      const limitErr = validateDriverClassSelections(event, selection, trackClassIds);
      if (limitErr) return showCheckoutError(limitErr, "classes");
    }
    const purchaseErr = validateActiveDriversPurchases(active);
    if (purchaseErr) return showCheckoutError(purchaseErr.message, purchaseErr.section);

    for (const { driver } of active) {
      let driverClasses = [];
      const policy = resolveDriverProfilePolicy(club);
      const needsClasses =
        policy.require_transponder_per_class ||
        (policy.required_before_nominate || []).includes("transponder");
      if (needsClasses) {
        const { data: classRows } = await supabase
          .from("driver_classes")
          .select("transponder_number")
          .eq("driver_id", driver.id);
        driverClasses = classRows || [];
      }
      const block = driverNominationBlockReason(
        club,
        driver,
        driverClasses,
        t,
        accessContextForDriver(driver.id)
      );
      if (block) return showCheckoutError(block);
    }

    for (const { selection } of active) {
      for (const classId of selectedClassIds(selection)) {
        const usage = classUsage(classId);
        if (usage && usage.taken > usage.limit) {
          return showCheckoutError(
            t("nominate.errClassFull", {
              className: classMap.get(classId) || t("nominate.errClassFallback"),
            }),
            "classes"
          );
        }
      }
    }

    if (paymentMethod === "pay_at_track" && pendingCheckoutId) {
      setSaving(true);
      setError("");
      const { error: finalizeError } = await finalizePayAtTrackCheckout(supabase, {
        checkoutId: pendingCheckoutId,
      });
      setSaving(false);
      if (finalizeError) {
        return showCheckoutError(finalizeError.message || t("nominate.errPayAtTrackFinalize"));
      }
      if (clubMessageNote.trim()) {
        const messageClubId = event?.club_id ?? club?.id;
        await sendMemberClubMessage({
          clubId: messageClubId,
          membershipId: membership.id,
          eventId,
          body: clubMessageNote.trim(),
          senderUserId: user?.id,
        });
      }
      clearNominateDraft(eventId, membership.id);
      setSaved(true);
      navigate(`/${clubSlug}/app/nominations`);
      return;
    }

    setSaving(true);
    setError("");
    setErrorPlacement("page");
    setFocusSection("");

    const affiliatedClubName =
      showRcraAffiliationSection && !rcraNonMember && affiliatedClubId
        ? rcraClubs.find((item) => item.id === affiliatedClubId)?.name || null
        : null;
    const rcraIndemnityAt =
      showRcraAffiliationSection && rcraNonMember && nonRcraIndemnityAccepted
        ? new Date().toISOString()
        : null;
    const markPaid =
      amountToPay <= 0.005 && (paymentConfirmed || priorHouseholdPaid > 0.005);
    const checkoutBreakdownAtSave = householdCheckoutBreakdown();
    const creditClubId = event?.club_id ?? club?.id;
    const creditToIssue =
      withdrawingAll && active.length === 0
        ? moneyAmount(Math.max(0, priorHouseholdPaid - (withdrawAll ? 0 : householdTotal)))
        : reductionCredit;

    const { data: existing } = await supabase.from("nominations").select("id").eq("event_id", eventId).eq("group_id", membership.id);
    const existingIds = (existing || []).map((item) => item.id);
    if (existingIds.length) {
      await supabase.from("nomination_entries").delete().in("nomination_id", existingIds);
      await supabase.from("nominations").delete().in("id", existingIds);
    }

    async function issueReductionCreditAndNotify() {
      if (!(creditClubId && membership?.id && creditToIssue > 0.005)) return;
      const schedule = creditRefundSchedule || (await fetchCreditRefundSchedule(supabase, club));
      const creditErr = await insertNominationCredit({
        group_id: membership.id,
        club_id: creditClubId,
        amount: creditToIssue,
        source_event_id: eventId,
        notes: `Credit from reduced nomination (${event?.name || eventId})`,
        refund_deadline: schedule?.refundDeadline ? schedule.refundDeadline.toISOString() : null,
        expires_at: schedule?.expiresAt ? schedule.expiresAt.toISOString() : null,
      });
      if (creditErr) console.error("Error issuing nomination credit:", creditErr);
      await notifyNominationCredit({
        supabase,
        club,
        clubSlug,
        event,
        membershipId: membership.id,
        userId: user?.id,
        amount: creditToIssue,
        schedule,
        senderUserId: user?.id,
      });
    }

    if (withdrawingAll) {
      await issueReductionCreditAndNotify();
      setSaving(false);
      clearNominateDraft(eventId, membership.id);
      setSaved(true);
      navigate(`/${clubSlug}/app/nominations`);
      return;
    }

    const { data: nominations, error: nominationError } = await supabase
      .from("nominations")
      .insert(
        active.map(({ driver, selection }) => {
          const practiceMeta = practiceMetaForSelection(selection);
          return {
            event_id: eventId,
            driver_id: driver.id,
            group_id: membership.id,
            club_id: event?.club_id ?? club?.id ?? driver.club_id,
            total_fee: driverTotal(driver),
            paid: markPaid,
            merchandise: {
              merch: sanitizeSelectionMerch(merchandise, selection, driver.id, merchLimitContext),
              addons: selection.addons,
              requirements: requirementSelections,
              payment_method: paymentMethod,
              practice_days: practiceMeta.practice_days,
              practice_class_ids: practiceMeta.practice_class_ids,
              affiliated_club_name: affiliatedClubName,
              affiliated_rcra_club_id:
                showRcraAffiliationSection && !rcraNonMember ? affiliatedClubId || null : null,
              rcra_non_member: showRcraAffiliationSection && rcraNonMember === true,
              rcra_non_member_indemnity_accepted:
                showRcraAffiliationSection && rcraNonMember && nonRcraIndemnityAccepted === true,
              rcra_non_member_indemnity_accepted_at: rcraIndemnityAt,
              code_of_conduct_accepted: codeOfConductAccepted === true,
              code_of_conduct_accepted_at: codeOfConductAccepted ? new Date().toISOString() : null,
              selection_snapshot: nominationSelectionSnapshot(selection),
              prior_household_paid: priorHouseholdPaid,
              household_amount_due: amountToPay,
              nomination_credit_amount: reductionCredit,
              credit_applied: creditApplied,
              household_paid_total: markPaid ? householdTotal : priorHouseholdPaid,
              paid_checkout_breakdown: checkoutBreakdownAtSave,
            },
          };
        })
      )
      .select("id, driver_id");

    if (nominationError || !nominations) {
      showCheckoutError(nominationError?.message || t("nominate.errSaveNominations"));
      setSaving(false);
      return;
    }

    const entries = [];
    nominations.forEach((nomination) => {
      const selection = selections[nomination.driver_id] || emptySelection();
      const classRows = buildNominationEntries(selection);
      classRows.forEach((row) => {
        entries.push({ nomination_id: nomination.id, ...row });
      });
      if (preferenceEnabled && !event.is_multi_day && selection.preference) {
        entries.push({
          nomination_id: nomination.id,
          class_id: selection.preference,
          is_preference: true,
          order_index: classRows.length + 1,
        });
      }
      if (preferenceEnabled && event.is_multi_day) {
        const dayCount = (event.days || event.classes_by_day || []).length;
        let prefOrder = classRows.length + 1;
        for (let dayIndex = 0; dayIndex < dayCount; dayIndex += 1) {
          const classId = selection.preferencesByDay?.[dayIndex];
          if (!classId || !selection.racingDays?.[dayIndex]) continue;
          entries.push({
            nomination_id: nomination.id,
            class_id: classId,
            is_preference: true,
            order_index: prefOrder,
          });
          prefOrder += 1;
        }
      }
    });

    const { error: entryError } = await supabase.from("nomination_entries").insert(entries);

    if (!entryError && creditClubId && membership?.id) {
      if (reductionCredit > 0.005) {
        await issueReductionCreditAndNotify();
      }
      if (creditApplied > 0.005) {
        const applyErr = await insertNominationCredit({
          group_id: membership.id,
          club_id: creditClubId,
          amount: -creditApplied,
          applied_event_id: eventId,
          notes: `Credit applied to nomination (${event?.name || eventId})`,
        });
        if (applyErr) console.error("Error applying nomination credit:", applyErr);
      }
    }

    const hostClubId = event?.club_id ?? club?.id;
    const driverClassesToUpdate = [];
    active.forEach(({ driver, selection }) => {
      const rowClubId = hostClubId ?? driver.club_id;
      if (!rowClubId) return;
      const classIdSet = new Set([
        ...Object.keys(selection.transponders || {}),
        ...Object.keys(selection.chassisManufacturers || {}),
      ]);
      for (const classId of classIdSet) {
        if (!classId) continue;
        driverClassesToUpdate.push({
          driver_id: driver.id,
          club_id: rowClubId,
          class_id: classId,
          transponder_number: selection.transponders?.[classId] ?? "",
          chassis_manufacturer: String(selection.chassisManufacturers?.[classId] ?? "").trim(),
        });
      }
    });
    if (driverClassesToUpdate.length > 0) {
      const enriched = [];
      for (const row of driverClassesToUpdate) {
        const sanitized = sanitizeTransponderNumber(row.transponder_number);
        const invId = sanitized ? await ensureTransponderNumber(sanitized) : null;
        enriched.push({
          ...row,
          transponder_number: sanitized,
          user_transponder_id: invId,
        });
      }
      let { error: upsertError } = await supabase
        .from("driver_classes")
        .upsert(enriched, { onConflict: ["driver_id", "class_id"] });
      if (upsertError && String(upsertError.message || "").includes("user_transponder_id")) {
        ({ error: upsertError } = await supabase.from("driver_classes").upsert(
          enriched.map(({ user_transponder_id: _u, ...rest }) => rest),
          { onConflict: ["driver_id", "class_id"] }
        ));
      }
      if (upsertError) console.error("Error upserting transponder numbers:", upsertError);
    }

    if (!entryError && clubMessageNote.trim()) {
      const messageClubId = event?.club_id ?? club?.id;
      const { error: messageError } = await sendMemberClubMessage({
        clubId: messageClubId,
        membershipId: membership.id,
        eventId,
        body: clubMessageNote.trim(),
        senderUserId: user?.id,
      });
      if (messageError) {
        console.error("Error sending club message:", messageError);
      }
    }

    setSaving(false);
    if (entryError) return showCheckoutError(entryError.message || t("nominate.errSaveEntries"));
    clearNominateDraft(eventId, membership.id);
    setSaved(true);
    navigate(`/${clubSlug}/app/nominations`);
  }

  function classOptions(ids, currentValue, takenIds = [], { ignoreEntryLimits } = {}) {
    return ids
      .filter((id) => id === currentValue || !takenIds.includes(id))
      .filter((id) => ignoreEntryLimits || !classOptionDisabled(id, currentValue))
      .map((id) => ({
        value: id,
        label: classOptionLabel(id),
      }));
  }

  const awaitingNominationHydration =
    Boolean(eventId && membership?.id && event && !loadingDrivers && drivers.length > 0 && !hydrationReady);

  if (loading || loadingDrivers || awaitingNominationHydration) {
    return (
      <div style={{ minHeight: "100vh", background: palette?.background || "#ffffff" }}>
        <PageTitle icon={ClipboardDocumentCheckIcon} title={t("nominate.title")} style={{ color: brand }} />
        <div style={{ padding: "40px", textAlign: "center", color: "#666", fontSize: "14px" }}>{t("nominate.loadingForm")}</div>
      </div>
    );
  }

  if (!event) {
    return (
      <div style={{ minHeight: "100vh", background: palette?.background || "#ffffff" }}>
        <PageTitle icon={ClipboardDocumentCheckIcon} title={t("nominate.title")} style={{ color: brand }} />
        <div style={{ padding: "40px", textAlign: "center", color: "#666", fontSize: "14px" }}>{t("nominate.eventNotFound")}</div>
      </div>
    );
  }

  if (isEventCancelled(event)) {
    return (
      <div style={{ minHeight: "100vh", background: palette?.background || "#ffffff" }}>
        <PageTitle icon={ClipboardDocumentCheckIcon} title={t("nominate.title")} style={{ color: brand }} />
        <div style={{ padding: "40px", textAlign: "center", color: "#666", fontSize: "14px" }}>
          <p>{t("nominate.eventCancelled")}</p>
          <Button
            variant="primary"
            className="mt-4"
            onClick={() => navigate(`/${clubSlug}/app/events/${event.id}`)}
          >
            {t("nominate.back")}
          </Button>
        </div>
      </div>
    );
  }

  if (membership?.id && drivers.length === 0 && user?.id && club?.id) {
    return (
      <EventNominateDriverGate
        userId={user.id}
        clubId={club.id}
        club={club}
        clubSlug={club?.slug}
        membership={membership}
        driversAtClub={drivers}
        onDriverReady={refreshDrivers}
      />
    );
  }

  const days = event.is_multi_day ? event.days || [] : [{ date: event.event_date, label: "" }];
  const eventClassLimit = getEventClassLimit(event);
  const dayClassLimit = getDayClassLimit(event);
  const primaryDate = formatEventDate(event);
  const eventTypeLabel = event.event_type
    ? event.event_type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : "";
  const familyCommittedDrivers = drivers.filter((d) =>
    driverHasSavedNomination(d.id)
  );
  const familyDriversPendingNomination = drivers.filter(
    (d) => !driverHasSavedNomination(d.id)
  );
  const editorDriver = isFamily
    ? drivers.find((d) => d.id === familyEditorDriverId) || null
    : drivers.find((d) => d.id === selectedDriverId) || drivers[0] || null;
  const showDriverEditor = isFamily ? familyEditorOpen && !!editorDriver : !!editorDriver;
  const showCheckoutSections =
    hadPaidNominations || (isFamily ? familyCommittedDrivers.length > 0 : !!editorDriver);
  const selectedDriver = showDriverEditor ? editorDriver : null;
  const selection = selectedDriver ? selections[selectedDriver.id] || emptySelection() : emptySelection();
  const classIds = selectedClassIds(selection);
  const pricingBreakdownRows = householdCheckoutBreakdown();
  const editingPaidNomination = hadPaidNominations || priorHouseholdPaid > 0;
  const settledBreakdownRows = paidBreakdownSnapshot.length
    ? paidBreakdownSnapshot
    : editingPaidNomination && amountDue <= 0.005
      ? pricingBreakdownRows
      : [];
  const additionalBreakdownRows = paidBreakdownSnapshot.length
    ? additionalPricingRows(pricingBreakdownRows, paidBreakdownSnapshot)
    : editingPaidNomination && amountDue > 0.005
      ? additionalPricingRows(pricingBreakdownRows, [])
      : [];
  const showSettledBreakdown = editingPaidNomination && settledBreakdownRows.length > 0;
  const showAdditionalBreakdown = editingPaidNomination && additionalBreakdownRows.length > 0;
  const showNewNominationBreakdown = !editingPaidNomination && pricingBreakdownRows.length > 0;
  const confirmSubmitLabel = saving
    ? t("nominate.saving")
    : hadPaidNominations && amountToPay <= 0.005
      ? t("nominate.updateNominations")
      : t("nominate.confirmPaymentNominations");
  const primaryCheckoutActionLabel =
    paymentStarting && paymentMethod === "stripe"
      ? t("nominate.checkoutRedirecting")
      : amountToPay > 0.005
        ? `${editingPaidNomination ? t("nominate.payBalanceStripe") : t("nominate.payWithStripe")} (${money(amountToPay)})`
        : t("nominate.payWithStripe");

  function renderPricingBreakdownRow(row, rowIndex, { readOnly = false } = {}) {
    const editablePurchase = !readOnly && (row.kind === "merch" || row.kind === "addon") && !row.included;
    const removableClass = !readOnly && row.kind === "class" && !!row.classId;
    const rowKey = `${row.kind || row.label}-${row.itemId || row.classId || ""}-${row.lineIndex ?? row.slotIndex ?? rowIndex}-${rowIndex}`;
    return (
      <div key={rowKey}>
        {editablePurchase ? (
          <PurchaseLineEditor
            label={row.label}
            amount={row.amount}
            qty={row.qty}
            maxQty={row.remainingQty ?? numericMaxQty(row.maxQty)}
            brand={brand}
            palette={palette}
            onQtyChange={(next) => {
              if (row.kind === "merch") {
                updateMerchLineQty(row.driverId, row.itemId, row.lineIndex, next, numericMaxQty(row.maxQty));
              } else {
                updateAddonLineQty(row.driverId, row.itemId, row.lineIndex, next, numericMaxQty(row.maxQty));
              }
            }}
            onRemove={() => {
              if (row.kind === "merch") removeMerchLine(row.driverId, row.itemId, row.lineIndex);
              else removeAddonLine(row.driverId, row.itemId, row.lineIndex);
            }}
          />
        ) : (
          <PurchaseLineEditor
            label={row.label}
            amount={row.amount}
            qty={Number(row.qty) > 1 ? row.qty : 1}
            brand={brand}
            palette={palette}
            qtyEditable={false}
            removable={removableClass}
            onRemove={() => removeClassEntry(row.driverId, row)}
          />
        )}
      </div>
    );
  }

  const availableAddOns = selectedDriver ? addonsFor(selection) : [];
  const driverPickerDrivers = selectedDriver
    ? isFamily
      ? drivers.filter(
          (driver) =>
            !driverHasSavedNomination(driver.id) || driver.id === selectedDriver.id
        )
      : drivers
  : [];

  return (
    <div style={{ minHeight: "100vh", background: palette?.background || "#ffffff" }}>
      <PageTitle
        icon={ClipboardDocumentCheckIcon}
        title={t("nominate.title")}
        style={{ color: brand }}
        actions={
          <Button
            variant="primary"
            size="sm"
            className="!py-1 !px-3 !text-xs !rounded-sm flex items-center gap-1"
            onClick={() => navigate(`/${clubSlug}/app/events/${event.id}`)}
          >
            <ArrowLeftIcon className="h-3 w-3" />
            {t("nominate.back")}
          </Button>
        }
      />

      <main className="app-page-main flex justify-center !py-10">
        <div
          className="event-details-content box-border min-w-0 w-full max-w-full"
          style={{
            background: palette?.surface || "#ffffff",
            color: contentText,
            borderRadius: "8px",
            border: `2px solid ${brand}`,
            lineHeight: 1.5,
            padding: "24px",
            position: "relative",
            overflow: "visible",
          }}
        >
          <div style={{ position: "relative", zIndex: 1 }}>
            <div
              className="flex flex-col items-center mb-4 event-logo-header-band"
              style={{
                background: `linear-gradient(180deg, ${brand} 0%, ${palette?.surfaceAlt || "#f9fafb"} 70%)`,
                borderRadius: "8px",
              }}
            >
              <div
                className="border rounded-[10px] overflow-hidden flex items-center justify-center event-logo-hero mb-3 relative"
                style={{ background: palette?.surface || "#ffffff", borderColor: palette?.surfaceBorder || "#e5e7eb" }}
              >
                {logoSrc ? (
                  <img
                    src={logoSrc}
                    alt={richTextToPlainText(event.name)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="w-full h-full bg-[#f0f0f0]" />
                )}
              </div>
              <div
                className="font-semibold text-center leading-tight text-[18px] sm:text-[30px]"
                style={{ color: contentText }}
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(event.name || "", {
                    ADD_ATTR: ["target", "rel"],
                  }),
                }}
              />
            </div>

            <div className="mb-4 md:mb-6">
              {eventTypeLabel && (
                <div className="text-[14px] leading-[1.5] mb-1">
                  <strong>{t("nominate.eventType")}</strong> {eventTypeLabel}
                </div>
              )}
              {primaryDate && (
                <div className="text-[14px] leading-[1.5] mb-1">
                  <strong>{t("nominate.when")}</strong> {primaryDate}
                </div>
              )}
              {trackName && (
                <div className="text-[14px] leading-[1.5] mb-1">
                  <strong>{t("nominate.track")}</strong> {trackName}
                </div>
              )}
            </div>

            {error && errorPlacement === "page" && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 mb-4">{error}</div>
            )}

            {Array.isArray(event.days) && event.days.length > 0 && (
              <Section title={t("nominate.schedule")} icon={ClockIcon} brand={brand}>
                <div style={{ marginTop: "-6px" }}>
                  {event.days.map((day, idx) => {
                    const items = [];
                    if (day.gates_open_at) items.push(`${t("nominate.gatesOpen")} ${formatTimeOnly(day.date, day.gates_open_at)}`);
                    if (day.practice_at) items.push(`${t("nominate.practiceStarts")} ${formatTimeOnly(day.date, day.practice_at)}`);
                    if (day.drivers_brief_at) items.push(`${t("nominate.driversBrief")} ${formatTimeOnly(day.date, day.drivers_brief_at)}`);
                    if (day.race_start_at) items.push(`${t("nominate.racingStarts")} ${formatTimeOnly(day.date, day.race_start_at)}`);
                    const heading = dayHeading(day, idx);
                    if (!heading && items.length === 0) return null;
                    return (
                      <div key={idx} style={{ marginBottom: "10px" }}>
                        {heading && (
                          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: "6px", color: contentText }}>{heading}</div>
                        )}
                        {items.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: 14, color: contentText }}>
                            {items.map((text, i) => (
                              <div key={i} style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                <span
                                  style={{
                                    width: "6px",
                                    height: "6px",
                                    backgroundColor: brand,
                                    borderRadius: "50%",
                                    display: "inline-block",
                                    flexShrink: 0,
                                  }}
                                />
                                <span>{text}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Section>
            )}

            {isFamily && (
              <>
                <hr className="border-surfaceBorder my-6" />
                <Section title={t("nominate.householdNominations")} icon={UserIcon} brand={brand}>
                  <div className="space-y-3">
                    {familyCommittedDrivers.length === 0 && !familyEditorOpen && (
                      <p className="text-sm text-text-muted m-0">{t("nominate.noNominationsYet")}</p>
                    )}
                    {familyCommittedDrivers.map((driver) => {
                      const summary = nominationSummaryLines(driver.id);
                      return (
                        <div
                          key={driver.id}
                          className="rounded-md border p-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
                          style={{
                            borderColor: palette?.surfaceBorder || "#e5e7eb",
                            background: palette?.surfaceAlt || "#f9fafb",
                          }}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-sm">
                              {driver.first_name} {driver.last_name}
                              {driver.is_junior ? juniorParens : ""}
                            </div>
                            {summary.length > 0 && (
                              <ul className="mt-1 mb-0 text-sm text-text-muted list-disc pl-5 space-y-0.5">
                                {summary.map((line, idx) => (
                                  <li key={`${driver.id}-${idx}`}>{line}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2 shrink-0">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="!text-xs"
                              onClick={() => openFamilyEditor(driver.id)}
                            >
                              {t("nominate.editNomination")}
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              className="!text-xs"
                              onClick={() => removeFamilyNomination(driver.id)}
                            >
                              {t("nominate.removeNomination")}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                    {!familyEditorOpen && familyDriversPendingNomination.length > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full sm:w-auto"
                        onClick={() => openFamilyEditor()}
                      >
                        {familyCommittedDrivers.length === 0
                          ? t("nominate.addNomination")
                          : t("nominate.addAnotherNomination")}
                      </Button>
                    )}
                    {!familyEditorOpen &&
                      familyDriversPendingNomination.length === 0 &&
                      familyCommittedDrivers.length > 0 && (
                        <p className="text-sm text-text-muted m-0">{t("nominate.allDriversNominated")}</p>
                      )}
                  </div>
                </Section>
              </>
            )}

            {showDriverEditor && selectedDriver && (
              <>
                <hr className="border-surfaceBorder my-6" />

                <Section title={t("nominate.driver")} icon={UserIcon} brand={brand}>
                  <div className="space-y-4">
                    <div>
                      {driverPickerDrivers.length > 1 ? (
                        <>
                          <label className="block text-sm font-medium mb-1">
                            {t("nominate.selectDriver")}
                          </label>
                          <FilterDropdown
                            value={selectedDriver.id}
                            onChange={(value) => {
                              if (isFamily) {
                                familyEditorBaselineRef.current = JSON.stringify(
                                  selections[value] || emptySelection()
                                );
                                setFamilyEditorDriverId(value);
                              } else {
                                setSelectedDriverId(value);
                              }
                            }}
                            options={driverPickerDrivers.map((driver) => ({
                              value: driver.id,
                              label: `${driver.first_name} ${driver.last_name}${driver.is_junior ? juniorParens : ""}`,
                            }))}
                            ariaLabel={t("nominate.selectDriverAria")}
                            triggerStyleOverrides={{ fontSize: "0.875rem" }}
                          />
                        </>
                      ) : (
                        <div className="rounded-lg border border-border/70 bg-surface-alt/40 px-2.5 py-1.5 flex items-center flex-nowrap gap-x-2 min-h-[2.5rem] max-w-lg">
                          <DriverCountryFlag driver={selectedDriver} />
                          <DriverPermanentNumber driver={selectedDriver} accentColor={brand} />
                          <span className="flex-1 min-w-0 text-sm font-semibold text-text-base leading-tight truncate">
                            {selectedDriver.first_name} {selectedDriver.last_name}
                            {selectedDriver.is_junior ? juniorParens : ""}
                          </span>
                        </div>
                      )}
                      <p className="text-sm mt-2 mb-0">
                        <button
                          type="button"
                          className="underline font-medium"
                          style={{ color: brand, background: "none", border: "none", padding: 0, cursor: "pointer" }}
                          onClick={() =>
                            navigate(`/${clubSlug}/app/profile/drivers/${selectedDriver.id}/edit`, {
                              state: {
                                returnTo: `${location.pathname}${location.search || ""}`,
                              },
                            })
                          }
                        >
                          {t("nominate.editDriver")}
                        </button>
                      </p>
                    </div>
                    {selectedDriver.is_junior && (
                      <div className="text-sm font-medium" style={{ color: brand }}>
                        {t("nominate.juniorPricingNote")}
                      </div>
                    )}
                  </div>
                </Section>

                <Section
                  title={t("nominate.classes")}
                  icon={FlagIcon}
                  brand={brand}
                  id="nominate-focus-classes"
                  highlighted={focusSection === "classes"}
                >
                  <div style={{ marginTop: "-6px" }}>
                    {event.is_multi_day && (eventClassLimit != null || dayClassLimit != null) && (
                      <div style={{ fontSize: 14, marginBottom: 12, display: "flex", flexDirection: "column", gap: 4, color: contentText }}>
                        {eventClassLimit != null && <div>{t("nominate.maxClassesEvent", { count: eventClassLimit })}</div>}
                        {dayClassLimit != null && <div>{t("nominate.maxClassesDay", { count: dayClassLimit })}</div>}
                      </div>
                    )}

                    {event.is_multi_day && (
                      <div className="space-y-3 mb-4">
                        <div className="text-sm font-medium">{t("nominate.daysRacing")}</div>
                        <div className="flex flex-col gap-3">
                          {days.map((day, dayIndex) => {
                            const selected = !!selection.racingDays?.[dayIndex];
                            const dateLabel = formatDayDate(day?.date);
                            const nameLabel = day?.label?.trim() || "";
                            const openPractice = isOpenPracticeDay(event, dayIndex);
                            const dayClassIds = getEffectiveDayClassIds(event, dayIndex, trackClassIds);
                            const slotsPerDay = multiDaySlotsPerDay(event, dayIndex);
                            const daySlots = getDayClassSlots(selection.classesByDay, dayIndex, slotsPerDay);
                            const chosen = daySlots.filter(Boolean);
                            const capacity = dayClassCapacity(event, dayIndex);
                            const visibleFromState = selection.visibleClassSlotsByDay?.[dayIndex] || 0;
                            const visibleSlotCount = Math.max(visibleFromState, chosen.length);
                            const practiceDay = isPracticeDay(event, dayIndex);
                            const canAddClass =
                              remainingClassAddsForDay(event, selection, dayIndex) > 0 &&
                              visibleSlotCount < capacity &&
                              chosen.length >= visibleSlotCount &&
                              chosen.length > 0;
                            const showPreference = preferenceEnabled && shouldShowMultiDayPreference(event, selection, dayIndex);
                            const prefSlotCount = preferenceSlotCountForDay(event, dayIndex);
                            return (
                              <div
                                key={dayIndex}
                                className="rounded-md border p-3 space-y-3"
                                style={{
                                  background: palette?.surfaceAlt || "#f9fafb",
                                  borderColor: palette?.surfaceBorder || "#e5e7eb",
                                }}
                              >
                                <div className="flex items-start gap-3">
                                  <input
                                    type="checkbox"
                                    className="mt-1 h-4 w-4 shrink-0"
                                    checked={selected}
                                    onChange={() => {
                                      const next = !selected;
                                      setDayRacing(selectedDriver.id, dayIndex, next);
                                    }}
                                  />
                                  <div className="min-w-0">
                                    {dateLabel ? <div className="text-sm font-semibold">{dateLabel}</div> : null}
                                    {nameLabel ? (
                                      <div
                                        className="text-sm"
                                        style={{ color: dateLabel ? palette?.textMuted || "#6b7280" : contentText }}
                                      >
                                        {nameLabel}
                                      </div>
                                    ) : !dateLabel ? (
                                      <div className="text-sm font-semibold">{t("nominate.dayN", { n: dayIndex + 1 })}</div>
                                    ) : null}
                                  </div>
                                </div>

                                {selected && openPractice && (
                                  <div className="text-sm" style={{ color: contentText }}>
                                    <p>
                                      {getAllEventAssignedClassIds(event).length > 0
                                        ? t("nominate.practiceEventClassesOnly")
                                        : t("nominate.practiceAllTrackClasses")}
                                    </p>
                                    {dayClassIds.length > 0 && (
                                      <p className="mt-2 text-xs opacity-80">
                                        {t("nominate.classesLabel")} {dayClassIds.map((id) => classMap.get(id) || id).join(", ")}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {selected && !openPractice && visibleSlotCount === 0 && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() =>
                                      updateSelection(selectedDriver.id, (current) => ({
                                        visibleClassSlotsByDay: {
                                          ...(current.visibleClassSlotsByDay || {}),
                                          [dayIndex]: 1,
                                        },
                                      }))
                                    }
                                  >
                                    {t("nominate.selectClasses")}
                                  </Button>
                                )}

                                {selected && !openPractice && visibleSlotCount > 0 && (
                                  <div className="space-y-3">
                                    {Array.from({ length: visibleSlotCount }, (_, slotIndex) => {
                                      const currentValue = daySlots[slotIndex] || "";
                                      return (
                                        <div key={slotIndex} className="space-y-1">
                                          <div className="text-sm font-medium">
                                            {visibleSlotCount > 1 ? t("nominate.classN", { n: slotIndex + 1 }) : t("nominate.class")}
                                          </div>
                                          <div className="driver-class-assignment-row">
                                            <div className="driver-class-assignment-row__class">
                                              <FilterDropdown
                                                value={currentValue}
                                                onChange={(value) => {
                                                  if (value) {
                                                    setDayClass(selectedDriver.id, dayIndex, value, slotIndex);
                                                  }
                                                }}
                                                emptyTriggerLabel={t("nominate.selectClass")}
                                                options={classOptions(
                                                  dayClassIds,
                                                  currentValue,
                                                  chosen.filter((id) => id !== currentValue),
                                                  { ignoreEntryLimits: practiceDay }
                                                )}
                                                ariaLabel={
                                                  visibleSlotCount > 1
                                                    ? t("nominate.classN", { n: slotIndex + 1 })
                                                    : t("nominate.class")
                                                }
                                                triggerStyleOverrides={{ fontSize: "0.875rem" }}
                                              />
                                            </div>
                                            {currentValue ? (
                                              <div className="driver-class-assignment-row__chassis">
                                                <ManufacturerSelect
                                                  compact
                                                  rowSlot
                                                  value={chassisFor(selectedDriver.id, currentValue)}
                                                  options={chassisManufacturerOptions}
                                                  onChange={(value) =>
                                                    updateChassisManufacturer(
                                                      selectedDriver.id,
                                                      currentValue,
                                                      value
                                                    )
                                                  }
                                                  ariaLabel={t("nominate.chassisManufacturer")}
                                                />
                                              </div>
                                            ) : null}
                                            {currentValue ? (
                                              <div className="driver-class-assignment-row__transponder">
                                                <TransponderCombobox
                                                  value={transponderFor(selectedDriver.id, currentValue)}
                                                  suggestions={savedTranspondersFor(selectedDriver.id)}
                                                  onChange={(value) =>
                                                    updateTransponder(selectedDriver.id, currentValue, value)
                                                  }
                                                  ariaLabel={t("nominate.transponderAria")}
                                                />
                                              </div>
                                            ) : null}
                                          </div>
                                          {currentValue ? (
                                            <button
                                              type="button"
                                              className="text-[11px] text-red-600 underline hover:text-red-700 self-start"
                                              style={{
                                                background: "none",
                                                border: "none",
                                                padding: 0,
                                                cursor: "pointer",
                                              }}
                                              onClick={() =>
                                                removeClassEntry(selectedDriver.id, {
                                                  classId: currentValue,
                                                  dayIndex,
                                                  slotIndex,
                                                })
                                              }
                                            >
                                              {t("nominate.removeClass")}
                                            </button>
                                          ) : null}
                                        </div>
                                      );
                                    })}
                                    {canAddClass && (
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() =>
                                          updateSelection(selectedDriver.id, (current) => ({
                                            visibleClassSlotsByDay: {
                                              ...(current.visibleClassSlotsByDay || {}),
                                              [dayIndex]: Math.max(
                                                current.visibleClassSlotsByDay?.[dayIndex] || 0,
                                                visibleSlotCount
                                              ) + 1,
                                            },
                                          }))
                                        }
                                      >
                                        {t("nominate.addClass")}
                                      </Button>
                                    )}
                                  </div>
                                )}

                                {selected && !openPractice && showPreference &&
                                  (() => {
                                    const prefOptions = dayClassIds.filter((id) => !chosen.includes(id));
                                    if (prefOptions.length === 0) return null;
                                    const dayPref = selection.preferencesByDay?.[dayIndex] || "";
                                    return (
                                      <div>
                                        <div className="text-sm font-medium mb-1">
                                          {preferenceOrdinalLabel(prefSlotCount, t)}
                                        </div>
                                        <FilterDropdown
                                          value={dayPref}
                                          onChange={(value) => setDayPreference(selectedDriver.id, dayIndex, value)}
                                          options={[
                                            { value: "", label: t("nominate.noPreference") },
                                            ...prefOptions.map((id) => ({
                                              value: id,
                                              label: classMap.get(id) || id,
                                            })),
                                          ]}
                                          ariaLabel={preferenceOrdinalLabel(prefSlotCount, t)}
                                          triggerStyleOverrides={{ fontSize: "0.875rem" }}
                                        />
                                      </div>
                                    );
                                  })()}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {!event.is_multi_day && (() => {
                      const eventClassIds = clubClasses.map((item) => item.id);
                      const daySlots = (selection.classSlots || []).slice();
                      const chosen = daySlots.filter(Boolean);
                      const visibleFromState = Math.max(0, Number(selection.visibleClassSlots ?? 0) || 0);
                      const visibleSlotCount = Math.min(
                        classLimit,
                        Math.max(visibleFromState, chosen.length)
                      );
                      const canAddClass =
                        chosen.length < classLimit &&
                        visibleSlotCount < classLimit &&
                        chosen.length >= visibleSlotCount &&
                        chosen.length > 0;

                      return (
                        <div className="space-y-3">
                          {eventClassLimit != null && (
                            <div style={{ fontSize: 14, color: contentText }}>
                              {t("nominate.maxClassesDriver", { count: eventClassLimit })}
                            </div>
                          )}
                          {visibleSlotCount === 0 && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                updateSelection(selectedDriver.id, (current) => ({
                                  visibleClassSlots: Math.min(classLimit, 1),
                                }))
                              }
                            >
                              {t("nominate.selectClasses")}
                            </Button>
                          )}
                          {Array.from({ length: visibleSlotCount }, (_, slotIndex) => {
                            const currentValue = daySlots[slotIndex] || "";
                            return (
                              <div key={slotIndex} className="space-y-1">
                                <div className="text-sm font-medium">
                                  {visibleSlotCount > 1 ? t("nominate.classN", { n: slotIndex + 1 }) : t("nominate.class")}
                                </div>
                                <div className="driver-class-assignment-row">
                                  <div className="driver-class-assignment-row__class">
                                    <FilterDropdown
                                      value={currentValue}
                                      onChange={(value) => {
                                        if (value) setClassSlot(selectedDriver.id, slotIndex, value);
                                      }}
                                      emptyTriggerLabel={t("nominate.selectClass")}
                                      options={classOptions(
                                        eventClassIds,
                                        currentValue,
                                        chosen.filter((id) => id !== currentValue)
                                      )}
                                      ariaLabel={
                                        visibleSlotCount > 1
                                          ? t("nominate.classN", { n: slotIndex + 1 })
                                          : t("nominate.class")
                                      }
                                      triggerStyleOverrides={{ fontSize: "0.875rem" }}
                                    />
                                  </div>
                                  {currentValue ? (
                                    <div className="driver-class-assignment-row__chassis">
                                      <ManufacturerSelect
                                        compact
                                        rowSlot
                                        value={chassisFor(selectedDriver.id, currentValue)}
                                        options={chassisManufacturerOptions}
                                        onChange={(value) =>
                                          updateChassisManufacturer(
                                            selectedDriver.id,
                                            currentValue,
                                            value
                                          )
                                        }
                                        ariaLabel={t("nominate.chassisManufacturer")}
                                      />
                                    </div>
                                  ) : null}
                                  {currentValue ? (
                                    <div className="driver-class-assignment-row__transponder">
                                      <TransponderCombobox
                                        value={transponderFor(selectedDriver.id, currentValue)}
                                        suggestions={savedTranspondersFor(selectedDriver.id)}
                                        onChange={(value) =>
                                          updateTransponder(selectedDriver.id, currentValue, value)
                                        }
                                        ariaLabel={t("nominate.transponderAria")}
                                      />
                                    </div>
                                  ) : null}
                                </div>
                                {currentValue ? (
                                  <button
                                    type="button"
                                    className="text-[11px] text-red-600 underline hover:text-red-700 self-start"
                                    style={{
                                      background: "none",
                                      border: "none",
                                      padding: 0,
                                      cursor: "pointer",
                                    }}
                                    onClick={() =>
                                      removeClassEntry(selectedDriver.id, {
                                        classId: currentValue,
                                        slotIndex,
                                      })
                                    }
                                  >
                                    {t("nominate.removeClass")}
                                  </button>
                                ) : null}
                              </div>
                            );
                          })}
                          {canAddClass && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                updateSelection(selectedDriver.id, (current) => ({
                                  visibleClassSlots: Math.min(
                                    classLimit,
                                    Math.max(
                                      Math.max(0, Number(current.visibleClassSlots ?? 0) || 0),
                                      visibleSlotCount
                                    ) + 1
                                  ),
                                }))
                              }
                            >
                              {t("nominate.addClass")}
                            </Button>
                          )}
                        </div>
                      );
                    })()}

                    {preferenceEnabled && !event.is_multi_day && (() => {
                      const chosenSlots = (selection.classSlots || []).filter(Boolean);
                      if (chosenSlots.length < classLimit) return null;
                      const prefOptions = clubClasses.map((item) => item.id).filter((id) => !chosenSlots.includes(id));
                      if (prefOptions.length === 0) return null;
                      const slotsPerDay = classLimit || 1;
                      return (
                      <div className="mt-4">
                        <div className="text-sm font-medium mb-1">{preferenceOrdinalLabel(slotsPerDay, t)}</div>
                        <FilterDropdown
                          value={selection.preference}
                          onChange={(value) => updateSelection(selectedDriver.id, { preference: value })}
                          options={[
                            { value: "", label: t("nominate.noPreference") },
                            ...prefOptions.map((id) => ({ value: id, label: classMap.get(id) || id })),
                          ]}
                          ariaLabel={preferenceOrdinalLabel(slotsPerDay, t)}
                          triggerStyleOverrides={{ fontSize: "0.875rem" }}
                        />
                      </div>
                      );
                    })()}
                  </div>
                </Section>

                {visibleMerchandiseForDriver(selectedDriver.id).length > 0 && (
                  <Section
                    title={t("nominate.merchandise")}
                    icon={ShoppingBagIcon}
                    brand={brand}
                    id="nominate-focus-merchandise"
                    highlighted={focusSection === "merchandise"}
                  >
                    <div className="flex flex-col gap-4 w-full mx-auto">
                      {merchandise.map((item, idx) => {
                        if (
                          !isMerchItemVisibleForDriver(
                            item,
                            idx,
                            selectedDriver.id,
                            merchLimitContext
                          )
                        ) {
                          return null;
                        }
                        const itemId = getMerchItemId(item, idx);
                        const entry = selection.merch[itemId] || selection.merch[item.id];
                        const locked = item.included || item.compulsory;
                        const hasOptions = Array.isArray(item.options) && item.options.length > 0;
                        const maxQty = numericMaxQty(item.max_qty);
                        const multiOption = hasOptions && maxQty > 1;
                        const storedLines = normalizePurchaseLines(entry);
                        const completeLines = storedLines.filter((line) => optionsComplete(item.options, line.options));
                        const currentOptionsReady = optionsComplete(item.options, entry?.options);
                        return (
                          <div
                            key={itemId}
                            className="text-[14px] leading-[1.5] rounded-md p-4 flex flex-col gap-4"
                            style={{
                              background: palette?.surfaceAlt || "#f9fafb",
                              border: `1px solid ${palette?.surfaceBorder || "#e5e7eb"}`,
                              color: contentText,
                            }}
                          >
                            <div
                              className="w-full h-56 border rounded-md overflow-hidden"
                              style={{ background: palette?.surface || "#ffffff", borderColor: palette?.surfaceBorder || "#e5e7eb" }}
                            >
                              {item.photo_url ? (
                                <img src={item.photo_url} alt={item.name} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-xs" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  {t("nominate.noImage")}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-col gap-3 text-sm leading-tight">
                              <div className="font-semibold text-lg text-text-base">{item.name}</div>
                              {item.description && (
                                <div className="text-sm" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  {item.description}
                                </div>
                              )}
                              {item.included ? (
                                <div className="text-green-700 font-medium">{t("nominate.includedInEntry")}</div>
                              ) : item.compulsory ? (
                                <div className="text-red-700 font-medium">{t("nominate.compulsoryItem")}</div>
                              ) : (
                                <div className="text-base">
                                  <strong>{t("nominate.price")}</strong> {item.price ? money(item.price) : "$0.00"}
                                </div>
                              )}
                              {item.max_qty != null && item.max_qty !== "" && (
                                <div className="text-base">
                                  <strong>{t("nominate.maxQty")}</strong> {item.max_qty}
                                </div>
                              )}
                              {numericEntryLimit(item.max_entries) != null && (
                                <div className="text-base" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  <strong>{t("nominate.limited")}</strong>{" "}
                                  {t("nominate.limitedSlots", {
                                    left: remainingMerchEntrySlots(
                                      item,
                                      idx,
                                      merchLimitContext,
                                      selectedDriver.id
                                    ),
                                    max: item.max_entries,
                                  })}
                                </div>
                              )}
                              {hasOptions && (
                                <>
                                  <OptionPicker
                                    groups={item.options}
                                    selected={entry?.options}
                                    committed={completeLines.map((line) => line.options)}
                                    onChange={(group, value) =>
                                      updateMerchOption(selectedDriver.id, itemId, group, value, item.max_qty, item.options)
                                    }
                                    palette={palette}
                                    brand={brand}
                                  />
                                  {((locked && completeLines.length === 0) ||
                                    (Object.values(entry?.options || {}).some(Boolean) && !currentOptionsReady)) && (
                                    <p className="text-sm text-red-600">{t("nominate.chooseOptionsCheckout")}</p>
                                  )}
                                </>
                              )}
                              {storedLines.map((line, lineIndex) => {
                                if (!optionsComplete(item.options, line.options) && hasOptions) return null;
                                const qty = Number(line.qty || 0);
                                const unit = item.included ? 0 : itemUnitPrice(item, line.options);
                                const lineRemaining = Math.max(0, maxQty - (totalLineQty(storedLines) - qty));
                                return (
                                  <PurchaseLineEditor
                                    key={`${optionSignature(line.options)}-${lineIndex}`}
                                    label={itemSelectionLabel(item, line.options)}
                                    amount={unit * qty}
                                    qty={qty}
                                    maxQty={lineRemaining}
                                    brand={brand}
                                    palette={palette}
                                    qtyEditable={!item.included}
                                    removable={!item.included}
                                    onQtyChange={(next) =>
                                      updateMerchLineQty(selectedDriver.id, itemId, lineIndex, next, maxQty)
                                    }
                                    onRemove={() => removeMerchLine(selectedDriver.id, itemId, lineIndex)}
                                  />
                                );
                              })}
                              {multiOption && totalLineQty(storedLines) < maxQty && (
                                <p className="text-sm" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  {t("nominate.selectOptionsAnother", {
                                    current: totalLineQty(storedLines),
                                    max: maxQty,
                                  })}
                                </p>
                              )}
                              {!hasOptions && !item.included && storedLines.length === 0 && (
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-sm font-medium">{t("nominate.quantity")}</span>
                                  <QtyControl
                                    value={0}
                                    min={0}
                                    max={maxQty}
                                    brand={brand}
                                    onChange={(next) =>
                                      updateMerchQty(selectedDriver.id, itemId, next, item.max_qty, entry?.options)
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Section>
                )}

                {availableAddOns.length > 0 && (
                  <Section
                    title={t("nominate.addOns")}
                    icon={PlusCircleIcon}
                    brand={brand}
                    id="nominate-focus-addons"
                    highlighted={focusSection === "addons"}
                  >
                    <div className="flex flex-col gap-4 w-full mx-auto">
                      {availableAddOns.map((addon, idx) => {
                        const addonId = addon.id || `addon-${idx}`;
                        const entry = selection.addons[addonId] || selection.addons[addon.id];
                        const locked = !!addon.required;
                        const hasOptions = Array.isArray(addon.options) && addon.options.length > 0;
                        const maxQty = numericMaxQty(addon.max_qty);
                        const multiOption = hasOptions && maxQty > 1;
                        const storedLines = normalizePurchaseLines(entry);
                        const completeLines = storedLines.filter((line) => optionsComplete(addon.options, line.options));
                        const currentOptionsReady = optionsComplete(addon.options, entry?.options);
                        return (
                          <div
                            key={addonId}
                            className="text-[14px] leading-[1.5] rounded-md p-4 flex flex-col gap-4"
                            style={{
                              background: palette?.surfaceAlt || "#f9fafb",
                              border: `1px solid ${palette?.surfaceBorder || "#e5e7eb"}`,
                              color: contentText,
                            }}
                          >
                            <div
                              className="w-full h-56 border rounded-md overflow-hidden"
                              style={{ background: palette?.surface || "#ffffff", borderColor: palette?.surfaceBorder || "#e5e7eb" }}
                            >
                              {addon.photo_url ? (
                                <img src={addon.photo_url} alt={addon.name} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-xs" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  {t("nominate.noImage")}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-col gap-3 text-sm leading-tight">
                              <div className="font-semibold text-lg text-text-base">{addon.name}</div>
                              {addon.description && (
                                <div className="text-sm" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  {addon.description}
                                </div>
                              )}
                              {addon.required ? (
                                <div className="text-red-700 font-medium">{t("nominate.compulsoryAddOn")}</div>
                              ) : (
                                <div className="text-base">
                                  <strong>{t("nominate.price")}</strong> {addon.price ? money(addon.price) : "$0.00"}
                                </div>
                              )}
                              {addon.max_qty != null && addon.max_qty !== "" && (
                                <div className="text-base">
                                  <strong>{t("nominate.maxQty")}</strong> {addon.max_qty}
                                </div>
                              )}
                              {Array.isArray(addon.classes) && addon.classes.length > 0 && (
                                <div className="text-sm">
                                  <strong>{t("nominate.appliesTo")}</strong>
                                  <ul className="list-disc ml-5 mt-1">
                                    {addon.classes.map((cid) => (
                                      <li key={cid}>{classMap.get(cid) || cid}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {hasOptions && (
                                <>
                                  <OptionPicker
                                    groups={addon.options}
                                    selected={entry?.options}
                                    committed={completeLines.map((line) => line.options)}
                                    onChange={(group, value) =>
                                      updateAddonOption(selectedDriver.id, addonId, group, value, addon.max_qty, addon.options)
                                    }
                                    palette={palette}
                                    brand={brand}
                                  />
                                  {((locked && completeLines.length === 0) ||
                                    (Object.values(entry?.options || {}).some(Boolean) && !currentOptionsReady)) && (
                                    <p className="text-sm text-red-600">{t("nominate.chooseOptionsCheckout")}</p>
                                  )}
                                </>
                              )}
                              {storedLines.map((line, lineIndex) => {
                                if (!optionsComplete(addon.options, line.options) && hasOptions) return null;
                                const qty = Number(line.qty || 0);
                                const unit = itemUnitPrice(addon, line.options);
                                const lineRemaining = Math.max(0, maxQty - (totalLineQty(storedLines) - qty));
                                return (
                                  <PurchaseLineEditor
                                    key={`${optionSignature(line.options)}-${lineIndex}`}
                                    label={itemSelectionLabel(addon, line.options)}
                                    amount={unit * qty}
                                    qty={qty}
                                    maxQty={lineRemaining}
                                    brand={brand}
                                    palette={palette}
                                    onQtyChange={(next) =>
                                      updateAddonLineQty(selectedDriver.id, addonId, lineIndex, next, maxQty)
                                    }
                                    onRemove={() => removeAddonLine(selectedDriver.id, addonId, lineIndex)}
                                  />
                                );
                              })}
                              {multiOption && totalLineQty(storedLines) < maxQty && (
                                <p className="text-sm" style={{ color: palette?.textMuted || "#6b7280" }}>
                                  {t("nominate.selectOptionsAnother", {
                                    current: totalLineQty(storedLines),
                                    max: maxQty,
                                  })}
                                </p>
                              )}
                              {!hasOptions && storedLines.length === 0 && (
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-sm font-medium">{locked ? t("nominate.qtyOne") : t("nominate.quantity")}</span>
                                  {!locked && (
                                    <QtyControl
                                      value={0}
                                      min={0}
                                      max={maxQty}
                                      brand={brand}
                                      onChange={(next) =>
                                        updateAddonQty(selectedDriver.id, addonId, next, addon.max_qty, entry?.options)
                                      }
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Section>
                )}

                {isFamily && (
                  <div className="flex flex-col sm:flex-row gap-2 mt-2">
                    <Button type="button" className="flex-1" onClick={saveFamilyEditor}>
                      {t("nominate.saveNomination")}
                    </Button>
                    <Button type="button" variant="secondary" className="flex-1" onClick={cancelFamilyEditor}>
                      {t("nominate.cancelEditing")}
                    </Button>
                  </div>
                )}
              </>
            )}

            {showCheckoutSections && (
              <>
                {flatRequirements.length > 0 && (
                  <div className="mt-6 space-y-3">
                    <div className="font-semibold text-base">{t("nominate.clubRequirements")}</div>
                    {Object.values(
                      flatRequirements.reduce((groups, requirement) => {
                        if (!groups[requirement.requirementId]) {
                          groups[requirement.requirementId] = { descriptor: requirement.descriptor, items: [] };
                        }
                        groups[requirement.requirementId].items.push(requirement);
                        return groups;
                      }, {})
                    ).map((group) => (
                      <div
                        key={group.items[0].requirementId}
                        className="grid grid-cols-1 md:grid-cols-2 gap-2 border rounded-md p-3"
                        style={{ background: palette?.surface || "#ffffff", borderColor: palette?.surfaceBorder || "#e5e7eb" }}
                      >
                        <div className="font-medium text-sm">{group.descriptor || t("nominate.requirement")}</div>
                        <div className="flex flex-col gap-1">
                          {group.items.map((requirement) => (
                            <label key={requirement.id} className="flex items-start gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={!!requirementSelections[requirement.id]}
                                onChange={() =>
                                  setRequirementSelections((current) => ({ ...current, [requirement.id]: !current[requirement.id] }))
                                }
                              />
                              <span>{requirement.item}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {showRcraAffiliationSection && (
                  <div
                    id="nominate-focus-rcra"
                    className={`mt-6 rounded-md border p-4 space-y-3 ${
                      focusSection === "rcra" ? "border-red-300 bg-red-50 ring-2 ring-red-200" : ""
                    }`}
                    style={
                      focusSection === "rcra"
                        ? undefined
                        : { borderColor: palette?.surfaceBorder || "#e5e7eb" }
                    }
                  >
                    <p className="text-sm font-medium">{t("nominate.rcraAffiliation")}</p>
                    <p className="text-sm text-text-muted">{t("nominate.rcraClubPrompt")}</p>
                    {!rcraNonMember && (
                      <label className="block text-sm">
                        {t("nominate.clubLabel")}
                        <SearchableClubSelect
                          clubs={rcraClubs}
                          selectedClubId={affiliatedClubId}
                          onSelectClub={(clubId) => {
                            setAffiliatedClubId(clubId);
                            setRcraNonMember(false);
                            setNonRcraIndemnityAccepted(false);
                            if (focusSection === "rcra") setFocusSection("");
                          }}
                        />
                      </label>
                    )}
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={rcraNonMember}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setRcraNonMember(checked);
                          if (checked) {
                            setAffiliatedClubId("");
                            setNonRcraIndemnityAccepted(false);
                          }
                          if (focusSection === "rcra") setFocusSection("");
                        }}
                      />
                      <span>{t("nominate.rcraNotMember")}</span>
                    </label>
                    {rcraNonMember && (
                      <label className="flex items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={nonRcraIndemnityAccepted}
                          onChange={(e) => {
                            setNonRcraIndemnityAccepted(e.target.checked);
                            if (focusSection === "rcra") setFocusSection("");
                          }}
                        />
                        <span>{t("nominate.rcraIndemnity")}</span>
                      </label>
                    )}
                  </div>
                )}

                {codeOfConduct.required && (
                  <div
                    id="nominate-focus-conduct"
                    className={`mt-6 rounded-md border p-4 space-y-3 ${
                      focusSection === "conduct" ? "border-red-300 bg-red-50 ring-2 ring-red-200" : ""
                    }`}
                    style={
                      focusSection === "conduct"
                        ? undefined
                        : { borderColor: palette?.surfaceBorder || "#e5e7eb" }
                    }
                  >
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        required
                        checked={codeOfConductAccepted}
                        onChange={(e) => {
                          setCodeOfConductAccepted(e.target.checked);
                          if (focusSection === "conduct") setFocusSection("");
                        }}
                      />
                      <span>
                        {t("nominate.codeOfConductPrefix")}{" "}
                        <a
                          href={codeOfConduct.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium underline"
                          style={{ color: brand }}
                        >
                          {t("nominate.codeOfConductLink")}
                        </a>{t("nominate.codeOfConductSuffix")}
                      </span>
                    </label>
                  </div>
                )}

                <Section title={t("nominate.messageToClub")} icon={ChatBubbleLeftRightIcon} brand={brand}>
                  <p className="text-sm text-text-muted mb-3">{t("nominate.messageHint")}</p>
                  <Textarea
                    label={t("nominate.noteForClub")}
                    value={clubMessageNote}
                    onChange={(e) => setClubMessageNote(e.target.value)}
                    rows={4}
                    placeholder={t("nominate.notePlaceholder")}
                  />
                </Section>

                <Section title={t("nominate.payment")} icon={BanknotesIcon} brand={brand}>
                  <div className="rounded-md p-4 space-y-3" style={{ background: palette?.surfaceAlt || "#f9fafb", border: `1px solid ${palette?.surfaceBorder || "#e5e7eb"}` }}>
                    {(showSettledBreakdown || showAdditionalBreakdown || showNewNominationBreakdown) && (
                      <div className="space-y-3">
                        {showSettledBreakdown && (
                          <div className="space-y-2">
                            <p className="text-sm font-medium text-text-muted">{t("nominate.currentNomination")}</p>
                            {settledBreakdownRows.map((row, rowIndex) =>
                              renderPricingBreakdownRow(row, rowIndex, { readOnly: true })
                            )}
                            <div className="flex items-center justify-between border-t border-surfaceBorder pt-2 text-sm font-semibold text-green-700">
                              <span>{t("nominate.paid")}</span>
                              <span>{money(priorHouseholdPaid)}</span>
                            </div>
                          </div>
                        )}
                        {showAdditionalBreakdown && (
                          <div className="space-y-2 border-t border-surfaceBorder pt-3">
                            <p className="text-sm font-medium text-text-muted">{t("nominate.additionalItems")}</p>
                            {additionalBreakdownRows.map((row, rowIndex) =>
                              renderPricingBreakdownRow(row, rowIndex, { readOnly: false })
                            )}
                          </div>
                        )}
                        {showNewNominationBreakdown && (
                          <div className="space-y-2">
                            {pricingBreakdownRows.map((row, rowIndex) =>
                              renderPricingBreakdownRow(row, rowIndex, { readOnly: false })
                            )}
                          </div>
                        )}
                        {editingPaidNomination && !showSettledBreakdown && priorHouseholdPaid > 0 && (
                          <div className="flex items-center justify-between border-t border-surfaceBorder pt-2 text-sm font-semibold text-green-700">
                            <span>Paid</span>
                            <span>{money(priorHouseholdPaid)}</span>
                          </div>
                        )}
                      </div>
                    )}
                    {editingPaidNomination ? (
                      amountToPay > 0.005 ? (
                        <div className="space-y-2 border-t border-surfaceBorder pt-3">
                          {creditApplied > 0.005 && (
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-text-muted">{t("nominate.accountCreditApplied")}</span>
                              <span>-{money(creditApplied)}</span>
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <p className="text-xl text-text-muted">{t("nominate.total")}</p>
                            <p className="text-xl font-semibold">{money(amountToPay)}</p>
                          </div>
                        </div>
                      ) : reductionCredit > 0.005 ? (
                        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 leading-snug">
                          <p className="font-semibold">{t("nominate.accountCredited", { amount: money(reductionCredit) })}</p>
                          <p className="mt-1">
                            {refundWindowCopy(creditRefundSchedule) || t("nominate.creditFutureNote")}
                          </p>
                        </div>
                      ) : (
                        <p className="text-sm text-green-700">{t("nominate.noAdditionalPayment")}</p>
                      )
                    ) : (
                      <div className="space-y-2 border-t border-surfaceBorder pt-3">
                        {accountCreditBalance > 0.005 && (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-text-muted">{t("nominate.accountCredit")}</span>
                            <span>{money(accountCreditBalance)}</span>
                          </div>
                        )}
                        {creditApplied > 0.005 && (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-text-muted">{t("nominate.creditApplied")}</span>
                            <span>-{money(creditApplied)}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between">
                          <p className="text-xl text-text-muted">{isFamily ? t("nominate.householdTotal") : t("nominate.total")}</p>
                          <p className="text-xl font-semibold">{money(amountToPay)}</p>
                        </div>
                      </div>
                    )}
                    {error && errorPlacement === "checkout" && (
                      <div
                        ref={checkoutErrorRef}
                        className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 mb-4"
                      >
                        {error}
                      </div>
                    )}
                    {checkoutCompleting && (
                      <p className="text-sm text-text-muted mb-3">{t("nominate.checkoutCompleting")}</p>
                    )}
                    {!checkoutReady ? (
                      <div className="flex flex-col gap-3 pt-1">
                        {amountToPay > 0.005 && !showAnyPayButton && (
                          <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 m-0">
                            {t("nominate.errPaymentsNotConfigured")}
                          </p>
                        )}
                        {showAnyPayButton && (
                          <div className="flex flex-wrap gap-3">
                            {showPayStripeButton && (
                              <Button
                                className="flex-1"
                                disabled={paymentStarting || checkoutCompleting}
                                onClick={() => startPayment("stripe")}
                              >
                                {primaryCheckoutActionLabel}
                              </Button>
                            )}
                            {showPayAtTrackButton && (
                              <Button
                                variant="secondary"
                                className="flex-1"
                                disabled={paymentStarting || checkoutCompleting}
                                onClick={() => startPayment("pay_at_track")}
                              >
                                {t("nominate.payAtTrack")}
                              </Button>
                            )}
                          </div>
                        )}
                        {hadPaidNominations && (
                          <div className="flex flex-col sm:flex-row gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              className="flex-1"
                              disabled={saving || saved}
                              onClick={cancelNominationEdits}
                            >
                              {t("nominate.cancelChanges")}
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        {paymentMethod === "pay_at_track" && amountToPay > 0.005 && (
                          <p className="text-sm text-text-muted">{t("nominate.payAtTrackHint")}</p>
                        )}
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <Button
                            type="button"
                            variant="secondary"
                            className="flex-1"
                            disabled={saving || saved}
                            onClick={cancelNominationEdits}
                          >
                            {t("nominate.cancelChanges")}
                          </Button>
                          <Button
                            type="button"
                            className="flex-1"
                            disabled={saving || saved}
                            onClick={() => confirmPaymentAndNominations()}
                          >
                            {confirmSubmitLabel}
                          </Button>
                        </div>
                      </>
                    )}
                    {hadPaidNominations && (
                      <p className="text-center mt-4 mb-0 pt-2 border-t border-surfaceBorder">
                        <button
                          type="button"
                          className="text-xs text-red-600 underline hover:text-red-700 disabled:opacity-50"
                          style={{ background: "none", border: "none", padding: "0.25rem 0.5rem", cursor: "pointer" }}
                          disabled={paymentStarting || checkoutCompleting || saving}
                          onClick={() => setCancelNominationsModalOpen(true)}
                        >
                          {t("nominate.cancelNominations")}
                        </button>
                      </p>
                    )}
                  </div>
                </Section>
              </>
            )}
          </div>
        </div>
      </main>

      <Modal
        open={cancelNominationsModalOpen}
        onClose={() => setCancelNominationsModalOpen(false)}
        title={t("nominate.cancelNominationsTitle")}
        ariaLabelledby="cancel-nominations-modal-title"
      >
        <p className="text-sm text-text-muted mb-5 leading-relaxed m-0">
          {t("nominate.cancelNominationsBody")}
        </p>
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            className="w-full min-h-[2.75rem]"
            onClick={() => setCancelNominationsModalOpen(false)}
          >
            {t("nominate.cancelNominationsKeep")}
          </Button>
          <Button
            type="button"
            variant="danger"
            className="w-full min-h-[2.75rem]"
            disabled={saving}
            onClick={async () => {
              setCancelNominationsModalOpen(false);
              clearAllHouseholdNominations();
              await confirmPaymentAndNominations({ withdrawAll: true });
            }}
          >
            {saving ? t("nominate.saving") : t("nominate.cancelNominationsConfirmAll")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
