// src/app/pages/membership/JoinMembership.jsx

import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { IdentificationIcon } from "@heroicons/react/24/solid";

import { useAuth } from "@/app/providers/AuthProvider";
import { useClub } from "@/app/providers/ClubProvider";
import { useDrivers } from "@/app/providers/DriverProvider";
import { useMembership } from "@/app/providers/MembershipProvider";
import useTheme from "@/app/providers/useTheme";
import {
  allowedMembershipProductTypesFromDrivers,
  membershipJoinDriverNote,
  membershipProductsForTier,
  membershipTierDisplayName,
  normalizeMembershipProductType,
} from "@/app/pages/profile/householdDriverLimits";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";
import { useTranslation } from "@/app/i18n/I18nContext";
import MembershipProductOptionList from "@/app/pages/membership/MembershipProductOptionList";
import MembershipFlowSelectedSummary from "@/app/pages/membership/MembershipFlowSelectedSummary";
import { useMembershipCheckoutReturn } from "@/app/pages/membership/useMembershipCheckoutReturn";

import { supabase } from "@/supabaseClient";
import { applyMembershipJoinAndActivate } from "@/app/api/membership/membershipAPI";
import { redirectToMembershipCheckoutIfPaid } from "@/app/lib/membershipCheckout";
import {
  computePurchasedTermDates,
  formatTermRange,
  isMembershipJoinOpen,
  mergeMembershipRenewalSettings,
} from "@/app/lib/membershipRenewalTerms";

const JOIN_TIER_ORDER = ["adult", "junior", "family"];

