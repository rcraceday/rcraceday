import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/supabaseClient";
import { useClub } from "@/app/providers/ClubProvider";
import { mergePaymentSettings } from "@/app/lib/clubPaymentSettings";
import CMSCard from "@cms/CMSCard";
import CMSButton from "@cms/CMSButton";
import CMSInput from "@cms/CMSInput";
import CMSToggle from "@cms/CMSToggle";
import { cmsLayout } from "@cms/layout";
import { useTranslation } from "@/app/i18n/I18nContext";

const bannerStyle = (kind) => ({
  padding: "12px 16px",
  borderRadius: "6px",
  backgroundColor: kind === "error" ? "#FEE2E2" : "#DCFCE7",
  color: kind === "error" ? "#991B1B" : "#166534",
  fontSize: "14px",
});

export default function PaymentSettingsCard({ club }) {
  const { t } = useTranslation();
  const { refreshClub } = useClub();
  const [publicForm, setPublicForm] = useState(() => mergePaymentSettings({}));
  const [stripeSecret, setStripeSecret] = useState("");
  const [stripeWebhook, setStripeWebhook] = useState("");
  const [paypalSecret, setPaypalSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [missingSchema, setMissingSchema] = useState(false);

  useEffect(() => {
    if (!club) return;
    setPublicForm(mergePaymentSettings(club.payment_settings));
    setMissingSchema(false);
  }, [club?.id, club?.payment_settings]);

  useEffect(() => {
    if (!club?.id) return;
    let cancelled = false;
    (async () => {
      const { data, error: credError } = await supabase
        .from("club_payment_credentials")
        .select("stripe_secret_key, stripe_webhook_secret, paypal_client_secret")
        .eq("club_id", club.id)
        .maybeSingle();
      if (cancelled) return;
      if (credError) {
        if (/club_payment_credentials|payment_settings/i.test(credError.message || "")) {
          setMissingSchema(true);
        }
        return;
      }
      if (data?.stripe_secret_key) setStripeSecret(data.stripe_secret_key);
      if (data?.stripe_webhook_secret) setStripeWebhook(data.stripe_webhook_secret);
      if (data?.paypal_client_secret) setPaypalSecret(data.paypal_client_secret);
    })();
    return () => {
      cancelled = true;
    };
  }, [club?.id]);

  const patchPublic = useCallback((key, value) => {
    setPublicForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleSave = async () => {
    if (!club?.id) return;
    setSaving(true);
    setStatus(null);
    setError(null);

    const { error: clubError } = await supabase
      .from("clubs")
      .update({ payment_settings: publicForm })
      .eq("id", club.id);

    if (clubError) {
      if (/payment_settings/i.test(clubError.message || "")) {
        setMissingSchema(true);
      }
      setError(clubError.message || t("admin.paymentSettings.saveFailed"));
      setSaving(false);
      return;
    }

    const credPayload = {
      club_id: club.id,
      stripe_secret_key: stripeSecret.trim() || null,
      stripe_webhook_secret: stripeWebhook.trim() || null,
      paypal_client_secret: paypalSecret.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { error: credError } = await supabase
      .from("club_payment_credentials")
      .upsert(credPayload, { onConflict: "club_id" });

    if (credError) {
      if (/club_payment_credentials/i.test(credError.message || "")) {
        setMissingSchema(true);
      }
      setError(credError.message || t("admin.paymentSettings.saveFailed"));
      setSaving(false);
      return;
    }

    await refreshClub();
    setStatus(t("admin.paymentSettings.saved"));
    setSaving(false);
  };

  return (
    <div style={cmsLayout.stack}>
      {missingSchema && (
        <div style={bannerStyle("error")}>{t("admin.paymentSettings.missingSchema")}</div>
      )}
      {error && <div style={bannerStyle("error")}>{error}</div>}
      {status && <div style={bannerStyle("success")}>{status}</div>}

      <CMSCard titleKey="admin.paymentSettings.checkoutTitle">
        <div style={cmsLayout.stackDense}>
          <p style={cmsLayout.hint}>{t("admin.paymentSettings.checkoutHint")}</p>
          <div style={cmsLayout.toggleGroup}>
            <CMSToggle
              label={t("admin.paymentSettings.allowPayAtTrack")}
              checked={publicForm.allow_pay_at_track === true}
              onChange={(checked) => patchPublic("allow_pay_at_track", checked)}
            />
            <CMSToggle
              label={t("admin.paymentSettings.stripeEnabled")}
              checked={publicForm.stripe_enabled === true}
              onChange={(checked) => patchPublic("stripe_enabled", checked)}
            />
            <CMSToggle
              label={t("admin.paymentSettings.paypalEnabled")}
              checked={publicForm.paypal_enabled === true}
              onChange={(checked) => patchPublic("paypal_enabled", checked)}
            />
          </div>
          <CMSInput
            label={t("admin.paymentSettings.stripePublishableKey")}
            value={publicForm.stripe_publishable_key}
            onChange={(value) => patchPublic("stripe_publishable_key", value)}
            placeholder="pk_test_..."
          />
          <CMSInput
            label={t("admin.paymentSettings.paypalClientId")}
            value={publicForm.paypal_client_id}
            onChange={(value) => patchPublic("paypal_client_id", value)}
            placeholder={t("admin.paymentSettings.paypalClientIdPlaceholder")}
          />
        </div>
      </CMSCard>

      <CMSCard titleKey="admin.paymentSettings.secretsTitle">
        <div style={cmsLayout.stackDense}>
          <p style={cmsLayout.hint}>{t("admin.paymentSettings.secretsHint")}</p>
          <CMSInput
            label={t("admin.paymentSettings.stripeSecretKey")}
            value={stripeSecret}
            onChange={setStripeSecret}
            type="password"
            placeholder="sk_test_..."
          />
          <CMSInput
            label={t("admin.paymentSettings.stripeWebhookSecret")}
            value={stripeWebhook}
            onChange={setStripeWebhook}
            type="password"
            placeholder="whsec_..."
          />
          <CMSInput
            label={t("admin.paymentSettings.paypalClientSecret")}
            value={paypalSecret}
            onChange={setPaypalSecret}
            type="password"
          />
          <p style={cmsLayout.hint}>{t("admin.paymentSettings.webhookUrlHint")}</p>
        </div>
      </CMSCard>

      <CMSButton onClick={handleSave} disabled={saving}>
        {saving ? t("admin.paymentSettings.saving") : t("admin.paymentSettings.save")}
      </CMSButton>
    </div>
  );
}