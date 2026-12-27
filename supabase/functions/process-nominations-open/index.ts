// supabase/functions/process-nominations-open/index.ts
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendWebPushToUsers } from "./web_push.ts";
import {
  inferProductFromMembership,
  isMembershipRenewalOpen,
  mergeMembershipRenewalSettings,
} from "./membershipRenewalTerms.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, prefer, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type NotificationPrefs = {
  in_app_enabled?: boolean;
  email_enabled?: boolean;
  push_enabled?: boolean;
  nominations_open_enabled?: boolean;
  membership_renewal_enabled?: boolean;
  track_ids?: string[] | null;
};

function normalizePrefs(raw: unknown): NotificationPrefs {
  const source =
    raw && typeof raw === "object" ? (raw as NotificationPrefs) : {};
  const trackIds = source.track_ids;
  return {
    in_app_enabled:
      typeof source.in_app_enabled === "boolean" ? source.in_app_enabled : true,
    email_enabled:
      typeof source.email_enabled === "boolean" ? source.email_enabled : true,
    push_enabled:
      typeof source.push_enabled === "boolean" ? source.push_enabled : true,
    nominations_open_enabled:
      typeof source.nominations_open_enabled === "boolean"
        ? source.nominations_open_enabled
        : true,
    membership_renewal_enabled:
      typeof source.membership_renewal_enabled === "boolean"
        ? source.membership_renewal_enabled
        : true,
    track_ids:
      trackIds === null || trackIds === undefined
        ? null
        : Array.isArray(trackIds)
          ? trackIds.filter(Boolean)
          : null,
  };
}

