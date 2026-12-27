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

function isObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function mergeMonthDay(raw: unknown, fallback: { month: number; day: number }) {
  if (!isObject(raw)) return { ...fallback };
  const month = Number(raw.month);
  const day = Number(raw.day);
  return {
    month: Number.isFinite(month) && month >= 1 && month <= 12 ? month : fallback.month,
    day: Number.isFinite(day) && day >= 1 && day <= 31 ? day : fallback.day,
  };
}

function mergeTerm(raw: unknown, fallback: typeof DEFAULT_MEMBERSHIP_RENEWAL_SETTINGS.full) {
  if (!isObject(raw)) return { ...fallback };
  return {
    renew_open: mergeMonthDay(raw.renew_open, fallback.renew_open),
    term_start: mergeMonthDay(raw.term_start, fallback.term_start),
    term_end: mergeMonthDay(raw.term_end, fallback.term_end),
  };
}

export function mergeMembershipRenewalSettings(raw: unknown) {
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

export function normalizeHalfPeriod(period: string | null | undefined) {
  const p = String(period || "").trim();
  if (!p) return "";
  const upper = p.toUpperCase();
  if (upper === "H1" || p === "Jan–Jun" || p === "Jan-Jun") return "H1";
  if (upper === "H2" || p === "Jul–Dec" || p === "Jul-Dec") return "H2";
  return upper;
}

export function productTermKey(product: {
  duration?: string | null;
  period?: string | null;
}) {
  const duration = String(product?.duration || "full").toLowerCase();
  if (duration === "half") {
    const period = normalizeHalfPeriod(product?.period);
    if (period === "H1") return "half_h1";
    if (period === "H2") return "half_h2";
  }
  return "full";
}

export function inferProductFromMembership(
  membership: {
    end_date?: string | null;
    start_date?: string | null;
    duration?: string | null;
    period?: string | null;
  },
  settingsInput: unknown
) {
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const end = parseIsoDate(membership?.end_date ?? null);
  if (end) {
    const y = end.getFullYear();
    const endIso = toIsoDate(end);
    for (const key of ["half_h1", "half_h2", "full"] as const) {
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

function parseIsoDate(value: string | null | undefined) {
  if (!value) return null;
  const s = String(value).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function localMidnight(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function calendarDate(year: number, parts: { month: number; day: number }) {
  return new Date(year, parts.month - 1, parts.day, 12, 0, 0, 0);
}

function toIsoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function termConfig(
  settings: ReturnType<typeof mergeMembershipRenewalSettings>,
  key: string
) {
  return (settings as Record<string, typeof DEFAULT_MEMBERSHIP_RENEWAL_SETTINGS.full>)[key] ||
    settings.full;
}

const MIN_JOIN_REMAINING_DAYS = 30;

function daySpanInclusive(from: Date, to: Date) {
  return Math.round((localMidnight(to) - localMidnight(from)) / 86400000);
}

function renewalOpenDateForPurchasedTerm(
  cfg: { renew_open: { month: number; day: number }; term_start: { month: number; day: number } },
  termStart: Date
) {
  const y = termStart.getFullYear();
  let openAt = calendarDate(y, cfg.renew_open);
  if (localMidnight(openAt) > localMidnight(termStart)) {
    openAt = calendarDate(y - 1, cfg.renew_open);
  }
  return openAt;
}

function resolveJoinTermYear(
  cfg: {
    renew_open: { month: number; day: number };
    term_start: { month: number; day: number };
    term_end: { month: number; day: number };
  },
  asOf: Date
) {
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

export function isMembershipRenewalOpen(
  settingsInput: unknown,
  product: { duration?: string | null; period?: string | null },
  asOf = new Date(),
  currentEndDate?: string | null
) {
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const key = productTermKey(product);
  const cfg = termConfig(settings, key);
  const today = localMidnight(asOf);
  const endCurrent = parseIsoDate(currentEndDate ?? null);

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

export function isMembershipJoinOpen(
  settingsInput: unknown,
  product: { duration?: string | null; period?: string | null },
  asOf = new Date()
) {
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

export function computePurchasedTermDates(
  product: { duration?: string | null; period?: string | null },
  settingsInput: unknown,
  opts: {
    currentEndDate?: string | null;
    asOf?: Date;
    action?: "join" | "renew" | "upgrade";
  } = {}
) {
  const { currentEndDate = null, asOf = new Date(), action = "renew" } = opts;
  const settings = mergeMembershipRenewalSettings(settingsInput);
  const key = productTermKey(product);
  const cfg = termConfig(settings, key);
  const today = localMidnight(asOf);
  const endCurrent = parseIsoDate(currentEndDate);

  let termYear = today.getFullYear();
  if (endCurrent && action !== "join") termYear = endCurrent.getFullYear();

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
  } else if (!endCurrent && today > end) {
    termYear += 1;
    start = calendarDate(termYear, cfg.term_start);
    end = calendarDate(termYear, cfg.term_end);
  }

  return { start_date: toIsoDate(start), end_date: toIsoDate(end) };
}