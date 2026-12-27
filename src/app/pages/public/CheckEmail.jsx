// src/app/pages/public/CheckEmail.jsx
import { useOutletContext, useParams } from "react-router-dom";
import { useTranslation } from "@/app/i18n/I18nContext";
import {
  platformSignInPath,
  publicClaimMembershipPath,
  returnToFromSearch,
  sanitizeClubAppReturnPath,
} from "@/app/lib/publicAuthRedirect";
import CheckEmailFollowup from "@/app/components/auth/CheckEmailFollowup";

export default function CheckEmail() {
  const { club } = useOutletContext();
  const { clubSlug } = useParams();
  const { t } = useTranslation();

  const params = new URLSearchParams(window.location.search);
  const email = params.get("email");
  const returnTo = returnToFromSearch(params);
  const safeReturnTo = sanitizeClubAppReturnPath(returnTo, clubSlug);
  const signInPath = platformSignInPath(
    publicClaimMembershipPath(clubSlug, safeReturnTo)
  );

  if (!club) return <div className="p-6 text-center">{t("loading.loading")}</div>;

  const logoSrc = club?.logo_url || club?.logo || null;

  return (
    <div className="public-auth public-auth--check-email">
      {logoSrc ? <img src={logoSrc} alt={club?.name} className="public-auth-logo" /> : null}

      <h1 className="public-auth-title">{t("auth.checkEmailTitle")}</h1>

      <p className="public-auth-lead public-auth-lead--tight">
        {t("signup.checkEmailSentTo")}
        <br />
        <span className="font-semibold text-text-base">{email}</span>
      </p>

      <CheckEmailFollowup email={email} loginTo={signInPath} />
    </div>
  );
}