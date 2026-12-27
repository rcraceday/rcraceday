const DEFAULT_PAYMENT_SETTINGS = {
  allow_pay_at_track: false,
  stripe_enabled: true,
};

function isObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function mergePaymentSettings(raw) {
  if (!isObject(raw)) return { ...DEFAULT_PAYMENT_SETTINGS };
  return {
    ...DEFAULT_PAYMENT_SETTINGS,
    ...raw,
    allow_pay_at_track: raw.allow_pay_at_track === true,
    stripe_enabled: raw.stripe_enabled !== false,
  };
}

export function getPaymentSettings(club) {
  return mergePaymentSettings(club?.payment_settings);
}

export function stripeConnectReady(club, settings) {
  if (!settings?.stripe_enabled) return false;
  return (
    Boolean(club?.stripe_connect_account_id) &&
    club?.stripe_connect_charges_enabled === true
  );
}

/** @deprecated use stripeConnectReady */
export function stripeCheckoutAvailable(settings, club) {
  return stripeConnectReady(club, settings);
}

export function paypalCheckoutAvailable() {
  return false;
}

export function anyOnlineCheckoutAvailable(settings, club) {
  return stripeConnectReady(club, settings);
}