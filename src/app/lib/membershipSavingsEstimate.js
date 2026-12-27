import {
  getEventAnchorDate,
  isPricingFreeEntry,
  normalizeEventPricing,
} from "@/app/pages/admin/events/eventDefaults";
import { isEventCancelled } from "@/app/pages/events/events-sections/helpers";
import { normalizeMembershipProductType } from "@/app/pages/profile/householdDriverLimits";

function parseDay(iso) {
  if (!iso) return null;
  const s = String(iso).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}

function isRacingEvent(event) {
  const type = String(event?.event_type || "").toLowerCase();
  return type !== "practice";
}

/** Events with anchor date in [rangeStart, rangeEnd] inclusive (YYYY-MM-DD). */
export function filterClubEventsInDateRange(events, rangeStart, rangeEnd) {
  const start = parseDay(rangeStart);
  const end = parseDay(rangeEnd);
  if (!start || !end) return [];

  return (events || []).filter((event) => {
    if (event?.is_published === false) return false;
    if (isEventCancelled(event)) return false;
    if (!isRacingEvent(event)) return false;
    const anchor = parseDay(getEventAnchorDate(event));
    if (!anchor) return false;
    return anchor >= start && anchor <= end;
  });
}

export function membershipNominationTierForProduct(product) {
  const tier = normalizeMembershipProductType(product?.type);
  return tier === "junior" ? "junior" : "member";
}

export function nonMemberNominationTierForProduct(product) {
  const tier = normalizeMembershipProductType(product?.type);
  return tier === "junior" ? "junior" : "non_member";
}

/**
 * Racing nomination total for one driver at an event (no practice / preferences).
 * Returns null when pricing cannot be estimated.
 */
export function racingNominationTotalForTier(pricingInput, tierKey, classCount) {
  const pricing = normalizeEventPricing(pricingInput);
  if (isPricingFreeEntry(pricing.global)) return 0;

  const count = Math.max(0, Math.min(Math.floor(Number(classCount) || 0), 4));
  if (count === 0) return 0;

  const mode = pricing.mode || "per_entry";

  if (mode === "tiered") {
    const tier = pricing.tiered?.[tierKey] || {};
    const first = Math.max(0, Number(tier.first_class || 0));
    const additional = Math.max(0, Number(tier.additional_class || 0));
    if (count === 1) return first;
    return first + additional * (count - 1);
  }

  if (mode === "per_entry") {
    const unit = Math.max(0, Number(pricing.global?.[tierKey] || 0));
    return unit * count;
  }

  if (mode === "per_class") {
    const rows = Object.values(pricing.class_prices || {});
    const prices = rows
      .filter((row) => row && !row.free)
      .map((row) => Math.max(0, Number(row[tierKey] || 0)))
      .filter((n) => Number.isFinite(n));
    if (!prices.length) return null;
    const typical = prices.reduce((sum, n) => sum + n, 0) / prices.length;
    return typical * count;
  }

  return null;
}

export function perEventMembershipSavings(pricingInput, product, classCount) {
  const memberTier = membershipNominationTierForProduct(product);
  const guestTier = nonMemberNominationTierForProduct(product);
  const memberTotal = racingNominationTotalForTier(pricingInput, memberTier, classCount);
  const guestTotal = racingNominationTotalForTier(pricingInput, guestTier, classCount);
  if (memberTotal == null || guestTotal == null) return null;
  return Math.max(0, guestTotal - memberTotal);
}

/**
 * @param {object[]} events - club events (published); pricing on each row when set
 * @param {{ start_date: string, end_date: string }} term
 * @param {object} product - membership catalog row
 * @param {Date} [asOf]
 */
export function estimateMembershipTermSavings(events, term, product, asOf = new Date()) {
  const termStart = parseDay(term?.start_date);
  const termEnd = parseDay(term?.end_date);
  if (!termStart || !termEnd || !product) return null;

  const today = parseDay(asOf.toISOString()) || termStart;
  const rangeStart = today > termStart ? today : termStart;

  const inTerm = filterClubEventsInDateRange(events, rangeStart, termEnd);
  let eventList = inTerm;
  let eventCountSource = "scheduled";

  if (eventList.length === 0) {
    const prevYearStart = shiftIsoYear(rangeStart, -1);
    const prevYearEnd = shiftIsoYear(termEnd, -1);
    const prior = filterClubEventsInDateRange(events, prevYearStart, prevYearEnd);
    if (prior.length > 0) {
      eventList = prior;
      eventCountSource = "prior_year";
    }
  }

  const savesOne = [];
  const savesTwo = [];
  for (const event of eventList) {
    const one = perEventMembershipSavings(event?.pricing, product, 1);
    const two = perEventMembershipSavings(event?.pricing, product, 2);
    if (one != null) savesOne.push(one);
    if (two != null) savesTwo.push(two);
  }

  const perEventOne = average(savesOne);
  const perEventTwo = average(savesTwo);

  if (perEventOne == null && perEventTwo == null) {
    return {
      eventCount: eventList.length,
      eventCountSource,
      rangeStart,
      rangeEnd: termEnd,
      perEventOneClass: 0,
      perEventTwoClass: 0,
      totalOneClass: 0,
      totalTwoClass: 0,
      hasPerEventRates: false,
    };
  }

  const eventCount = eventList.length;
  const perTwo = perEventTwo ?? perEventOne ?? 0;
  const perOne = perEventOne ?? 0;

  return {
    eventCount,
    eventCountSource,
    rangeStart,
    rangeEnd: termEnd,
    perEventOneClass: perOne,
    perEventTwoClass: perTwo,
    totalOneClass: perOne * eventCount,
    totalTwoClass: perTwo * eventCount,
    hasPerEventRates: true,
  };
}

function average(nums) {
  if (!nums?.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function shiftIsoYear(isoDay, delta) {
  const d = parseDay(isoDay);
  if (!d) return "";
  const y = Number(d.slice(0, 4)) + delta;
  return `${y}${d.slice(4)}`;
}

export function formatMembershipMoney(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (Math.abs(n - Math.round(n)) < 0.005) return `$${Math.round(n)}`;
  return `$${n.toFixed(2)}`;
}