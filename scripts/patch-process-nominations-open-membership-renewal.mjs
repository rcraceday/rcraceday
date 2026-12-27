/**
 * Patches supabase/functions/process-nominations-open/index.ts for membership_renewal job.
 * Run from repo root: node scripts/patch-process-nominations-open-membership-renewal.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(
  root,
  "..",
  "supabase",
  "functions",
  "process-nominations-open",
  "index.ts"
);

const MARKER = "MEMBERSHIP_RENEWAL_JOB";

const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;
if (text.includes(MARKER)) {
  console.log("process-nominations-open: membership renewal already patched");
  process.exit(0);
}

const typeNeedle = `  nominations_open_enabled?: boolean;
  track_ids?: string[] | null;
};`;

const typeInsert = `  nominations_open_enabled?: boolean;
  membership_renewal_enabled?: boolean;
  track_ids?: string[] | null;
};`;

if (text.includes(typeNeedle)) {
  text = text.replace(typeNeedle, typeInsert);
}

const prefsNeedle =
  '        ? source.nominations_open_enabled\n        : true,\n    track_ids:';
const prefsInsert =
  '        ? source.nominations_open_enabled\n        : true,\n    membership_renewal_enabled:\n      typeof source.membership_renewal_enabled === "boolean"\n        ? source.membership_renewal_enabled\n        : true,\n    track_ids:';

if (!text.includes(prefsNeedle)) {
  console.error("normalizePrefs block not found");
  process.exit(1);
}
text = text.replace(prefsNeedle, prefsInsert);

const helperBlock = `
function channelsForMembershipRenewal(membership: { notification_preferences?: unknown }) {
  const prefs = normalizePrefs(membership.notification_preferences);
  const renewal = prefs.membership_renewal_enabled !== false;
  return {
    inApp: !!(prefs.in_app_enabled && renewal),
    email: !!(prefs.email_enabled && renewal),
    push: !!(prefs.push_enabled && renewal),
  };
}

function calendarDayUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function daysUntilEndDate(endDate: string | null | undefined): number | null {
  if (!endDate) return null;
  const iso = String(endDate).slice(0, 10);
  const end = new Date(\`\${iso}T12:00:00.000Z\`);
  if (Number.isNaN(end.getTime())) return null;
  const todayMid = new Date(\`\${calendarDayUtc(new Date())}T12:00:00.000Z\`);
  return Math.round((end.getTime() - todayMid.getTime()) / 86400000);
}

function endDateKey(endDate: string | null | undefined): string {
  return endDate ? String(endDate).slice(0, 10) : "";
}

type RenewalAlertKind = "expiring_30" | "expiring_7" | "expired";

function pickRenewalAlert(membership: {
  end_date?: string | null;
  status?: string | null;
  membership_renewal_notified?: Record<string, string> | null;
  is_life_member?: boolean;
}): RenewalAlertKind | null {
  if (membership.is_life_member === true) return null;
  const status = String(membership.status || "active").toLowerCase();
  const days = daysUntilEndDate(membership.end_date ?? null);
  const key = endDateKey(membership.end_date ?? null);
  if (days == null || !key) return null;
  const notified = membership.membership_renewal_notified || {};

  if (days < 0 || status === "expired") {
    if (notified.expired === key) return null;
    return "expired";
  }
  if (days <= 7) {
    if (notified.expiring_7 === key) return null;
    return "expiring_7";
  }
  if (days <= 30) {
    if (notified.expiring_30 === key) return null;
    return "expiring_30";
  }
  return null;
}

function renewalAlertForForce(membership: {
  end_date?: string | null;
  status?: string | null;
  is_life_member?: boolean;
}): RenewalAlertKind | null {
  if (membership.is_life_member === true) return null;
  const status = String(membership.status || "active").toLowerCase();
  const days = daysUntilEndDate(membership.end_date ?? null);
  if (days == null) return null;
  if (days < 0 || status === "expired") return "expired";
  if (days <= 7) return "expiring_7";
  if (days <= 30) return "expiring_30";
  return null;
}
`;

const helperAnchor = `function channelsForBroadcast(membership: { notification_preferences?: unknown }) {
  const prefs = normalizePrefs(membership.notification_preferences);
  return {
    inApp: !!prefs.in_app_enabled,
    email: !!prefs.email_enabled,
    push: !!prefs.push_enabled,
  };
}`;

if (!text.includes(helperAnchor)) {
  console.error("channelsForBroadcast anchor not found");
  process.exit(1);
}
text = text.replace(helperAnchor, helperAnchor + helperBlock);

const jobFlagsNeedle = `    const shouldProcessOpen = !jobType || jobType === "nominations_open";
    const shouldProcessReminder = !jobType || jobType === "nominations_reminder";
    const shouldProcessNews = !jobType || jobType === "club_news";`;

const jobFlagsInsert = `    const shouldProcessOpen = !jobType || jobType === "nominations_open";
    const shouldProcessReminder = !jobType || jobType === "nominations_reminder";
    const shouldProcessNews = !jobType || jobType === "club_news";
    const shouldProcessMembershipRenewal = !jobType || jobType === "membership_renewal";`;

if (!text.includes(jobFlagsNeedle)) {
  console.error("job type flags not found");
  process.exit(1);
}
text = text.replace(jobFlagsNeedle, jobFlagsInsert);

let membershipIdFilterDecl = "";
const bodyParseNeedle = `  let eventIdFilter: string | null = null;
  let newsIdFilter: string | null = null;
  let jobType: string | null = null;
  let forceResend = false;`;
const bodyParseInsert = `  let eventIdFilter: string | null = null;
  let newsIdFilter: string | null = null;
  let membershipIdFilter: string | null = null;
  let clubIdFilter: string | null = null;
  let jobType: string | null = null;
  let forceResend = false;`;

text = text.replace(bodyParseNeedle, bodyParseInsert);

text = text.replace(
  `    if (body?.force === true) {
      forceResend = true;
    }
  } catch {`,
  `    if (body?.force === true) {
      forceResend = true;
    }
    if (body?.membershipId && typeof body.membershipId === "string") {
      membershipIdFilter = body.membershipId;
    }
    if (body?.clubId && typeof body.clubId === "string") {
      clubIdFilter = body.clubId;
    }
  } catch {`
);

text = text.replace(
  `  if (!authorized && isScheduledBatchInvoke(req, eventIdFilter, newsIdFilter, forceResend)) {`,
  `  if (!authorized && isScheduledBatchInvoke(req, eventIdFilter, newsIdFilter, forceResend) && !membershipIdFilter) {`
);

const renewalJobBlock = `
    /* ${MARKER} */
    if (shouldProcessMembershipRenewal) {
      let renewalQuery = supabase
        .from("household_memberships")
        .select(
          "id, club_id, user_id, email, end_date, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name"
        )
        .not("user_id", "is", null)
        .neq("membership_type", "non_member")
        .eq("is_life_member", false)
        .not("end_date", "is", null);

      if (clubIdFilter) renewalQuery = renewalQuery.eq("club_id", clubIdFilter);
      if (membershipIdFilter) renewalQuery = renewalQuery.eq("id", membershipIdFilter);

      const renewalBatch = membershipIdFilter
        ? 1
        : Number(Deno.env.get("MEMBERSHIP_RENEWAL_BATCH_SIZE") || "25");

      const { data: renewalRows, error: renewalError } = await renewalQuery.limit(renewalBatch);

      if (renewalError) {
        console.error("membership renewal query", renewalError);
      } else {
        for (const membership of renewalRows || []) {
          let kind =
            forceResend && membershipIdFilter
              ? renewalAlertForForce(membership)
              : pickRenewalAlert(membership);
          if (!kind) continue;

          const days = daysUntilEndDate(membership.end_date) ?? 0;
          const { data: clubRow } = await supabase
            .from("clubs")
            .select("slug, name")
            .eq("id", membership.club_id)
            .maybeSingle();

          const clubSlug = clubRow?.slug || "";
          const clubName = htmlToPlainText(clubRow?.name) || "Club";
          const memberName =
            [membership.primary_first_name, membership.primary_last_name]
              .filter(Boolean)
              .join(" ")
              .trim() || "Member";
          const linkPath = clubSlug ? \`/\${clubSlug}/app/membership/renew\` : "/";
          const linkUrl = \`\${siteUrl}\${linkPath}\`;
          const endLabel = endDateKey(membership.end_date);

          let title = \`\${clubName}: membership renewal\`;
          let body = "";
          if (kind === "expired") {
            title = \`\${clubName}: membership expired\`;
            body = \`\${memberName}, your membership expired\${endLabel ? \` on \${endLabel}\` : ""}. Renew to stay current.\`;
          } else if (kind === "expiring_7") {
            body = \`\${memberName}, your membership expires in \${days} day(s) (\${endLabel}). Renew soon.\`;
          } else {
            body = \`\${memberName}, your membership expires in \${days} day(s) (\${endLabel}).\`;
          }

          const result = await deliverToMemberships(supabase, [membership], {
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
            pushTag: \`membership_renewal:\${membership.id}:\${kind}\`,
            pushType: "membership_renewal",
          });

          const delivered = result.inApp + result.email + result.push;
          if (delivered > 0) {
            const prior =
              membership.membership_renewal_notified &&
              typeof membership.membership_renewal_notified === "object"
                ? membership.membership_renewal_notified
                : {};
            const next = { ...prior, [kind]: endLabel };
            const { error: markError } = await supabase
              .from("household_memberships")
              .update({ membership_renewal_notified: next })
              .eq("id", membership.id);
            if (markError) console.error("mark membership renewal notified", markError);
          }

          summary.push({
            type: "membership_renewal",
            kind,
            membershipId: membership.id,
            clubId: membership.club_id,
            days,
            inApp: result.inApp,
            email: result.email,
            push: result.push,
            pushNote: result.pushNote,
            delivered,
          });
        }
      }
    }
`;

const returnNeedle = `    return new Response(JSON.stringify({ processed: summary.length, summary }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });`;

if (!text.includes(returnNeedle)) {
  console.error("return response anchor not found");
  process.exit(1);
}
text = text.replace(returnNeedle, renewalJobBlock + "\n" + returnNeedle);

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched", indexPath);