// src/app/providers/AppProviders.jsx

import { Outlet } from "react-router-dom";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/app/i18n/I18nContext";

import ClubProvider from "@/app/providers/ClubProvider";
import ThemeProvider from "@/app/providers/ThemeProvider";
import ProfileProvider from "@/app/providers/ProfileProvider";
import UserTranspondersProvider from "@/app/providers/UserTranspondersProvider";
import PlatformPeopleProvider from "@/app/providers/PlatformPeopleProvider";
import MembershipProvider from "@/app/providers/MembershipProvider";
import DriverProvider from "@/app/providers/DriverProvider";
import NumberProvider from "@/app/providers/NumberProvider";
import NotificationProvider from "@/app/providers/NotificationProvider";
import AdminAccessProvider from "@/app/providers/AdminAccessProvider";

function AuthenticatedProviders({ children }) {
  return (
    <ClubProvider>
      <ThemeProvider>
        <ProfileProvider>
          <UserTranspondersProvider>
            <PlatformPeopleProvider>
              <MembershipProvider>
                <AdminAccessProvider>
                  <DriverProvider>
                    <NumberProvider>
                      <NotificationProvider>
                        {children}
                      </NotificationProvider>
                    </NumberProvider>
                  </DriverProvider>
                </AdminAccessProvider>
              </MembershipProvider>
            </PlatformPeopleProvider>
          </UserTranspondersProvider>
        </ProfileProvider>
      </ThemeProvider>
    </ClubProvider>
  );
}

export default function AppProviders() {
  const { user, loadingUser } = useAuth();
  const { pathname } = useLocation();
  const { t } = useTranslation();

  const isPlatformStaffRoute =
    pathname === "/platform" || pathname.startsWith("/platform/");

  const isPublicRoute =
    pathname === "/" ||
    pathname === "/find-club" ||
    pathname === "/launch" ||
    pathname === "/terms" ||
    pathname === "/privacy" ||
    pathname === "/support" ||
    pathname === "/contact" ||
    pathname === "/forgot-password" ||
    pathname === "/forgot-email" ||
    pathname === "/recover-password" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/forgot-password/") ||
    pathname.startsWith("/forgot-email/") ||
    pathname.startsWith("/recover-password/") ||
    pathname.startsWith("/reset-password/") ||
    pathname.includes("/public/");

  if (isPlatformStaffRoute) {
    if (loadingUser) {
      return (
        <div style={{ padding: 40, fontSize: 24 }}>
          {t("loading.checkingSession")}
        </div>
      );
    }
    return (
      <ProfileProvider>
        <Outlet />
      </ProfileProvider>
    );
  }

  // Public routes must render immediately (auth callbacks, recovery links).
  if (loadingUser && !isPublicRoute) {
    return (
      <div style={{ padding: 40, fontSize: 24 }}>
        {t("loading.checkingSession")}
      </div>
    );
  }

  // ⭐ 2. User NOT logged in → render login OUTSIDE providers
  if (!user || isPublicRoute) {
    return <Outlet />;
  }

  // ⭐ 3. User logged in → wrap authenticated routes in providers
  return (
    <AuthenticatedProviders>
      <Outlet />
    </AuthenticatedProviders>
  );
}
