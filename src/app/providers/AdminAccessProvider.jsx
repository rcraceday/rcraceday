import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "@/supabaseClient";
import { useAuth } from "@/app/providers/AuthProvider";
import { useClub } from "@/app/providers/ClubProvider";
import { useProfile } from "@/app/providers/ProfileProvider";
import {
  canManageAdminUsers,
  resolveClubAdminManagement,
  fetchClubAdminGrant,
  hasAdminPermission,
  hasAnyAdminAccess,
  isPlatformSuperuser,
  normalizeAdminPermissions,
} from "@/app/lib/adminPermissions";

const AdminAccessContext = createContext({
  loadingAdminAccess: true,
  permissions: null,
  isFullAdmin: false,
  isSuperuser: false,
  hasAnyAdminAccess: false,
  canManageAdminUsers: false,
  canManageClubAdmins: false,
  limitedClubAdminManagement: false,
  hasPermission: () => false,
  refreshAdminAccess: async () => {},
});

export function useAdminAccess() {
  return useContext(AdminAccessContext);
}

export default function AdminAccessProvider({ children }) {
  const { user } = useAuth();
  const { club, loadingClub } = useClub();
  const { profile } = useProfile();
  const [permissions, setPermissions] = useState(null);
  const [loadingAdminAccess, setLoadingAdminAccess] = useState(true);

  const load = useCallback(async () => {
    if (loadingClub) {
      setLoadingAdminAccess(true);
      return;
    }

    if (!user?.id || !club?.id || !profile) {
      setPermissions(null);
      setLoadingAdminAccess(false);
      return;
    }

    setLoadingAdminAccess(true);
    try {
      const grant = await fetchClubAdminGrant(supabase, club.id, user.id);
      setPermissions(normalizeAdminPermissions(grant?.permissions));
    } catch (err) {
      console.warn("AdminAccessProvider", err);
      setPermissions(normalizeAdminPermissions(null));
    } finally {
      setLoadingAdminAccess(false);
    }
  }, [user?.id, club?.id, profile, loadingClub]);

  useEffect(() => {
    load();
  }, [load]);

  const value = useMemo(() => {
    const isSuperuser = isPlatformSuperuser(profile);
    const hasAccess = hasAnyAdminAccess(profile, permissions, club);
    const clubAdminMgmt = resolveClubAdminManagement(profile, permissions, club);
    return {
      loadingAdminAccess,
      permissions,
      isSuperuser,
      isFullAdmin: isSuperuser,
      hasAnyAdminAccess: hasAccess,
      canManageAdminUsers: canManageAdminUsers(profile, permissions, club),
      canManageClubAdmins: clubAdminMgmt.canManage,
      limitedClubAdminManagement: clubAdminMgmt.limited,
      hasPermission: (key) => hasAdminPermission(profile, permissions, key, club),
      refreshAdminAccess: load,
    };
  }, [loadingAdminAccess, permissions, profile, club, load]);

  return (
    <AdminAccessContext.Provider value={value}>
      {children}
    </AdminAccessContext.Provider>
  );
}
