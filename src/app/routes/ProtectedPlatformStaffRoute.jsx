import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/app/providers/AuthProvider";
import { useProfile } from "@/app/providers/ProfileProvider";
import { isPlatformSuperuser } from "@/app/lib/adminPermissions";

function staffReturnPath(location) {
  const path = `${location.pathname || ""}${location.search || ""}`;
  if (!path || path === "/") return "/platform";
  return path;
}

export default function ProtectedPlatformStaffRoute({ children }) {
  const { session, loadingUser } = useAuth();
  const { profile, loadingProfile } = useProfile();
  const location = useLocation();

  if (loadingUser || (session?.user && loadingProfile)) {
    return (
      <div style={{ padding: "32px", textAlign: "center", color: "#374151" }}>
        Loading…
      </div>
    );
  }

  if (!session?.user) {
    const returnTo = encodeURIComponent(staffReturnPath(location));
    return <Navigate to={`/?returnTo=${returnTo}`} replace />;
  }

  if (!session.user.email_confirmed_at) {
    return <Navigate to="/" replace />;
  }

  if (!isPlatformSuperuser(profile)) {
    return <Navigate to="/" replace />;
  }

  return children;
}