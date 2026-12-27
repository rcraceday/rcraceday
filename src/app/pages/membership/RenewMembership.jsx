// src/app/pages/membership/RenewMembership.jsx

import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import { IdentificationIcon } from "@heroicons/react/24/solid";

import { useClub } from "@/app/providers/ClubProvider";
import { useMembership } from "@/app/providers/MembershipProvider";
import useTheme from "@/app/providers/useTheme";

import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";
import { useTranslation } from "@/app/i18n/I18nContext";

import { supabase } from "@/supabaseClient";
import { applyMembership, activateHouseholdMembershipFromProduct } from "@/app/api/membership/membershipAPI";
import { redirectToMembershipCheckoutIfPaid } from "@/app/lib/membershipCheckout";
import {
  computePurchasedTermDates,
  formatTermRange,
  isMembershipRenewalOpen,
  mergeMembershipRenewalSettings,
} from "@/app/lib/membershipRenewalTerms";
import { useAuth } from "@/app/providers/AuthProvider";
import { useMembershipCheckoutReturn } from "@/app/pages/membership/useMembershipCheckoutReturn";
import { membershipDisplayStatus } from "@/app/lib/membershipTermStatus";
import MembershipProductOptionList from "@/app/pages/membership/MembershipProductOptionList";
import MembershipFlowSelectedSummary from "@/app/pages/membership/MembershipFlowSelectedSummary";
import {
  canUpgradeMembershipToFamily,
  membershipProductsForTier,
  membershipTierDisplayName,
  normalizeMembershipProductType,
} from "@/app/pages/profile/householdDriverLimits";

