/** @typedef {{ month: number; day: number }} MonthDay */
/** @typedef {{ renew_open: MonthDay; term_start: MonthDay; term_end: MonthDay }} TermWindowConfig */

export const DEFAULT_MEMBERSHIP_RENEWAL_SETTINGS = {
  full: {
    renew_open: { month: 11, day: 1 },
    term_start: { month: 1, day: 1 },
    term_end: { month: 12, day: 31 },
  },
  half_h1: {
    renew_open: { month: 5, day: 1 },
    term_start: { month: 1, day: 1 },
    term_end: { month: 6, day: 30 },
  },
  half_h2: {
    renew_open: { month: 5, day: 1 },
    term_start: { month: 7, day: 1 },
    term_end: { month: 12, day: 31 },
  },
  reminder_days: [30, 7],
};

function isObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function mergeMonthDay(raw, fallback) {
  if (!isObject(raw)) return { ...fallback };
  const month = Number(raw.month);
  const day = Number(raw.day);
  return {
    month: Number.isFinite(month) && month >= 1 && month <= 12 ? month : fallback.month,
    day: Number.isFinite(day) && day >= 1 && day <= 31 ? day : fallback.day,
  };
}

function mergeTerm(raw, fallback) {
  if (!isObject(raw)) return { ...fallback };
  return {
    renew_open: mergeMonthDay(raw.renew_open, fallback.renew_open),
    term_start: mergeMonthDay(raw.term_start, fallback.term_start),
    term_end: mergeMonthDay(raw.term_end, fallback.term_end),
  };
}

export function mergeMembershipRenewalSettings(raw) {
  const base = DEFAULT_MEMBERSHIP_RENEWAL_SETTINGS;
  if (!isObject(raw)) return JSON.parse(JSON.stringify(base));
  const reminder = Array.isArray(raw.reminder_days)
    ? raw.reminder_days.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
    : base.reminder_days;
  return {
    full: mergeTerm(raw.full, base.full),
    half_h1: mergeTerm(raw.half_h1, base.half_h1),
    half_h2: mergeTerm(raw.half_h2, base.half_h2),
    reminder_days: reminder.length ? reminder : base.reminder_days,
  };
}

export function normalizeHalfPeriod(period) {
  const p = String(period || "").trim();
  if (!p) return "";
  const upper = p.toUpperCase();
  if (upper === "H1" || p === "Jan–Jun" || p === "Jan-Jun") return "H1";
  if (upper === "H2" || p === "Jul–Dec" || p === "Jul-Dec") return "H2";
  return upper;
}

export function productTermKey(product) {
  const duration = String(product?.duration || "full").toLowerCase();
  if (duration === "half") {
    const period = normalizeHalfPeriod(product?.period);
    if (period === "H1") return "half_h1";
    if (period === "H2") return "half_h2";
  }
  return "full";
}

/** Guess catalog-shaped product from household row (for renewal notifications). */
export function inferProductFromMembership(membership, settingsInput) {
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const end = parseIsoDate(membership?.end_date);
  if (end) {
    const y = end.getFullYear();
    const endIso = toIsoDate(end);
    for (const key of ["half_h1", "half_h2", "full"]) {
      const cfg = termConfig(settings, key);
      if (toIsoDate(calendarDate(y, cfg.term_end)) === endIso) {
        if (key === "half_h1") return { duration: "half", period: "H1" };
        if (key === "half_h2") return { duration: "half", period: "H2" };
        return { duration: "full", period: null };
      }
    }
  }
  const duration = String(membership?.duration || "").toLowerCase();
  if (duration === "half" || duration.includes("6")) {
    const period = normalizeHalfPeriod(membership?.period);
    if (period === "H1" || period === "H2") {
      return { duration: "half", period };
    }
    if (end) {
      return { duration: "half", period: end.getMonth() + 1 <= 6 ? "H1" : "H2" };
    }
  }
  return { duration: "full", period: null };
}

