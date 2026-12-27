import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import { fetchMembershipCheckoutStatus } from "@/app/lib/membershipCheckout";
import { useTranslation } from "@/app/i18n/I18nContext";

export function useMembershipCheckoutReturn({ clubSlug, onSuccess }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [checkoutMessage, setCheckoutMessage] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const checkoutId = params.get("checkout_id");
    const checkoutState = params.get("checkout");
    const checkoutType = params.get("checkout_type");
    if (!checkoutId || checkoutType !== "membership" || !checkoutState) return;

    if (checkoutState === "cancelled") {
      setCheckoutMessage(t("nominate.checkoutCancelled"));
      navigate(location.pathname, { replace: true });
      return;
    }
    if (checkoutState !== "success") return;

    let cancelled = false;
    (async () => {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (cancelled) return;
        const { status, error: statusError } = await fetchMembershipCheckoutStatus(
          supabase,
          checkoutId
        );
        if (statusError) {
          setCheckoutMessage(statusError);
          navigate(location.pathname, { replace: true });
          return;
        }
        if (status === "paid") {
          if (onSuccess) await onSuccess();
          navigate(`/${clubSlug}/app/membership`, { replace: true });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      setCheckoutMessage(t("nominate.checkoutPending"));
      navigate(location.pathname, { replace: true });
    })();

    return () => {
      cancelled = true;
    };
  }, [location.search, location.pathname, clubSlug, navigate, onSuccess, t]);

  return { checkoutMessage };
}