/**
 * Fix membership renewal delivery: prioritize alertable households, unique push tags,
 * do not mark alerted when only club_messages succeeded (push retries).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const indexPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "supabase",
  "functions",
  "process-nominations-open",
  "index.ts"
);

const MARKER = "MEMBERSHIP_RENEWAL_DELIVERY";
const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;

if (!text.includes(MARKER)) {
  const daysNeedle = `function daysUntilEndDate(endDate: string | null | undefined): number | null {`;
  const daysInsert = `function renewalAlertHorizonDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 31);
  return d.toISOString().slice(0, 10);
}

function membershipRenewalDeliveryOk(
  channels: { inApp: boolean; email: boolean; push: boolean },
  result: { inApp: number; email: number; push: number }
): boolean {
  if (!channels.inApp && !channels.email && !channels.push) return false;
  if (channels.inApp && result.inApp < 1) return false;
  if (channels.email && result.email < 1) return false;
  if (channels.push && result.push < 1) return false;
  return true;
}

function daysUntilEndDate(endDate: string | null | undefined): number | null {`;

  if (!text.includes(daysNeedle)) {
    console.error("daysUntilEndDate anchor not found");
    process.exit(1);
  }
  text = text.replace(daysNeedle, daysInsert);

  const batchNeedle = `      if (membershipIdFilter) renewalQuery = renewalQuery.eq("id", membershipIdFilter);

      const renewalBatch = membershipIdFilter`;

  const batchInsert = `      if (membershipIdFilter) renewalQuery = renewalQuery.eq("id", membershipIdFilter);

      if (!membershipIdFilter) {
        /* ${MARKER} */
        renewalQuery = renewalQuery
          .lte("end_date", renewalAlertHorizonDate())
          .order("end_date", { ascending: true });
      }

      const renewalBatch = membershipIdFilter`;

  if (!text.includes(batchNeedle)) {
    console.error("renewal batch anchor not found");
    process.exit(1);
  }
  text = text.replace(batchNeedle, batchInsert);

  const pushTagNeedle =
    "pushTag: `membership_renewal:${membership.id}:${kind}`,";
  const pushTagInsert =
    "pushTag: `membership_renewal:${membership.id}:${kind}:${endLabel}`,";

  if (!text.includes(pushTagNeedle)) {
    console.error("pushTag anchor not found");
    process.exit(1);
  }
  text = text.replace(pushTagNeedle, pushTagInsert);

  const markNeedle = `          const result = await deliverToMemberships(supabase, [membership], {
            channelsFor: (row) => channelsForMembershipRenewal(row),
            clubId: membership.club_id,
            title,
            body,
            linkPath,
            linkUrl,
            metadata: {
              type: "membership_renewal",
              kind,
              membership_id: membership.id,
              end_date: endLabel,
            },
            emailSubject: title,
            emailHtml: \`<p>\${body}</p>\${
              linkPath ? \`<p><a href="\${linkUrl}">Renew membership</a></p>\` : ""
            }\`,
            emailTemplate: "membership_renewal",
            pushTag: \`membership_renewal:\${membership.id}:\${kind}:\${endLabel}\`,
            pushType: "membership_renewal",
          });

          const delivered =
            result.inApp + result.email + result.push + (result.clubMessage || 0);
          if (delivered > 0) {`;

  const markInsert = `          const renewalChannels = channelsForMembershipRenewal(membership);

          const result = await deliverToMemberships(supabase, [membership], {
            channelsFor: () => renewalChannels,
            clubId: membership.club_id,
            title,
            body,
            linkPath,
            linkUrl,
            metadata: {
              type: "membership_renewal",
              kind,
              membership_id: membership.id,
              end_date: endLabel,
            },
            emailSubject: title,
            emailHtml: \`<p>\${body}</p>\${
              linkPath ? \`<p><a href="\${linkUrl}">Renew membership</a></p>\` : ""
            }\`,
            emailTemplate: "membership_renewal",
            pushTag: \`membership_renewal:\${membership.id}:\${kind}:\${endLabel}\`,
            pushType: "membership_renewal",
          });

          const delivered =
            result.inApp + result.email + result.push + (result.clubMessage || 0);
          if (membershipRenewalDeliveryOk(renewalChannels, result)) {`;

  if (!text.includes(markNeedle)) {
    console.error("renewal mark block not found — check pushTag already patched");
    process.exit(1);
  }
  text = text.replace(markNeedle, markInsert);
}

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched renewal delivery in", indexPath);