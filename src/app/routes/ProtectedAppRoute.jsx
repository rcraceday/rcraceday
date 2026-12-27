import { useEffect, useState } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import { useAuth } from "@/app/providers/AuthProvider";
import { useClub } from "@/app/providers/ClubProvider";
import { useMembership } from "@/app/providers/MembershipProvider";
import { useProfile } from "@/app/providers/ProfileProvider";
import { useAdminAccess } from "@/app/providers/AdminAccessProvider";
import {
  appReturnPathFromLocation,
  platformLoginPathForClub,
  publicCheckEmailPath,
  publicClaimMembershipPath,
} from "@/app/lib/publicAuthRedirect";
import { clearClubScopedClientState } from "@/app/lib/clubClientCache";
import { isMembershipAppAccessSuspended } from "@/app/lib/driverAccessRestriction";
import { isPlatformSuperuser } from "@/app/lib/adminPermissions";
import AppAccessRestricted from "@/app/pages/app/AppAccessRestricted";
import { isMembershipAppRoute } from "@/app/lib/membershipPitchDismissal";

export default function ProtectedAppRoute({ children, admin = false }) {
  const { session, loadingUser } = useAuth();
  const { membership, loadingMembership } = useMembership();
  const { club, loadingClub } = useClub();
  const { profile, loadingProfile } = useProfile();
  const { hasAnyAdminAccess, loadingAdminAccess } = useAdminAccess();
  const { clubSlug } = useParams();
  const location = useLocation();
  const safeReturnTo = appReturnPathFromLocation(location, clubSlug);
  const loginTo = platformLoginPathForClub(clubSlug, safeReturnTo);
  const [sessionProbe, setSessionProbe] = useState(
    loadingUser || session?.user ? "ready" : "checking"
  );

  useEffect(() => {
    if (loadingUser || session?.user) {
      setSessionProbe("ready");
      return undefined;
    }
    let cancelled = false;
    setSessionProbe("checking");
    (async () => {
      const {
        data: { session: stored },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      setSessionProbe(stored?.user ? "ready" : "missing");
    })();
    return () => {
      cancelled = true;
    };
  }, [loadingUser, session?.user]);

  const platformSuperuser = isPlatformSuperuser(profile);

  useEffect(() => {
    if (loadingUser || loadingClub || loadingMembership || loadingProfile) return;
    if (!session?.user?.id || !club?.id || !clubSlug) return;

    const hasActiveClubMembership =
      membership &&
      membership.club_id === club.id &&
      membership.status === "active";

    if (!hasActiveClubMembership && !platformSuperuser) {
      clearClubScopedClientState({
        clubId: club.id,
        clubSlug,
        userId: session.user.id,
      });
    }
  }, [
    loadingUser,
    loadingClub,
    loadingMembership,
    loadingProfile,
    platformSuperuser,
    session?.user?.id,
    club?.id,
    clubSlug,
    membership,
  ]);

  if (loadingUser || (!session?.user && sessionProbe === "checking")) {
    return (
      <div style={{ padding: "24px", textAlign: "center" }}>
        Checking access…
      </div>
    );
  }

  if (!session?.user) {
    return <Navigate to={loginTo} replace />;
  }

  if (!session.user.email_confirmed_at) {
    return (
      <Navigate
        to={publicCheckEmailPath(clubSlug, session.user.email || "", safeReturnTo)}
        replace
      />
    );
  }

  if (loadingClub || loadingMembership || loadingProfile || (admin && loadingAdminAccess)) {
    return (
      <div style={{ padding: "24px", textAlign: "center" }}>
        Checking access…
      </div>
    );
  }

  const hasLinkedClubMembership =
    membership && club?.id && membership.club_id === club.id;

  const hasActiveClubMembership =
    hasLinkedClubMembership && membership.status === "active";

  const allowMembershipSelfService =
    hasLinkedClubMembership && isMembershipAppRoute(location.pathname);

  if (!platformSuperuser && !hasActiveClubMembership && !allowMembershipSelfService) {
    return (
      <Navigate to={publicClaimMembershipPath(clubSlug, safeReturnTo)} replace />
    );
  }

  if (admin && !hasAnyAdminAccess) {
    return <Navigate to={`/${clubSlug}/app`} replace state={{ adminDenied: true }} />;
  }

  if (!admin && !platformSuperuser && isMembershipAppAccessSuspended(membership)) {
    return <AppAccessRestricted />;
  }

  return children;
}