export default function JoinMembership() {
  const { clubSlug } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { club } = useClub();
  const { drivers, loadingDrivers } = useDrivers();
  const { membership, loadingMembership, refreshMembership } = useMembership();
  const { checkoutMessage } = useMembershipCheckoutReturn({
    clubSlug,
    onSuccess: refreshMembership,
    successRedirectPath: clubSlug ? `/${clubSlug}/app/membership` : null,
  });
  const { palette } = useTheme();
  const { t } = useTranslation();

  const brand = palette?.primary || "#00438a";
  const renewalSettings = mergeMembershipRenewalSettings(club?.membership_renewal_settings);

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedProduct, setSelectedProduct] = useState(null);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (loadingMembership) return;
    if (membership?.isMember) {
      navigate(`/${clubSlug}/app/membership`, { replace: true });
    }
  }, [loadingMembership, membership?.isMember, clubSlug, navigate]);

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

  const allowedProductTypes = useMemo(
    () => allowedMembershipProductTypesFromDrivers(drivers),
    [drivers]
  );

  const driverJoinNote = useMemo(
    () => membershipJoinDriverNote(drivers),
    [drivers]
  );

  const tierSections = useMemo(() => {
    const now = new Date();
    return JOIN_TIER_ORDER.filter((tier) => allowedProductTypes.has(tier))
      .map((tier) => ({
        tier,
        products: membershipProductsForTier(products, tier).filter((product) =>
          isMembershipJoinOpen(renewalSettings, product, now)
        ),
      }))
      .filter((section) => section.products.length > 0);
  }, [allowedProductTypes, products, renewalSettings]);

  const visibleProducts = useMemo(
    () => tierSections.flatMap((section) => section.products),
    [tierSections]
  );

  const selectedEligibleProduct = useMemo(() => {
    if (!selectedProduct) return null;
    if (!visibleProducts.some((p) => p.id === selectedProduct.id)) return null;
    const normalized = normalizeMembershipProductType(selectedProduct.type);
    if (!allowedProductTypes.has(normalized)) return null;
    return selectedProduct;
  }, [selectedProduct, visibleProducts, allowedProductTypes]);

  useEffect(() => {
    if (
      selectedProduct &&
      !visibleProducts.some((p) => p.id === selectedProduct.id)
    ) {
      setSelectedProduct(null);
    }
  }, [selectedProduct, visibleProducts]);

  const joinTermForProduct = (product) => {
    if (!product) return null;
    return computePurchasedTermDates(product, renewalSettings, {
      currentEndDate: null,
      asOf: new Date(),
      action: "join",
    });
  };

  const selectedTermPreview = selectedEligibleProduct
    ? joinTermForProduct(selectedEligibleProduct)
    : null;

  const handleJoin = async () => {
    if (!selectedEligibleProduct) {
      setError("Please select a membership option.");
      return;
    }

    if (!isMembershipJoinOpen(renewalSettings, selectedEligibleProduct, new Date())) {
      setError(
        "This membership term is not open yet. Choose another option or contact the club."
      );
      return;
    }

    setProcessing(true);
    setError("");

    const price = Number(selectedEligibleProduct.price || 0);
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
        membershipProductId: selectedEligibleProduct.id,
        clubSlug,
        action: "join",
        currency: "aud",
      });
      setProcessing(false);
      if (checkout.redirected) return;
      if (!checkout.skipped && checkout.error) {
        setError(checkout.error);
        return;
      }
    }

    const { error } = await applyMembershipJoinAndActivate({
      club_slug: clubSlug,
      membership_product_id: selectedEligibleProduct.id,
      membership_id: membership?.id,
      club_id: club?.id,
      user_id: user?.id,
      product: selectedEligibleProduct,
      membership_renewal_settings: renewalSettings,
    });

    if (error) {
      setError(error.message || "Something went wrong joining the club.");
      setProcessing(false);
      return;
    }

    await refreshMembership();
    navigate(`/${clubSlug}/app/membership`, { replace: true });
  };

  const optionsLoading = loading || loadingDrivers;
  const hasOptions = tierSections.length > 0;

  return (
    <div className="min-h-screen w-full bg-background text-text-base">

      <PageTitle
        icon={IdentificationIcon}
        title={t("membership.joinTitle")}
        style={{ color: brand }}
      />

      <main className="app-page-main space-y-8">
        {checkoutMessage && (
          <p className="text-sm text-text-muted text-center">{checkoutMessage}</p>
        )}

        <Card
          noPadding
          className="w-full rounded-xl shadow-sm overflow-hidden !p-0 !pt-0"
          style={{
            border: `2px solid ${brand}`,
            background: "white",
          }}
        >
          <div
            className="px-5 py-3"
            style={{ background: brand, color: "white" }}
          >
            <h2 className="text-base font-semibold">
              Choose Your Membership
            </h2>
          </div>

          <div className="p-6 space-y-6">

            {!optionsLoading && driverJoinNote && (
              <p className="membership-flow-callout">{driverJoinNote}</p>
            )}

            {!optionsLoading && hasOptions && !selectedEligibleProduct && (
              <p className="text-sm text-text-muted m-0">
                {t("membershipUi.renewChooseBelow")}
              </p>
            )}

            {!optionsLoading && selectedTermPreview && selectedEligibleProduct && (
              <MembershipFlowSelectedSummary
                clubId={club?.id}
                term={selectedTermPreview}
                product={selectedEligibleProduct}
              />
            )}

            {optionsLoading && (
              <p className="text-sm text-text-muted">Loading membership options…</p>
            )}

            {!optionsLoading && !hasOptions && (
              <p className="text-sm text-text-muted m-0">
                No membership options match your household right now. Adjust drivers in
                Driver Manager or contact the club.
              </p>
            )}

            {!optionsLoading &&
              tierSections.map(({ tier, products: tierProducts }) => (
                <div key={tier} className="space-y-4">
                  <h3 className="membership-flow-tier-title">
                    {tierProducts[0]?.name || membershipTierDisplayName(tier)}
                  </h3>

                  <MembershipProductOptionList
                    club={club}
                    products={tierProducts}
                    selectedProductId={selectedEligibleProduct?.id}
                    onSelect={setSelectedProduct}
                    termCaption={t("membershipUi.renewTermOnOption")}
                    termLabelForProduct={(product) => {
                      const term = joinTermForProduct(product);
                      return term
                        ? formatTermRange(term.start_date, term.end_date)
                        : null;
                    }}
                  />
                </div>
              ))}

            {error && <p className="text-sm text-red-500">{error}</p>}

            <div className="membership-flow-footer-actions">
              <span />
              <div className="flex flex-col sm:flex-row justify-end gap-3">
                <Button
                  className="w-auto px-5 py-2"
                  disabled={!selectedEligibleProduct || processing}
                  onClick={handleJoin}
                >
                  {processing ? "Processing…" : t("membershipUi.joinMembership")}
                </Button>
              </div>
            </div>

          </div>
        </Card>
      </main>
    </div>
  );
}