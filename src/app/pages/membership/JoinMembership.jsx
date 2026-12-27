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
  normalizeMembershipProductType,
} from "@/app/pages/profile/householdDriverLimits";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";
import { useTranslation } from "@/app/i18n/I18nContext";

import { supabase } from "@/supabaseClient";
import { applyMembershipJoinAndActivate } from "@/app/api/membership/membershipAPI";
import {
  getPaymentSettings,
  stripeConnectReady,
} from "@/app/lib/clubPaymentSettings";
import { createMembershipCheckout } from "@/app/lib/membershipCheckout";

export default function JoinMembership() {
  const { clubSlug } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { club } = useClub();
  const { drivers, loadingDrivers } = useDrivers();
  const { membership, loadingMembership, refreshMembership } = useMembership();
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

  const eligibleProducts = useMemo(
    () =>
      products.filter((product) =>
        allowedProductTypes.has(normalizeMembershipProductType(product.type))
      ),
    [products, allowedProductTypes]
  );

  const driverJoinNote = useMemo(
    () => membershipJoinDriverNote(drivers),
    [drivers]
  );

  const selectedEligibleProduct = useMemo(() => {
    if (!selectedProduct) return null;
    const normalized = normalizeMembershipProductType(selectedProduct.type);
    if (!allowedProductTypes.has(normalized)) return null;
    return selectedProduct;
  }, [selectedProduct, allowedProductTypes]);

  /* ------------------------------------------------------------
     GROUP + SORT PRODUCTS BY TYPE
     ORDER: Full → Half H1 → Half H2
  ------------------------------------------------------------ */
  const types = [...new Set(eligibleProducts.map((p) => p.type))];

  const productsByType = types.reduce((acc, type) => {
    acc[type] = eligibleProducts
      .filter((p) => p.type === type)
      .sort((a, b) => {
        // Full year always first
        if (a.duration === "full" && b.duration !== "full") return -1;
        if (b.duration === "full" && a.duration !== "full") return 1;

        // Both half-year → sort by period H1 then H2
        if (a.duration === "half" && b.duration === "half") {
          if (a.period === "H1" && b.period === "H2") return -1;
          if (a.period === "H2" && b.period === "H1") return 1;
        }

        return 0;
      });

    return acc;
  }, {});

  /* ------------------------------------------------------------
     HANDLE JOIN
  ------------------------------------------------------------ */
  const paymentSettings = getPaymentSettings(club);

  const handleJoin = async () => {
    if (!selectedEligibleProduct) {
      setError("Please select a membership option.");
      return;
    }

    setProcessing(true);
    setError("");

    const price = Number(selectedEligibleProduct.price || 0);
    if (
      price > 0.005 &&
      stripeConnectReady(club, paymentSettings) &&
      membership?.id &&
      club?.id
    ) {
      const { data, error: checkoutError } = await createMembershipCheckout(supabase, {
        clubId: club.id,
        groupId: membership.id,
        membershipId: membership.id,
        membershipProductId: selectedEligibleProduct.id,
        clubSlug,
        action: "join",
        currency: "aud",
      });
      setProcessing(false);
      if (checkoutError) {
        setError(checkoutError.message || "Unable to start checkout.");
        return;
      }
      if (data?.redirectUrl) {
        window.location.href = data.redirectUrl;
        return;
      }
      setError("Checkout did not return a payment URL.");
      return;
    }

    const { error } = await applyMembershipJoinAndActivate({
      club_slug: clubSlug,
      membership_product_id: selectedEligibleProduct.id,
      membership_id: membership?.id,
      club_id: club?.id,
      user_id: user?.id,
      product: selectedEligibleProduct,
    });

    if (error) {
      setError(error.message || "Something went wrong joining the club.");
      setProcessing(false);
      return;
    }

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
        title={t("membership.joinTitle")}
        style={{ color: brand }}
      />

      {/* MAIN */}
      <main className="app-page-main space-y-8">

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

            {/* LOADING */}
            {(loading || loadingDrivers) && (
              <p className="text-sm text-text-muted">Loading membership options…</p>
            )}

            {driverJoinNote && !loading && !loadingDrivers && (
              <p className="text-sm text-text-muted">{driverJoinNote}</p>
            )}

            {/* MEMBERSHIP TYPES */}
            {!loading && !loadingDrivers && types.length === 0 && (
              <p className="text-sm text-text-muted">
                No membership options match your current drivers. Adjust your drivers in
                Driver Manager or contact the club.
              </p>
            )}

            {!loading && !loadingDrivers && types.length > 0 && (
              <div className="space-y-6">
                {types.map((type) => (
                  <div key={type} className="space-y-3">

                    {/* TYPE LABEL */}
                    <h3 className="text-base font-semibold capitalize">
                      {productsByType[type][0]?.name || type}
                    </h3>

                    {/* PRODUCT OPTIONS FOR THIS TYPE */}
                    <div className="space-y-3">
                      {productsByType[type].map((product) => {
                        const isSelected = selectedEligibleProduct?.id === product.id;

                        return (
                          <button
                            key={product.id}
                            onClick={() => setSelectedProduct(product)}
                            className="w-full text-left rounded-md px-5 py-4 transition"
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

            {/* CTA */}
            <div className="flex justify-end pt-2">
              <Button
                className="w-auto px-5 py-2"
                disabled={!selectedEligibleProduct || processing}
                onClick={handleJoin}
              >
                {processing ? "Processing…" : "Join the Club"}
              </Button>
            </div>

          </div>
        </Card>
      </main>
    </div>
  );
}
