import { useEffect, useState } from "react";
import { supabase } from "@/supabaseClient";
import {
  estimateMembershipTermSavings,
  perEventMembershipSavings,
} from "@/app/lib/membershipSavingsEstimate";
import {
  getTrackPricingDefaults,
  normalizeEventPricing,
} from "@/app/pages/admin/events/eventDefaults";

async function loadFallbackPricing(clubId) {
  const { data: types } = await supabase
    .from("club_event_types")
    .select("id, value, defaults")
    .eq("club_id", clubId)
    .order("sort_order", { ascending: true });

  const { data: tracks } = await supabase
    .from("club_tracks")
    .select("id")
    .eq("club_id", clubId)
    .order("name", { ascending: true })
    .limit(1);

  const trackId = tracks?.[0]?.id;
  if (!types?.length || !trackId) return null;

  const prefer =
    types.find((row) =>
      ["club_meet", "racing", "championship_round"].includes(
        String(row.value || "").toLowerCase()
      )
    ) || types[0];

  return normalizeEventPricing(getTrackPricingDefaults(prefer, trackId));
}

export function useMembershipTermSavings({ clubId, term, product }) {
  const [state, setState] = useState({
    loading: false,
    estimate: null,
  });

  useEffect(() => {
    if (!clubId || !term?.start_date || !term?.end_date || !product?.id) {
      setState({ loading: false, estimate: null });
      return;
    }

    let cancelled = false;

    (async () => {
      setState({ loading: true, estimate: null });

      const { data: events, error } = await supabase
        .from("events")
        .select(
          "id, event_date, event_type, is_published, is_cancelled, cancelled, pricing, is_multi_day, days"
        )
        .eq("club_id", clubId)
        .eq("is_published", true);

      if (cancelled) return;

      if (error) {
        setState({ loading: false, estimate: null });
        return;
      }

      let estimate = estimateMembershipTermSavings(events || [], term, product);

      if (
        estimate &&
        !estimate.hasPerEventRates &&
        estimate.eventCount === 0
      ) {
        estimate = null;
      }

      if (!estimate?.hasPerEventRates) {
        const fallbackPricing = await loadFallbackPricing(clubId);
        if (cancelled) return;
        if (fallbackPricing) {
          const one = perEventMembershipSavings(fallbackPricing, product, 1);
          const two = perEventMembershipSavings(fallbackPricing, product, 2);
          if (one != null || two != null) {
            const count = estimate?.eventCount ?? 0;
            const perOne = one ?? 0;
            const perTwo = two ?? one ?? 0;
            estimate = {
              eventCount: count,
              eventCountSource: estimate?.eventCountSource ?? "scheduled",
              rangeStart:
                estimate?.rangeStart ?? term.start_date.slice(0, 10),
              rangeEnd: estimate?.rangeEnd ?? term.end_date.slice(0, 10),
              perEventOneClass: perOne,
              perEventTwoClass: perTwo,
              totalOneClass: perOne * count,
              totalTwoClass: perTwo * count,
              hasPerEventRates: true,
              usedDefaultPricing: true,
            };
          }
        }
      }

      setState({ loading: false, estimate });
    })();

    return () => {
      cancelled = true;
    };
  }, [clubId, term?.start_date, term?.end_date, product?.id]);

  return state;
}