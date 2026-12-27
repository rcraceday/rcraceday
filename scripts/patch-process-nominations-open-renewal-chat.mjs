/**
 * Membership renewal: post to club_messages (in-app chat), fix admin force-send kind,
 * drop fragile clubs() embed, count chat in delivered.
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

const MARKER = "MEMBERSHIP_RENEWAL_CHAT";
const raw = fs.readFileSync(indexPath, "utf8");
const useCrlf = raw.includes("\r\n");
let text = useCrlf ? raw.replace(/\r\n/g, "\n") : raw;

if (text.includes(MARKER)) {
  console.log("renewal chat patch already applied");
  process.exit(0);
}

const deliverReturnNeedle = `  return { inApp: inAppCount, email: emailCount, push: pushSent, pushNote, eligible };`;
const deliverReturnInsert = `  return {
    inApp: inAppCount,
    email: emailCount,
    push: pushSent,
    pushNote,
    eligible,
    clubMessage: clubMessageCount,
  };`;

if (!text.includes(deliverReturnNeedle)) {
  console.error("deliverToMemberships return not found");
  process.exit(1);
}

const deliverLoopNeedle = `  let inAppCount = 0;
  let emailCount = 0;
  const pushUserIds: string[] = [];
  let eligible = 0;`;

const deliverLoopInsert = `  let inAppCount = 0;
  let emailCount = 0;
  let clubMessageCount = 0;
  const pushUserIds: string[] = [];
  let eligible = 0;`;

text = text.replace(deliverLoopNeedle, deliverLoopInsert);
text = text.replace(deliverReturnNeedle, deliverReturnInsert);

const inAppNeedle = `    if (channels.inApp && membership.user_id) {
      const { error: notifError } = await supabase.from("notifications").insert({`;

const inAppInsert = `    const renewalOutbound =
      opts.metadata?.type === "membership_renewal" &&
      (channels.inApp || channels.email || channels.push);

    if (renewalOutbound && membership.id) {
      const chatBody = opts.linkPath
        ? \`\${opts.body}\\n\\nRenew membership: \${opts.linkPath}\`
        : opts.body;
      const { error: chatErr } = await supabase.from("club_messages").insert({
        club_id: opts.clubId,
        membership_id: membership.id,
        body: chatBody,
        sender_role: "admin",
        sender_user_id: null,
      });
      if (!chatErr) clubMessageCount += 1;
      else console.warn("club_messages insert", chatErr);
    }

    if (channels.inApp && membership.user_id) {
      const { error: notifError } = await supabase.from("notifications").insert({`;

if (!text.includes(inAppNeedle)) {
  console.error("in-app insert anchor not found");
  process.exit(1);
}
text = text.replace(inAppNeedle, `    /* ${MARKER} */\n` + inAppInsert);

const selectNeedle =
  '"id, club_id, user_id, email, end_date, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name, clubs ( slug, name )"';
const selectPlain =
  '"id, club_id, user_id, email, end_date, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name"';

if (text.includes(selectNeedle)) {
  text = text.replace(selectNeedle, selectPlain);
}

const kindNeedle = `          let kind =
            forceResend && membershipIdFilter
              ? renewalAlertForForce(membership)
              : pickRenewalAlert(membership);
          if (!kind) continue;`;

const kindInsert = `          let kind = pickRenewalAlert(membership);
          if (forceResend && membershipIdFilter) {
            kind = renewalAlertForForce(membership) ?? kind ?? "expiring_7";
          }
          if (!kind) continue;`;

if (text.includes(kindNeedle)) {
  text = text.replace(kindNeedle, kindInsert);
}

const clubEmbedNeedle = `          const days = daysUntilEndDate(membership.end_date) ?? 0;
          const clubEmbed = membership.clubs;
          const clubRecord = Array.isArray(clubEmbed) ? clubEmbed[0] : clubEmbed;
          let clubSlug = clubRecord?.slug ? String(clubRecord.slug) : "";
          let clubName = htmlToPlainText(clubRecord?.name) || "Club";
          if (!clubSlug && membership.club_id) {
            const { data: clubRow } = await supabase
              .from("clubs")
              .select("slug, name")
              .eq("id", membership.club_id)
              .maybeSingle();
            clubSlug = clubRow?.slug ? String(clubRow.slug) : "";
            clubName = htmlToPlainText(clubRow?.name) || clubName;
          }`;

const clubEmbedInsert = `          const days = daysUntilEndDate(membership.end_date) ?? 0;
          let clubSlug = "";
          let clubName = "Club";
          if (membership.club_id) {
            const { data: clubRow } = await supabase
              .from("clubs")
              .select("slug, name")
              .eq("id", membership.club_id)
              .maybeSingle();
            clubSlug = clubRow?.slug ? String(clubRow.slug) : "";
            clubName = htmlToPlainText(clubRow?.name) || clubName;
          }`;

if (text.includes(clubEmbedNeedle)) {
  text = text.replace(clubEmbedNeedle, clubEmbedInsert);
}

const deliveredNeedle = `          const delivered = result.inApp + result.email + result.push;`;
const deliveredInsert = `          const delivered =
            result.inApp + result.email + result.push + (result.clubMessage || 0);`;

text = text.replaceAll(deliveredNeedle, deliveredInsert);

const summaryNeedle = `            push: result.push,
            pushNote: result.pushNote,
            delivered,
          });
        }
      }
    }

    return new Response(JSON.stringify({ processed: summary.length, summary }), {`;

const summaryInsert = `            push: result.push,
            pushNote: result.pushNote,
            clubMessage: result.clubMessage || 0,
            delivered,
          });
        }
      }
    }

    return new Response(JSON.stringify({ processed: summary.length, summary }), {`;

if (text.includes(summaryNeedle)) {
  text = text.replace(summaryNeedle, summaryInsert);
}

const out = useCrlf ? text.replace(/\n/g, "\r\n") : text;
fs.writeFileSync(indexPath, out, "utf8");
console.log("Patched renewal club chat + force send in", indexPath);