import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import { useClub } from "@/app/providers/ClubProvider";
import { mergePaymentSettings, stripeConnectReady } from "@/app/lib/clubPaymentSettings";
import {
  createConnectAccountLink,
  fetchConnectAccountStatus,
} from "@/app/lib/stripeConnect";
import CMSCard from "@cms/CMSCard";
import CMSButton from "@cms/CMSButton";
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [publicForm, setPublicForm] = useState(() => mergePaymentSettings({}));
  const [connectStatus, setConnectStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const [connectLoading, setConnectLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [missingSchema, setMissingSchema] = useState(false);

  const loadConnectStatus = useCallback(async () => {
    if (!club?.id) return;
    const { data, error: statusError } = await fetchConnectAccountStatus(supabase, {
      clubId: club.id,
    });
    if (statusError) {
      if (/stripe_connect|clubs/i.test(statusError.message || "")) {
        setMissingSchema(true);
      }
      return;
    }
    setConnectStatus(data);
  }, [club?.id]);

  useEffect(() => {
    if (!club) return;
    setPublicForm(mergePaymentSettings(club.payment_settings));
    setMissingSchema(false);
  }, [club?.id, club?.payment_settings]);

  useEffect(() => {
    if (!club?.id) return;
    loadConnectStatus();
  }, [club?.id, loadConnectStatus]);

  useEffect(() => {
    const connectReturn = searchParams.get("connect");
    if (!connectReturn || !club?.id) return;
    loadConnectStatus().finally(() => {
      searchParams.delete("connect");
      setSearchParams(searchParams, { replace: true });
    });
  }, [searchParams, club?.id, loadConnectStatus, setSearchParams]);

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

    await refreshClub({ silent: true });
    setStatus(t("admin.paymentSettings.saved"));
    setSaving(false);
  };

  const startStripeOnboarding = async ({ replaceConnectAccount = false } = {}) => {
    if (!club?.id) return;
    setConnectLoading(true);
    setError(null);
    const { data, error: linkError } = await createConnectAccountLink(supabase, {
      clubId: club.id,
      clubSlug: club.slug,
      replaceConnectAccount,
    });
    setConnectLoading(false);
    if (linkError) {
      setError(linkError.message || t("admin.paymentSettings.connectFailed"));
      return;
    }
    const redirectUrl = typeof data?.url === "string" ? data.url.trim() : "";
    if (!redirectUrl) {
      setError(t("admin.paymentSettings.connectFailed"));
      return;
    }
    try {
      const parsed = new URL(redirectUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setError(t("admin.paymentSettings.connectFailed"));
        return;
      }
      window.location.assign(parsed.href);
    } catch {
      setError(t("admin.paymentSettings.connectFailed"));
    }
  };

  const handleConnectStripe = () => startStripeOnboarding();

  const handleReplaceConnectStripe = async () => {
    if (!club?.id) return;
    const ok = window.confirm(t("admin.paymentSettings.connectReplaceConfirm"));
    if (!ok) return;
    await startStripeOnboarding({ replaceConnectAccount: true });
  };

  const clubForPayments =
    club && connectStatus
      ? {
          ...club,
          stripe_connect_charges_enabled: connectStatus.chargesEnabled,
          stripe_connect_account_id:
            connectStatus.accountId ?? club.stripe_connect_account_id,
        }
      : club;
  const settingsReady = stripeConnectReady(clubForPayments, publicForm);

  const connectLabel = () => {
    if (!connectStatus?.accountId) return t("admin.paymentSettings.connectNotStarted");
    if (connectStatus.chargesEnabled) return t("admin.paymentSettings.connectReady");
    if (connectStatus.detailsSubmitted) return t("admin.paymentSettings.connectPending");
    return t("admin.paymentSettings.connectIncomplete");
  };

  return (
    <div style={cmsLayout.stack}>
      {missingSchema && (
        <div style={bannerStyle("error")}>{t("admin.paymentSettings.missingSchema")}</div>
      )}
      {error && <div style={bannerStyle("error")}>{error}</div>}
      {status && <div style={bannerStyle("success")}>{status}</div>}

      <CMSCard titleKey="admin.paymentSettings.connectTitle">
        <div style={cmsLayout.stackDense}>
          <p style={cmsLayout.hint}>{t("admin.paymentSettings.connectHint")}</p>
          <p style={cmsLayout.hint}>{t("admin.paymentSettings.connectOnboardingHint")}</p>
          <p style={{ fontSize: 14, fontWeight: 600 }}>{connectLabel()}</p>
          {connectStatus?.accountId && (
            <p style={cmsLayout.hint}>
              {t("admin.paymentSettings.connectAccountId", {
                id: connectStatus.accountId,
              })}
            </p>
          )}
          <CMSButton onClick={handleConnectStripe} disabled={connectLoading || settingsReady}>
            {connectLoading
              ? t("admin.paymentSettings.connectLoading")
              : settingsReady
                ? t("admin.paymentSettings.connectComplete")
                : t("admin.paymentSettings.connectButton")}
          </CMSButton>
          {!settingsReady && connectStatus?.accountId && (
            <CMSButton onClick={handleConnectStripe} disabled={connectLoading}>
              {t("admin.paymentSettings.connectContinue")}
            </CMSButton>
          )}
          {connectStatus?.accountId && (
            <CMSButton onClick={handleReplaceConnectStripe} disabled={connectLoading}>
              {t("admin.paymentSettings.connectReplace")}
            </CMSButton>
          )}
        </div>
      </CMSCard>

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
              disabled={!connectStatus?.chargesEnabled}
            />
          </div>
          <p style={cmsLayout.hint}>{t("admin.paymentSettings.platformFeeHint")}</p>
        </div>
      </CMSCard>

      <div style={{ display: "flex", justifyContent: "center" }}>
        <CMSButton onClick={handleSave} disabled={saving}>
          {saving ? t("admin.paymentSettings.saving") : t("admin.paymentSettings.save")}
        </CMSButton>
      </div>
    </div>
  );
}