function htmlToPlainText(value: unknown): string {
  return String(value ?? "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>\s*<p>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function shouldNotifyForEventTrack(prefs: NotificationPrefs, eventTrackId: string | null) {
  if (!eventTrackId) return true;
  if (prefs.track_ids === null || prefs.track_ids === undefined) return true;
  if (!Array.isArray(prefs.track_ids) || prefs.track_ids.length === 0) return false;
  return prefs.track_ids.includes(eventTrackId);
}

function channelsForMember(
  membership: { notification_preferences?: unknown },
  event: { notify_nominations_open?: boolean; track?: string | null }
) {
  const prefs = normalizePrefs(membership.notification_preferences);
  if (!shouldNotifyForEventTrack(prefs, event.track ?? null)) {
    return { inApp: false, email: false, push: false };
  }
  if (event.notify_nominations_open) {
    return { inApp: true, email: true, push: true };
  }
  const nom = prefs.nominations_open_enabled;
  return {
    inApp: !!(prefs.in_app_enabled && nom),
    email: !!(prefs.email_enabled && nom),
    push: !!(prefs.push_enabled && nom),
  };
}

function channelsForBroadcast(membership: { notification_preferences?: unknown }) {
  const prefs = normalizePrefs(membership.notification_preferences);
  return {
    inApp: !!prefs.in_app_enabled,
    email: !!prefs.email_enabled,
    push: !!prefs.push_enabled,
  };
}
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

function renewalAlertHorizonDate(): string {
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

function daysUntilEndDate(endDate: string | null | undefined): number | null {
  if (!endDate) return null;
  const iso = String(endDate).slice(0, 10);
  const end = new Date(`${iso}T12:00:00.000Z`);
  if (Number.isNaN(end.getTime())) return null;
  const todayMid = new Date(`${calendarDayUtc(new Date())}T12:00:00.000Z`);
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


function trimKey(value: string | null | undefined): string {
  return (value || "").trim();
}

function bearerToken(req: Request): string {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return trimKey(auth.slice(7));
  return "";
}

function requestApiKey(req: Request): string {
  return trimKey(req.headers.get("apikey"));
}

function keyMatchesRequest(req: Request, expected: string): boolean {
  const key = trimKey(expected);
  if (!key) return false;
  const token = bearerToken(req);
  const apiKey = requestApiKey(req);
  return token === key || apiKey === key;
}

function isServiceAuthorized(req: Request): boolean {
  const cronSecret = trimKey(Deno.env.get("CRON_SECRET"));
  if (cronSecret) {
    const header = trimKey(req.headers.get("x-cron-secret"));
    if (header === cronSecret) return true;
  }
  const serviceKey = trimKey(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (serviceKey && keyMatchesRequest(req, serviceKey)) return true;
  return false;
}

/** pg_cron batch run: empty body, no eventId/newsId, no force. */
function isScheduledBatchInvoke(
  req: Request,
  eventIdFilter: string | null,
  newsIdFilter: string | null,
  forceResend: boolean
): boolean {
  if (eventIdFilter || newsIdFilter || forceResend) return false;
  const cronSecret = trimKey(Deno.env.get("CRON_SECRET"));
  const header = trimKey(req.headers.get("x-cron-secret"));
  if (cronSecret && header === cronSecret) return true;
  if (isServiceAuthorized(req)) return true;
  const anonCandidates = [
    trimKey(Deno.env.get("SUPABASE_ANON_KEY")),
    trimKey(Deno.env.get("SUPABASE_PUBLISHABLE_KEY")),
  ].filter(Boolean);
  for (const anonKey of anonCandidates) {
    if (keyMatchesRequest(req, anonKey)) return true;
  }
  return false;
}

async function loadActiveMemberships(supabase: any, clubId: string) {
  const { data: memberships, error } = await supabase
    .from("household_memberships")
    .select("id, user_id, email, notification_preferences, membership_type, status")
    .eq("club_id", clubId)
    .eq("status", "active")
    .not("user_id", "is", null);
  return { memberships: memberships || [], error };
}

async function deliverToMemberships(
  supabase: any,
  memberships: any[],
  opts: {
    channelsFor: (membership: any) => { inApp: boolean; email: boolean; push: boolean };
    skipMembershipIds?: Set<string>;
    clubId: string;
    title: string;
    body: string;
    linkPath: string;
    linkUrl: string;
    metadata: Record<string, unknown>;
    emailSubject: string;
    emailHtml: string;
    emailTemplate: string;
    pushTag: string;
    pushType: string;
  }
) {
  let inAppCount = 0;
  let emailCount = 0;
  let clubMessageCount = 0;
  const pushUserIds: string[] = [];
  let eligible = 0;

  for (const membership of memberships || []) {
    if (membership.membership_type === "non_member") continue;
    if (opts.skipMembershipIds?.has(membership.id)) continue;
    eligible += 1;

    const channels = opts.channelsFor(membership);
    if (!channels.inApp && !channels.email && !channels.push) continue;

    /* MEMBERSHIP_RENEWAL_CHAT */
    const renewalOutbound =
      opts.metadata?.type === "membership_renewal" &&
      (channels.inApp || channels.email || channels.push);

    if (renewalOutbound && membership.id) {
      const chatBody = opts.linkPath
        ? `${opts.body}\n\nRenew membership: ${opts.linkPath}`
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
      const { error: notifError } = await supabase.from("notifications").insert({
        user_id: membership.user_id,
        club_id: opts.clubId,
        title: opts.title,
        body: opts.body,
        read: false,
        is_read: false,
        metadata: { ...opts.metadata, link_path: opts.linkPath },
      });
      if (!notifError) inAppCount += 1;
      else console.warn("notification insert", notifError);
    }

    if (channels.email && membership.email) {
      const { error: emailError } = await supabase.functions.invoke("send-club-email", {
        body: {
          to: membership.email,
          subject: opts.emailSubject,
          html: opts.emailHtml,
          template: opts.emailTemplate,
        },
      });
      if (!emailError) emailCount += 1;
      else console.warn("send-club-email", emailError);
    }

    if (channels.push && membership.user_id) {
      pushUserIds.push(membership.user_id);
    }
  }

  let pushSent = 0;
  let pushNote = "";
  const uniquePushUserIds = [...new Set(pushUserIds)];
  if (uniquePushUserIds.length > 0) {
    const pushResult = await sendWebPushToUsers(supabase, uniquePushUserIds, {
      title: opts.title,
      body: opts.body,
      /* RENEWAL_LINK_FIX */
      url: opts.linkPath?.startsWith("/") ? opts.linkPath : opts.linkUrl,
      tag: opts.pushTag,
      type: opts.pushType,
    });
    pushSent = pushResult.sent;
    pushNote = pushResult.note || "";
  }

  return {
    inApp: inAppCount,
    email: emailCount,
    push: pushSent,
    pushNote,
    eligible,
    clubMessage: clubMessageCount,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

  let eventIdFilter: string | null = null;
  let newsIdFilter: string | null = null;
  let membershipIdFilter: string | null = null;
  let clubIdFilter: string | null = null;
  let jobType: string | null = null;
  let forceResend = false;
  try {
    const body = await req.json();
    if (body?.eventId && typeof body.eventId === "string") {
      eventIdFilter = body.eventId;
    }
    if (body?.newsId && typeof body.newsId === "string") {
      newsIdFilter = body.newsId;
    }
    if (body?.type && typeof body.type === "string") {
      jobType = body.type;
    }
    if (body?.force === true) {
      forceResend = true;
    }
    if (body?.membershipId && typeof body.membershipId === "string") {
      membershipIdFilter = body.membershipId;
    }
    if (body?.clubId && typeof body.clubId === "string") {
      clubIdFilter = body.clubId;
    }
  } catch {
    // empty body is fine
  }

  let authorized = isServiceAuthorized(req);
  if (!authorized && isScheduledBatchInvoke(req, eventIdFilter, newsIdFilter, forceResend) && !membershipIdFilter) {
    authorized = true;
  }
  /* CLUB_ADMIN_AUTH_V2 */
  if (!authorized && (eventIdFilter || newsIdFilter || membershipIdFilter || clubIdFilter) && anonKey) {
    const authHeader = req.headers.get("authorization") || "";
    if (authHeader.startsWith("Bearer ")) {
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await userClient.auth.getUser();
      if (userData?.user) {
        const { data: isSuper } = await userClient.rpc("user_is_platform_superuser");
        const rpcCanAdminClub = async (clubId: string, permission: string) => {
          if (!clubId) return false;
          if (isSuper === true) return true;
          const { data: ok } = await userClient.rpc("user_has_club_admin_permission", {
            p_club_id: clubId,
            p_permission: permission,
          });
          return ok === true;
        };

        if (eventIdFilter) {
          const { data: eventRow } = await userClient
            .from("events")
            .select("id, club_id")
            .eq("id", eventIdFilter)
            .maybeSingle();
          if (eventRow?.club_id && (await rpcCanAdminClub(eventRow.club_id, "events"))) {
            authorized = true;
          }
        }
        if (!authorized && newsIdFilter) {
          const { data: newsRow } = await userClient
            .from("club_news")
            .select("id, club_id")
            .eq("id", newsIdFilter)
            .maybeSingle();
          if (newsRow?.club_id && (await rpcCanAdminClub(newsRow.club_id, "news"))) {
            authorized = true;
          }
        }
        if (!authorized && membershipIdFilter) {
          const { data: membershipRow } = await userClient
            .from("household_memberships")
            .select("id, club_id")
            .eq("id", membershipIdFilter)
            .maybeSingle();
          if (membershipRow?.club_id && (await rpcCanAdminClub(membershipRow.club_id, "membership"))) {
            authorized = true;
          }
        }
        if (!authorized && clubIdFilter && jobType === "membership_renewal") {
          if (await rpcCanAdminClub(clubIdFilter, "membership")) {
            authorized = true;
          }
        }
      }
    }
  }

  if (!authorized) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const now = new Date();
    const nowIso = now.toISOString();
    const lookbackHours = Math.max(
      1,
      Number(Deno.env.get("NOMINATIONS_OPEN_LOOKBACK_HOURS") || "168")
    );
    const lookbackIso = new Date(Date.now() - lookbackHours * 60 * 60 * 1000).toISOString();
    const siteUrl = (Deno.env.get("SITE_URL") || "https://rcraceday.com").replace(/\/$/, "");
    const summary: Array<Record<string, unknown>> = [];

    const shouldProcessOpen = !jobType || jobType === "nominations_open";
    const shouldProcessReminder = !jobType || jobType === "nominations_reminder";
    const shouldProcessNews = !jobType || jobType === "club_news";
    const shouldProcessMembershipRenewal = !jobType || jobType === "membership_renewal";

    if (shouldProcessOpen) {
      let eventsQuery = supabase
        .from("events")
        .select(
          "id, club_id, name, track, nominations_open, notify_nominations_open, nominations_open_notified_at"
        )
        .not("nominations_open", "is", null)
        .lte("nominations_open", nowIso);

      if (!forceResend) {
        eventsQuery = eventsQuery.is("nominations_open_notified_at", null);
        eventsQuery = eventsQuery.eq("is_published", true);
        eventsQuery = eventsQuery.gte("nominations_open", lookbackIso);
      }

      if (eventIdFilter) {
        eventsQuery = eventsQuery.eq("id", eventIdFilter);
      }

      const perRunLimit = eventIdFilter ? 1 : Number(Deno.env.get("NOMINATIONS_OPEN_BATCH_SIZE") || "1");
      const { data: events, error: eventsError } = await eventsQuery
        .order("nominations_open", { ascending: true })
        .limit(perRunLimit);

      if (eventsError) {
        return new Response(JSON.stringify({ error: eventsError.message }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      for (const event of events || []) {
        const { data: clubRow } = await supabase
          .from("clubs")
          .select("slug, name")
          .eq("id", event.club_id)
          .maybeSingle();

        const clubSlug = clubRow?.slug || "";
        const clubName = htmlToPlainText(clubRow?.name) || "Club";
        const eventName = htmlToPlainText(event.name) || "Event";
        const linkPath = clubSlug ? `/${clubSlug}/app/events/${event.id}/nominate` : "/";
        const linkUrl = `${siteUrl}${linkPath}`;

        const { memberships, error: membError } = await loadActiveMemberships(
          supabase,
          event.club_id
        );
        if (membError) {
          console.error("memberships", membError);
          continue;
        }

        const result = await deliverToMemberships(supabase, memberships, {
          channelsFor: (membership) => channelsForMember(membership, event),
          clubId: event.club_id,
          title: `${clubName}: nominations open`,
          body: `${eventName}. Tap to nominate.`,
          linkPath,
          linkUrl,
          metadata: { type: "nominations_open", event_id: event.id },
          emailSubject: `${clubName}: nominations open - ${eventName}`,
          emailHtml: `<p>Nominations are now open for <strong>${eventName}</strong> at ${clubName}.</p>${
            linkPath ? `<p><a href="${linkUrl}">Nominate now</a></p>` : ""
          }`,
          emailTemplate: "nominations_open",
          pushTag: `nominations_open:${event.id}`,
          pushType: "nominations_open",
        });

        const delivered = result.inApp + result.email + result.push;
        if (delivered > 0 || result.eligible === 0) {
          const { error: markError } = await supabase
            .from("events")
            .update({ nominations_open_notified_at: nowIso })
            .eq("id", event.id);
          if (markError) console.error("mark notified", markError);
        } else {
          console.warn(
            "nominations-open: 0 delivered but eligible members exist; not marking notified",
            event.id
          );
        }

        summary.push({
          type: "nominations_open",
          eventId: event.id,
          inApp: result.inApp,
          email: result.email,
          push: result.push,
          pushNote: result.pushNote,
          eligible: result.eligible,
          markedNotified: delivered > 0 || result.eligible === 0,
        });
      }
    }

    if (shouldProcessReminder) {
      let reminderQuery = supabase
        .from("events")
        .select(
          "id, club_id, name, nominations_open, nominations_close, nominations_reminder_at, nominations_reminder_message, nominations_reminder_notified_at, notify_nominations_reminder, is_published"
        )
        .eq("notify_nominations_reminder", true)
        .not("nominations_reminder_at", "is", null)
        .lte("nominations_reminder_at", nowIso);

      if (!forceResend) {
        reminderQuery = reminderQuery.is("nominations_reminder_notified_at", null);
        reminderQuery = reminderQuery.eq("is_published", true);
        reminderQuery = reminderQuery.gte("nominations_reminder_at", lookbackIso);
      }

      if (eventIdFilter) {
        reminderQuery = reminderQuery.eq("id", eventIdFilter);
      }

      const reminderLimit = eventIdFilter ? 1 : Number(Deno.env.get("NOMINATIONS_OPEN_BATCH_SIZE") || "1");
      const { data: reminderEvents, error: reminderError } = await reminderQuery
        .order("nominations_reminder_at", { ascending: true })
        .limit(reminderLimit);

      if (reminderError) {
        console.error("reminder query", reminderError);
      } else {
        for (const event of reminderEvents || []) {
          if (!forceResend) {
            if (event.nominations_open && new Date(event.nominations_open) > now) continue;
            if (event.nominations_close && new Date(event.nominations_close) < now) continue;
          }

          const { data: clubRow } = await supabase
            .from("clubs")
            .select("slug, name")
            .eq("id", event.club_id)
            .maybeSingle();

          const clubSlug = clubRow?.slug || "";
          const clubName = htmlToPlainText(clubRow?.name) || "Club";
          const eventName = htmlToPlainText(event.name) || "Event";
          const message =
            String(event.nominations_reminder_message || "").trim() ||
            `${eventName}. Don't forget to nominate.`;
          const linkPath = clubSlug ? `/${clubSlug}/app/events/${event.id}/nominate` : "/";
          const linkUrl = `${siteUrl}${linkPath}`;

          const { data: nominatedRows } = await supabase
            .from("nominations")
            .select("group_id")
            .eq("event_id", event.id)
            .not("group_id", "is", null);
          const skipMembershipIds = new Set(
            (nominatedRows || []).map((row: { group_id: string }) => row.group_id).filter(Boolean)
          );

          const { memberships, error: membError } = await loadActiveMemberships(
            supabase,
            event.club_id
          );
          if (membError) {
            console.error("memberships", membError);
            continue;
          }

          const result = await deliverToMemberships(supabase, memberships, {
            channelsFor: () => ({ inApp: true, email: true, push: true }),
            skipMembershipIds,
            clubId: event.club_id,
            title: `${clubName}: nomination reminder`,
            body: message,
            linkPath,
            linkUrl,
            metadata: { type: "nominations_reminder", event_id: event.id },
            emailSubject: `${clubName}: nomination reminder - ${eventName}`,
            emailHtml: `<p>${message}</p><p><strong>${eventName}</strong> at ${clubName}.</p>${
              linkPath ? `<p><a href="${linkUrl}">Nominate now</a></p>` : ""
            }`,
            emailTemplate: "nominations_reminder",
            pushTag: `nominations_reminder:${event.id}`,
            pushType: "nominations_reminder",
          });

          const delivered =
            result.inApp + result.email + result.push + (result.clubMessage || 0);
          if (delivered > 0 || result.eligible === 0) {
            const { error: markError } = await supabase
              .from("events")
              .update({ nominations_reminder_notified_at: nowIso })
              .eq("id", event.id);
            if (markError) console.error("mark reminder notified", markError);
          }

          summary.push({
            type: "nominations_reminder",
            eventId: event.id,
            inApp: result.inApp,
            email: result.email,
            push: result.push,
            pushNote: result.pushNote,
            eligible: result.eligible,
            markedNotified: delivered > 0 || result.eligible === 0,
          });
        }
      }
    }

    if (shouldProcessNews) {
      let newsQuery = supabase
        .from("club_news")
        .select(
          "id, club_id, title, body, is_published, published_at, notify_members, notify_mode, notify_at, notified_at"
        )
        .eq("notify_members", true)
        .eq("is_published", true);

      if (!forceResend) {
        newsQuery = newsQuery.is("notified_at", null);
      }

      if (newsIdFilter) {
        newsQuery = newsQuery.eq("id", newsIdFilter);
      }

      const newsLimit = newsIdFilter ? 1 : Number(Deno.env.get("NOMINATIONS_OPEN_BATCH_SIZE") || "1");
      const { data: newsRows, error: newsError } = await newsQuery
        .order("created_at", { ascending: true })
        .limit(20);

      if (newsError) {
        console.error("news query", newsError);
      } else {
        const dueNews = (newsRows || [])
          .filter((item: any) => {
            if (forceResend && newsIdFilter) return true;
            if (item.notify_mode === "scheduled") {
              if (!item.notify_at) return false;
              const at = new Date(item.notify_at);
              if (at > now) return false;
              if (!forceResend && at.toISOString() < lookbackIso) return false;
              return true;
            }
            const publishedAt = item.published_at ? new Date(item.published_at) : now;
            if (!forceResend && publishedAt.toISOString() < lookbackIso) return false;
            return publishedAt <= now;
          })
          .slice(0, newsLimit);

        for (const item of dueNews) {
          const { data: clubRow } = await supabase
            .from("clubs")
            .select("slug, name")
            .eq("id", item.club_id)
            .maybeSingle();

          const clubSlug = clubRow?.slug || "";
          const clubName = htmlToPlainText(clubRow?.name) || "Club";
          const title = String(item.title || "Club news").trim();
          const excerpt = htmlToPlainText(item.body).slice(0, 160);
          const linkPath = clubSlug ? `/${clubSlug}/app/news/${item.id}` : "/";
          const linkUrl = `${siteUrl}${linkPath}`;

          const { memberships, error: membError } = await loadActiveMemberships(
            supabase,
            item.club_id
          );
          if (membError) {
            console.error("memberships", membError);
            continue;
          }

          const result = await deliverToMemberships(supabase, memberships, {
            channelsFor: () => ({ inApp: true, email: true, push: true }),
            clubId: item.club_id,
            title: `${clubName}: ${title}`,
            body: excerpt || title,
            linkPath,
            linkUrl,
            metadata: { type: "club_news", news_id: item.id },
            emailSubject: `${clubName}: ${title}`,
            emailHtml: `<p>${title}</p>${
              excerpt ? `<p>${excerpt}</p>` : ""
            }${linkPath ? `<p><a href="${linkUrl}">Read more</a></p>` : ""}`,
            emailTemplate: "club_news",
            pushTag: `club_news:${item.id}`,
            pushType: "club_news",
          });

          const delivered =
            result.inApp + result.email + result.push + (result.clubMessage || 0);
          if (delivered > 0 || result.eligible === 0) {
            const { error: markError } = await supabase
              .from("club_news")
              .update({ notified_at: nowIso })
              .eq("id", item.id);
            if (markError) console.error("mark news notified", markError);
          }

          summary.push({
            type: "club_news",
            newsId: item.id,
            inApp: result.inApp,
            email: result.email,
            push: result.push,
            pushNote: result.pushNote,
            eligible: result.eligible,
            markedNotified: delivered > 0 || result.eligible === 0,
          });
        }
      }
    }


    /* MEMBERSHIP_RENEWAL_JOB */
    if (shouldProcessMembershipRenewal) {
      let renewalQuery = supabase
        .from("household_memberships")
        .select(
          "id, club_id, user_id, email, start_date, end_date, duration, period, status, membership_type, is_life_member, notification_preferences, membership_renewal_notified, primary_first_name, primary_last_name"
        )
        .not("user_id", "is", null)
        .neq("membership_type", "non_member")
        .eq("is_life_member", false)
        .not("end_date", "is", null);

      if (clubIdFilter) renewalQuery = renewalQuery.eq("club_id", clubIdFilter);
      if (membershipIdFilter) renewalQuery = renewalQuery.eq("id", membershipIdFilter);

      if (!membershipIdFilter) {
        /* MEMBERSHIP_RENEWAL_DELIVERY */
        renewalQuery = renewalQuery
          .lte("end_date", renewalAlertHorizonDate())
          .order("end_date", { ascending: true });
      }

      const renewalBatch = membershipIdFilter
        ? 1
        : Number(Deno.env.get("MEMBERSHIP_RENEWAL_BATCH_SIZE") || "25");

      const { data: renewalRows, error: renewalError } = await renewalQuery.limit(renewalBatch);

      if (renewalError) {
        console.error("membership renewal query", renewalError);
      } else {
        const renewalSettingsByClub = new Map<
          string,
          { slug: string; name: string; settings: ReturnType<typeof mergeMembershipRenewalSettings> }
        >();

        for (const membership of renewalRows || []) {
          const days = daysUntilEndDate(membership.end_date) ?? 0;
          let clubSlug = "";
          let clubName = "Club";
          let clubRenewalSettings = mergeMembershipRenewalSettings(null);

          if (membership.club_id) {
            let cached = renewalSettingsByClub.get(membership.club_id);
            if (!cached) {
              const { data: clubRow } = await supabase
                .from("clubs")
                .select("slug, name, membership_renewal_settings")
                .eq("id", membership.club_id)
                .maybeSingle();
              cached = {
                slug: clubRow?.slug ? String(clubRow.slug) : "",
                name: htmlToPlainText(clubRow?.name) || "Club",
                settings: mergeMembershipRenewalSettings(clubRow?.membership_renewal_settings),
              };
              renewalSettingsByClub.set(membership.club_id, cached);
            }
            clubSlug = cached.slug;
            clubName = cached.name;
            clubRenewalSettings = cached.settings;
          }

          let kind = pickRenewalAlert(membership);
          if (forceResend && membershipIdFilter) {
            kind = renewalAlertForForce(membership) ?? kind ?? "expiring_7";
          }
          if (!kind) continue;

          /* MEMBERSHIP_RENEWAL_WINDOWS */
          if (kind !== "expired") {
            const inferredProduct = inferProductFromMembership(membership, clubRenewalSettings);
            if (
              !isMembershipRenewalOpen(
                clubRenewalSettings,
                inferredProduct,
                new Date(),
                membership.end_date
              )
            ) {
              continue;
            }
          }
          if (!clubSlug) {
            console.error("membership renewal: missing club slug", membership.id, membership.club_id);
            continue;
          }
          const memberName =
            [membership.primary_first_name, membership.primary_last_name]
              .filter(Boolean)
              .join(" ")
              .trim() || "Member";
          const linkPath = `/${clubSlug}/app/membership/renew`;
          const linkUrl = `${siteUrl}${linkPath}`;
          const endLabel = endDateKey(membership.end_date);

          let title = `${clubName}: membership renewal`;
          let body = "";
          if (kind === "expired") {
            title = `${clubName}: membership expired`;
            body = `${memberName}, your membership expired${endLabel ? ` on ${endLabel}` : ""}. Renew to stay current.`;
          } else if (kind === "expiring_7") {
            body = `${memberName}, your membership expires in ${days} day(s) (${endLabel}). Renew soon.`;
          } else {
            body = `${memberName}, your membership expires in ${days} day(s) (${endLabel}).`;
          }

          const renewalChannels = channelsForMembershipRenewal(membership);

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
            emailHtml: `<p>${body}</p>${
              linkPath ? `<p><a href="${linkUrl}">Renew membership</a></p>` : ""
            }`,
            emailTemplate: "membership_renewal",
            pushTag: `membership_renewal:${membership.id}:${kind}:${endLabel}`,
            pushType: "membership_renewal",
          });

          const delivered =
            result.inApp + result.email + result.push + (result.clubMessage || 0);
          if (membershipRenewalDeliveryOk(renewalChannels, result)) {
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
            clubMessage: result.clubMessage || 0,
            delivered,
          });
        }
      }
    }

    return new Response(JSON.stringify({ processed: summary.length, summary }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error(err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Unknown error" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
