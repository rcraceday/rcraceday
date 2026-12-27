import { Navigate, useParams } from "react-router-dom";
import { useMembership } from "@/app/providers/MembershipProvider";
import { membershipDisplayStatus } from "@/app/lib/membershipTermStatus";

/** Block driver / household edits when membership term has expired (renew grace keeps app access). */
export default function DriverProfilesAccessGate({ children }) {
  const { clubSlug } = useParams();
  const { membership, loadingMembership } = useMembership();

  if (loadingMembership) {
    return null;
  }

  if (
    membership &&
    !membership.is_life_member &&
    membershipDisplayStatus(membership) === "expired" &&
    clubSlug
  ) {
    return <Navigate to={`/${clubSlug}/app/membership/renew`} replace />;
  }

  return children;
}