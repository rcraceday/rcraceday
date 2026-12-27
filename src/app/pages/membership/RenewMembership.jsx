// src/app/pages/membership/RenewMembership.jsx

import { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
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

  /* ------------------------------------------------------------
     GROUP + SORT PRODUCTS BY TYPE
     ORDER: Full → Half (Jan–Jun) → Half (Jul–Dec)
  ------------------------------------------------------------ */
  const types = [...new Set(products.map((p) => p.type))];

  const productsByType = types.reduce((acc, type) => {
    acc[type] = products
      .filter((p) => p.type === type)
      .sort((a, b) => {
        // Full year always first
        if (a.duration === "full" && b.duration !== "full") return -1;
        if (b.duration === "full" && a.duration !== "full") return 1;

        // Both half-year → sort by period
        const order = ["Jan–Jun", "Jul–Dec"];
        return order.indexOf(a.period) - order.indexOf(b.period);
      });

    return acc;
  }, {});

  const isLifeMember = membership?.is_life_member === true;
  const renewalSettings = mergeMembershipRenewalSettings(club?.membership_renewal_settings);

  useEffect(() => {
    if (!clubSlug || !membership || loading) return;
    if (isLifeMember) return;
    const params = new URLSearchParams(location.search);
    if (params.get("checkout_id")) return;
    if (membershipDisplayStatus(membership) !== "expired") {
      navigate(`/${clubSlug}/app/membership`, { replace: true });
    }
  }, [clubSlug, membership, loading, isLifeMember, navigate, location.search]);

  const selectedTermPreview =
    selectedProduct && membership
      ? computePurchasedTermDates(selectedProduct, renewalSettings, {
          currentEndDate: membership.end_date,
          action: "renew",
        })
      : null;

  const renewalWindowOpen =
    Boolean(membership?.end_date) &&
    products.some((product) =>
      isMembershipRenewalOpen(renewalSettings, product, new Date(), membership.end_date)
    );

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

            {!loading && membership?.end_date && !renewalWindowOpen && !isLifeMember && (
              <p className="text-sm text-text-muted m-0">
                Renewals for your current term are not open yet. The club will notify you when
                the next renewal window opens.
              </p>
            )}

            {/* LOADING */}
            {loading && (
              <p className="text-sm text-text-muted">Loading membership options…</p>
            )}

            {/* MEMBERSHIP TYPES */}
            {!loading && (
              <div className="space-y-6">
                {types.map((type) => (
                  <div key={type} className="space-y-3">

                    {/* TYPE LABEL */}
                    <h3 className="text-base font-semibold capitalize">
                      {productsByType[type][0]?.name || type}
                    </h3>

                    {/* PRODUCT OPTIONS */}
                    <div className="space-y-3">
                      {productsByType[type].map((product) => {
                        const isSelected = selectedProduct?.id === product.id;
                        const productRenewOpen = isMembershipRenewalOpen(
                          renewalSettings,
                          product,
                          new Date(),
                          membership?.end_date
                        );

                        return (
                          <button
                            key={product.id}
                            type="button"
                            disabled={!productRenewOpen && !isLifeMember}
                            onClick={() => productRenewOpen && setSelectedProduct(product)}
                            className="w-full text-left rounded-md px-5 py-4 transition disabled:opacity-50 disabled:cursor-not-allowed"
                            style={{
                              background: "#FFFFFF",
                              border: `2px solid ${
                                isSelected ? brand : "rgba(0,0,0,0.08)"
                              }`,
                              boxShadow: isSelected
                                ? `0 0 0 3px ${brand}22`
                                : "0 1px 2px rgba(0,0,0,0.06)",
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-text-base">
                                {product.duration === "full"
                                  ? "Full Year"
                                  : "Half Year"}{" "}
                                {product.period ? `(${product.period})` : ""}
                              </span>

                              <span className="text-text-muted text-sm">
                                ${product.price}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {error && <p className="text-sm text-red-500">{error}</p>}

            {selectedTermPreview && (
              <p className="text-sm text-text-muted m-0">
                Renews for{" "}
                <strong>
                  {formatTermRange(
                    selectedTermPreview.start_date,
                    selectedTermPreview.end_date
                  )}
                </strong>
                .
              </p>
            )}

            {isLifeMember && (
              <p className="text-sm text-text-muted">
                You are a life member, so renewal is optional and there is no
                membership fee. You can still pay if you want to support the club.
              </p>
            )}

            {/* CTA */}
            <div className="flex flex-col sm:flex-row justify-end gap-3 pt-2">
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
                disabled={
                  !selectedProduct ||
                  processing ||
                  (!isLifeMember &&
                    selectedProduct &&
                    !isMembershipRenewalOpen(
                      renewalSettings,
                      selectedProduct,
                      new Date(),
                      membership?.end_date
                    ))
                }
                onClick={() => handleRenew()}
              >
                {processing ? "Processing…" : isLifeMember ? "Pay to renew" : "Renew Membership"}
              </Button>
            </div>

          </div>
        </Card>
      </main>
    </div>
  );
}
