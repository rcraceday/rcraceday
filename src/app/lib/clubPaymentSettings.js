const DEFAULT_PAYMENT_SETTINGS = {
  allow_pay_at_track: false,
  stripe_enabled: false,
  paypal_enabled: false,
  stripe_publishable_key: "",
  paypal_client_id: "",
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
    stripe_enabled: raw.stripe_enabled === true,
    paypal_enabled: raw.paypal_enabled === true,
    stripe_publishable_key: String(raw.stripe_publishable_key || "").trim(),
    paypal_client_id: String(raw.paypal_client_id || "").trim(),
  };
}

export function getPaymentSettings(club) {
  return mergePaymentSettings(club?.payment_settings);
}

export function stripeCheckoutAvailable(settings) {
  return settings.stripe_enabled && Boolean(settings.stripe_publishable_key);
}

export function paypalCheckoutAvailable(settings) {
  return settings.paypal_enabled && Boolean(settings.paypal_client_id);
}

export function anyOnlineCheckoutAvailable(settings) {
  return stripeCheckoutAvailable(settings) || paypalCheckoutAvailable(settings);
}