export default function RenewMembership() {
  const { clubSlug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { club } = useClub();
  const { user } = useAuth();
  const { membership, refreshMembership } = useMembership();
  const { checkoutMessage } = useMembershipCheckoutReturn({
    clubSlug,
    onSuccess: refreshMembership,
    successRedirectPath: clubSlug ? `/${clubSlug}/app/membership` : null,
  });
  const { palette } = useTheme();
  const { t } = useTranslation();

  const brand = palette?.primary || "#00438a";

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedProduct, setSelectedProduct] = useState(null);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");

  /* ------------------------------------------------------------
     LOAD MEMBERSHIP PRODUCTS FOR THIS CLUB
  ------------------------------------------------------------ */
  useEffect(() => {
    async function loadProducts() {
      if (!club?.id) return;

      setLoading(true);

      const { data, error } = await supabase
        .from("memberships")
        .select("*")
        .eq("club_id", club.id)
        .order("type", { ascending: true });

      if (!error) {
        setProducts((data || []).filter((row) => row.is_active !== false));
      }
      setLoading(false);
    }

    loadProducts();
  }, [club?.id]);

  const householdTier = normalizeMembershipProductType(membership?.membership_type);
  const isLifeMember = membership?.is_life_member === true;
  const renewalSettings = mergeMembershipRenewalSettings(club?.membership_renewal_settings);
  const isExpiredMember =
    !isLifeMember && membershipDisplayStatus(membership) === "expired";

  const tierProductsAll = useMemo(
    () => membershipProductsForTier(products, householdTier),
    [products, householdTier]
  );

  const tierProducts = useMemo(() => {
    if (isLifeMember) return tierProductsAll;
    const now = new Date();
    return tierProductsAll.filter((product) =>
      isMembershipRenewalOpen(
        renewalSettings,
        product,
        now,
        membership?.end_date
      )
    );
  }, [tierProductsAll, isLifeMember, renewalSettings, membership?.end_date]);

  useEffect(() => {
    setSelectedProduct(null);
  }, [householdTier, membership?.id]);

  useEffect(() => {
    if (
      selectedProduct &&
      !tierProducts.some((p) => p.id === selectedProduct.id)
    ) {
      setSelectedProduct(null);
    }
  }, [selectedProduct, tierProducts]);

  const renewalWindowOpen =
    Boolean(membership?.end_date) &&
    (isLifeMember || tierProducts.length > 0 || isExpiredMember);

  useEffect(() => {
    if (!clubSlug || !membership || loading) return;
    if (isLifeMember) return;
    const params = new URLSearchParams(location.search);
    if (params.get("checkout_id")) return;
    const mayStayOnRenew = isExpiredMember || renewalWindowOpen;
    if (!mayStayOnRenew) {
      navigate(`/${clubSlug}/app/membership`, { replace: true });
    }
  }, [
    clubSlug,
    membership,
    loading,
    isLifeMember,
    isExpiredMember,
    renewalWindowOpen,
    navigate,
    location.search,
  ]);

  const selectedTermPreview =
    selectedProduct && membership
      ? computePurchasedTermDates(selectedProduct, renewalSettings, {
          currentEndDate: membership.end_date,
          action: "renew",
        })
      : null;

  const renewTermForProduct = (product) => {
    if (!product || !membership) return null;
    return computePurchasedTermDates(product, renewalSettings, {
      currentEndDate: membership.end_date,
      action: "renew",
    });
  };

  /* ------------------------------------------------------------
     HANDLE RENEW
  ------------------------------------------------------------ */
  const handleRenew = async ({ skipPayment = false } = {}) => {
    if (!skipPayment && !selectedProduct) {
      setError("Please select a membership option.");
      return;
    }

    if (
      !skipPayment &&
      selectedProduct &&
      !isMembershipRenewalOpen(renewalSettings, selectedProduct, new Date(), membership?.end_date)
    ) {
      setError(
        "Renewals for this term are not open yet. You will be notified when the club opens the next renewal window."
      );
      return;
    }

    setProcessing(true);
    setError("");

    if (skipPayment) {
      const { error: updateError } = await supabase
        .from("household_memberships")
        .update({
          status: "active",
        })
        .eq("id", membership.id);

      setProcessing(false);
      if (updateError) {
        setError(updateError.message || "Could not continue as a life member.");
        return;
      }
      await refreshMembership();
      navigate(`/${clubSlug}/app/membership`, { replace: true });
      return;
    }

    const price = Number(selectedProduct.price || 0);
    if (price > 0.005) {
      if (!membership?.id || !club?.id) {
        setProcessing(false);
        setError("Membership or club could not be loaded. Refresh and try again.");
        return;
      }
      const checkout = await redirectToMembershipCheckoutIfPaid(supabase, price, {
        clubId: club.id,
        groupId: membership.id,
        membershipId: membership.id,
        membershipProductId: selectedProduct.id,
        clubSlug,
        action: "renew",
        currency: "aud",
      });
      setProcessing(false);
      if (checkout.redirected) return;
      if (!checkout.skipped && checkout.error) {
        setError(checkout.error);
        return;
      }
      setError("Payment could not be started. Check club Stripe Connect or try again.");
      return;
    }

    const rpcResult = await applyMembership({
      action: "renew",
      membership_id: membership.id,
      membership_product_id: selectedProduct.id,
      club_slug: clubSlug,
    });

    if (rpcResult.error) {
      setError("Something went wrong renewing your membership.");
      setProcessing(false);
      return;
    }

    if (user?.id && membership?.id && club?.id) {
      await activateHouseholdMembershipFromProduct({
        membership_id: membership.id,
        club_id: club.id,
        user_id: user.id,
        product: selectedProduct,
        membership_renewal_settings: renewalSettings,
        current_end_date: membership.end_date,
        action: "renew",
      });
    }

    setProcessing(false);
    await refreshMembership();
    navigate(`/${clubSlug}/app/membership`, { replace: true });
  };

  /* ------------------------------------------------------------
     RENDER
  ------------------------------------------------------------ */
  return (
    <div className="min-h-screen w-full bg-background text-text-base">

      <PageTitle
        icon={IdentificationIcon}
        title={t("membership.renewTitle")}
        style={{ color: brand }}
      />

      {/* MAIN */}
      <main className="app-page-main space-y-8">
        {checkoutMessage && (
          <p className="text-sm text-text-muted text-center">{checkoutMessage}</p>
        )}

        {/* CARD */}
        <Card
          noPadding
          className="w-full rounded-xl shadow-sm overflow-hidden !p-0 !pt-0"
          style={{
            border: `2px solid ${brand}`,
            background: "white",
          }}
        >
          {/* BLUE HEADER BAR */}
          <div
            className="px-5 py-3"
            style={{ background: brand, color: "white" }}
          >
            <h2 className="text-base font-semibold">
              Choose Your Membership
            </h2>
          </div>

          {/* BODY */}
          <div className="p-6 space-y-6">

            {!loading && isExpiredMember && membership?.end_date && !renewalWindowOpen && (
              <p className="text-sm text-text-muted m-0">
                Renewals for your current term are not open yet. The club will notify you when
                the next renewal window opens.
              </p>
            )}

            {!loading && isExpiredMember && renewalWindowOpen && (
              <p className="membership-flow-callout">{t("membershipUi.renewExpiredLead")}</p>
            )}

            {!loading &&
              !isExpiredMember &&
              membership?.start_date &&
              membership?.end_date && (
                <p className="membership-flow-callout">
                  {t("membershipUi.renewCurrentTerm", {
                    term: formatTermRange(membership.start_date, membership.end_date),
                  })}
                </p>
              )}

            {!loading && renewalWindowOpen && !selectedProduct && !isExpiredMember && (
              <p className="text-sm text-text-muted m-0">{t("membershipUi.renewChooseBelow")}</p>
            )}

            {!loading && selectedTermPreview && selectedProduct && (
              <MembershipFlowSelectedSummary
                clubId={club?.id}
                term={selectedTermPreview}
                product={selectedProduct}
              />
            )}

            {loading && (
              <p className="text-sm text-text-muted">Loading membership options…</p>
            )}

            {!loading && tierProducts.length > 0 && (
              <div className="space-y-4">
                <h3 className="membership-flow-tier-title">
                  {tierProducts[0]?.name ||
                    membershipTierDisplayName(householdTier)}
                </h3>

                <MembershipProductOptionList
                  club={club}
                  products={tierProducts}
                  selectedProductId={selectedProduct?.id}
                  onSelect={setSelectedProduct}
                  termCaption={t("membershipUi.renewTermOnOption")}
                  termLabelForProduct={(product) => {
                    const term = renewTermForProduct(product);
                    return term
                      ? formatTermRange(term.start_date, term.end_date)
                      : null;
                  }}
                />
              </div>
            )}

            {!loading && tierProducts.length === 0 && (
              <p className="text-sm text-text-muted m-0">
                {t("membershipUi.renewNoProductsForTier")}
              </p>
            )}

            {error && <p className="text-sm text-red-500">{error}</p>}

            {isLifeMember && (
              <p className="text-sm text-text-muted">
                You are a life member, so renewal is optional and there is no
                membership fee. You can still pay if you want to support the club.
              </p>
            )}

            <div className="membership-flow-footer-actions">
              {canUpgradeMembershipToFamily(membership?.membership_type) ? (
                <Link
                  to={`/${clubSlug}/app/membership/upgrade`}
                  className="membership-flow-footer-link"
                >
                  {t("membershipUi.upgradeFamily")}
                </Link>
              ) : (
                <span />
              )}
              <div className="flex flex-col sm:flex-row justify-end gap-3">
                {isLifeMember && (
                  <Button
                    variant="secondary"
                    className="w-auto px-5 py-2"
                    disabled={processing}
                    onClick={() => handleRenew({ skipPayment: true })}
                  >
                    {processing ? "Saving…" : "Continue without paying"}
                  </Button>
                )}
                <Button
                  className="w-auto px-5 py-2"
                  disabled={!selectedProduct || processing}
                  onClick={() => handleRenew()}
                >
                  {processing
                    ? "Processing…"
                    : isLifeMember
                      ? "Pay to renew"
                      : "Renew Membership"}
                </Button>
              </div>
            </div>

          </div>
        </Card>
      </main>
    </div>
  );
}
