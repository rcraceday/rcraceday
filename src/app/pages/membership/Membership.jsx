// src/app/pages/membership/Membership.jsx

import { IdentificationIcon } from "@heroicons/react/24/solid";
import { useOutletContext, useParams } from "react-router-dom";
import { useMembership } from "@/app/providers/MembershipProvider";
import { useMembershipCheckoutReturn } from "@/app/pages/membership/useMembershipCheckoutReturn";
import useTheme from "@/app/providers/useTheme";
import PageTitle from "@/components/ui/PageTitle";
import BackNavButton from "@/components/ui/BackNavButton";
import { useTranslation } from "@/app/i18n/I18nContext";

import NonMemberView from "./membership-sections/NonMemberView";
import MemberView from "./membership-sections/MemberView";

export default function Membership() {
  const { club } = useOutletContext();
  const { clubSlug } = useParams();
  const { membership, loadingMembership, refreshMembership } = useMembership();
  const { checkoutMessage } = useMembershipCheckoutReturn({
    clubSlug,
    onSuccess: refreshMembership,
  });
  const { palette } = useTheme();
  const { t } = useTranslation();

  const brand = palette?.primary || "#00438a";
  const isMember = membership?.isMember === true;
  const homePath = clubSlug ? `/${clubSlug}/app` : null;

  return (
    <>
      <PageTitle
        icon={IdentificationIcon}
        title={t("membership.title")}
        style={{ color: brand }}
        actions={
          <BackNavButton
            to={loadingMembership || !isMember ? homePath : null}
          />
        }
      />

      {checkoutMessage && (
        <p className="text-sm text-text-muted text-center px-4">{checkoutMessage}</p>
      )}
      {loadingMembership ? (
        <main className="app-page-main">
          <p className="text-sm text-text-muted text-center">
            {t("membershipUi.loadingMembership")}
          </p>
        </main>
      ) : isMember ? (
        <MemberView brand={brand} club={club} membership={membership} />
      ) : (
        <NonMemberView brand={brand} club={club} />
      )}
    </>
  );
}
