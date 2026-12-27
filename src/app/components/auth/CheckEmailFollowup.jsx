import { Link } from "react-router-dom";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { useTranslation } from "@/app/i18n/I18nContext";
import { resendSignupConfirmation } from "@/app/lib/requestAuthEmailHelp";
import { PLATFORM_SUPPORT_EMAIL } from "@/app/lib/platformSupportEmail";

/**
 * Check-email screen body: instructions, log in, resend, support mailto.
 */
export default function CheckEmailFollowup({ email, loginTo = null, onLogin = null }) {
  const { t } = useTranslation();
  const [resendLoading, setResendLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function handleResend() {
    setResendLoading(true);
    setError("");
    setStatus("");
    const { error: resendError } = await resendSignupConfirmation(email);
    setResendLoading(false);
    if (resendError) {
      setError(resendError.message || t("signup.sendFailed"));
      return;
    }
    setStatus(t("signup.resendSent"));
  }

  const loginControl =
    loginTo != null ? (
      <Link to={loginTo} className="public-auth-check-login">
        <Button type="button" variant="primary" size="sm">
          {t("auth.logIn")}
        </Button>
      </Link>
    ) : onLogin ? (
      <Button type="button" variant="primary" size="sm" onClick={onLogin}>
        {t("auth.logIn")}
      </Button>
    ) : null;

  return (
    <div className="public-auth-check-followup">
      <p className="public-auth-lead public-auth-lead--tight">{t("platformHome.checkEmailLead")}</p>

      {loginControl ? (
        <div className="public-auth-check-actions public-auth-check-actions--compact">{loginControl}</div>
      ) : null}

      <p className="public-auth-check-section">{t("signup.didntReceiveEmail")}</p>

      <p className="public-auth-lead public-auth-lead--tight public-auth-lead--muted">
        {t("signup.confirmationEmailTips")}
      </p>

      <div className="public-auth-check-actions public-auth-check-actions--compact">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={resendLoading || !email}
          onClick={handleResend}
        >
          {resendLoading ? t("signup.resending") : t("signup.resendEmail")}
        </Button>
      </div>

      <p className="public-auth-lead public-auth-lead--tight public-auth-check-support">
        {t("signup.checkEmailContactHelpBefore")}{" "}
        <a href={`mailto:${PLATFORM_SUPPORT_EMAIL}`} className="public-auth-link public-auth-email-link">
          {PLATFORM_SUPPORT_EMAIL}
        </a>{" "}
        {t("signup.checkEmailContactHelpAfter")}
      </p>

      {error ? <p className="public-auth-error">{error}</p> : null}
      {status ? <p className="public-auth-success">{status}</p> : null}
    </div>
  );
}