function parseIsoDate(value) {
  if (!value) return null;
  const s = String(value).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function localMidnight(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function calendarDate(year, { month, day }) {
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function termConfig(settings, key) {
  return settings[key] || settings.full;
}

/** Do not sell a join for the current term when fewer than this many days remain. */
const MIN_JOIN_REMAINING_DAYS = 30;

function daySpanInclusive(from, to) {
  return Math.round((localMidnight(to) - localMidnight(from)) / 86400000);
}

/** Calendar year for the term a new member should purchase. */
function resolveJoinTermYear(cfg, asOf) {
  const today = localMidnight(asOf);
  let termYear = today.getFullYear();
  let guard = 0;

  while (guard++ < 6) {
    const start = calendarDate(termYear, cfg.term_start);
    const end = calendarDate(termYear, cfg.term_end);

    if (today > localMidnight(end)) {
      termYear += 1;
      continue;
    }

    if (daySpanInclusive(today, end) <= MIN_JOIN_REMAINING_DAYS) {
      termYear += 1;
      continue;
    }

    const nextTermStart = calendarDate(termYear + 1, cfg.term_start);
    const openForNextTerm = renewalOpenDateForPurchasedTerm(cfg, nextTermStart);
    if (today >= localMidnight(openForNextTerm) && today > localMidnight(start)) {
      termYear += 1;
      continue;
    }

    return termYear;
  }

  return termYear;
}

/** First day renewals open for the term the member would purchase (not the product template year alone). */
function renewalOpenDateForPurchasedTerm(cfg, termStart) {
  const y = termStart.getFullYear();
  let openAt = calendarDate(y, cfg.renew_open);
  if (localMidnight(openAt) > localMidnight(termStart)) {
    openAt = calendarDate(y - 1, cfg.renew_open);
  }
  return openAt;
}

/** True when the member may start a paid/free renew for this product (or join with no end date). */
export function isMembershipRenewalOpen(
  settingsInput,
  product,
  asOf = new Date(),
  currentEndDate
) {
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const key = productTermKey(product);
  const cfg = termConfig(settings, key);
  const today = localMidnight(asOf);
  const endCurrent = parseIsoDate(currentEndDate);

  if (!endCurrent) return true;

  if (today > localMidnight(endCurrent)) return true;

  const termDates = computePurchasedTermDates(product, settingsInput, {
    currentEndDate,
    asOf,
    action: "renew",
  });
  const termStart = parseIsoDate(termDates.start_date);
  const termEnd = parseIsoDate(termDates.end_date);
  if (!termStart || !termEnd) return false;

  const openAt = renewalOpenDateForPurchasedTerm(cfg, termStart);
  return today >= localMidnight(openAt) && today <= localMidnight(termEnd);
}

/** True when a new member may purchase this product for the term dates join would apply. */
export function isMembershipJoinOpen(settingsInput, product, asOf = new Date()) {
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const key = productTermKey(product);
  const cfg = termConfig(settings, key);
  const today = localMidnight(asOf);
  const termDates = computePurchasedTermDates(product, settingsInput, {
    currentEndDate: null,
    asOf,
    action: "join",
  });
  const termStart = parseIsoDate(termDates.start_date);
  const termEnd = parseIsoDate(termDates.end_date);
  if (!termStart || !termEnd) return false;
  const openAt = renewalOpenDateForPurchasedTerm(cfg, termStart);
  return today >= localMidnight(openAt) && today <= localMidnight(termEnd);
}

/**
 * Next membership term for a purchase (renew advances to the term after current end_date).
 */
export function computePurchasedTermDates(
  product,
  settingsInput,
  { currentEndDate = null, asOf = new Date(), action = "renew" } = {}
) {
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const key = productTermKey(product);
  const cfg = termConfig(settings, key);
  const today = localMidnight(asOf);
  const endCurrent = parseIsoDate(currentEndDate);

  let termYear = today.getFullYear();
  if (endCurrent && action !== "join") {
    termYear = endCurrent.getFullYear();
  }

  let start = calendarDate(termYear, cfg.term_start);
  let end = calendarDate(termYear, cfg.term_end);

  if (action === "join") {
    termYear = resolveJoinTermYear(cfg, asOf);
    start = calendarDate(termYear, cfg.term_start);
    end = calendarDate(termYear, cfg.term_end);
    return { start_date: toIsoDate(start), end_date: toIsoDate(end) };
  }

  if (action === "renew" && endCurrent) {
    termYear = endCurrent.getFullYear();
    start = calendarDate(termYear, cfg.term_start);
    end = calendarDate(termYear, cfg.term_end);
    if (localMidnight(endCurrent) < localMidnight(start)) {
      termYear -= 1;
      start = calendarDate(termYear, cfg.term_start);
      end = calendarDate(termYear, cfg.term_end);
    }
    termYear += 1;
    start = calendarDate(termYear, cfg.term_start);
    end = calendarDate(termYear, cfg.term_end);
  } else if (!endCurrent) {
    if (today > end) {
      termYear += 1;
      start = calendarDate(termYear, cfg.term_start);
      end = calendarDate(termYear, cfg.term_end);
    }
  }

  return { start_date: toIsoDate(start), end_date: toIsoDate(end) };
}

export function formatTermRange(startDate, endDate, locale) {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (!start || !end) return "";
  const opts = { day: "numeric", month: "short", year: "numeric" };
  return `${start.toLocaleDateString(locale, opts)} – ${end.toLocaleDateString(locale, opts)}`;
}