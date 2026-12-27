// src/app/pages/membership/membership-sections/NonMemberView.jsx

import { useNavigate } from "react-router-dom";
import Button from "@/components/ui/Button";
import { useTranslation } from "@/app/i18n/I18nContext";

import NonMemberIntroCard from "./NonMemberIntroCard";
import MembershipFeesCard from "./MembershipFeesCard";
import RaceFeesCard from "./RaceFeesCard";

export default function NonMemberView({ brand, club }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return (
    <main className="app-page-main flex flex-col gap-8">

      {/* INTRO CARD */}
      <NonMemberIntroCard brand={brand} />

      {/* TWO COLUMN FEES */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <MembershipFeesCard brand={brand} />
        <RaceFeesCard brand={brand} />
      </div>

      {/* CTA BUTTON — updated to dynamic JoinMembership */}
      <Button
        className="self-center !py-2.5 !text-sm"
        onClick={() => navigate(`/${club.slug}/app/membership/join`)}
      >
        {t("membership.joinTitle")}
      </Button>
    </main>
  );
}
