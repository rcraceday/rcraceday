import { useTranslation } from "@/app/i18n/I18nContext";
import { formatMembershipMoney } from "@/app/lib/membershipSavingsEstimate";
import { formatTermRange } from "@/app/lib/membershipRenewalTerms";
import { useMembershipTermSavings } from "@/app/pages/membership/useMembershipTermSavings";

export default function MembershipFlowSelectedSummary({
  clubId,
  term,
  product,
}) {
  const { t } = useTranslation();
  const { loading, estimate } = useMembershipTermSavings({
    clubId,
    term,
    product,
  });

  if (!term?.start_date || !term?.end_date) return null;

  const showSavings =
    estimate?.hasPerEventRates &&
    (estimate.perEventOneClass > 0 || estimate.perEventTwoClass > 0);

  return (
    <div className="membership-flow-selected-summary">
      <p className="membership-flow-selected-summary__label">
        {t("membershipUi.renewTermHeading")}
      </p>
      <p className="membership-flow-selected-summary__dates">
        {formatTermRange(term.start_date, term.end_date)}
      </p>

      {loading && (
        <p className="membership-flow-selected-summary__savings membership-flow-selected-summary__savings--muted">
          {t("membershipUi.savingsLoading")}
        </p>
      )}

      {!loading && showSavings && (
        <div className="membership-flow-selected-summary__savings">
          <p className="membership-flow-selected-summary__savings-lead">
            {estimate.eventCount > 0
              ? t("membershipUi.savingsLeadEvents", { count: estimate.eventCount })
              : t("membershipUi.savingsLeadPerEvent")}
            {estimate.eventCountSource === "prior_year" && estimate.eventCount > 0
              ? ` ${t("membershipUi.savingsPriorYearHint")}`
              : null}
            {estimate.usedDefaultPricing
              ? ` ${t("membershipUi.savingsDefaultPricingHint")}`
              : null}
          </p>
          <ul className="membership-flow-selected-summary__savings-list">
            <li>
              {estimate.eventCount > 0
                ? t("membershipUi.savingsOneClassTotal", {
                    total: formatMembershipMoney(estimate.totalOneClass),
                    perEvent: formatMembershipMoney(estimate.perEventOneClass),
                  })
                : t("membershipUi.savingsOneClassPerEvent", {
                    perEvent: formatMembershipMoney(estimate.perEventOneClass),
                  })}
            </li>
            <li>
              {estimate.eventCount > 0
                ? t("membershipUi.savingsTwoClassTotal", {
                    total: formatMembershipMoney(estimate.totalTwoClass),
                    perEvent: formatMembershipMoney(estimate.perEventTwoClass),
                  })
                : t("membershipUi.savingsTwoClassPerEvent", {
                    perEvent: formatMembershipMoney(estimate.perEventTwoClass),
                  })}
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}