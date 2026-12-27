import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/supabaseClient";
import { useClub } from "@/app/providers/ClubProvider";
import { useMembership } from "@/app/providers/MembershipProvider";
import { useDrivers } from "@/app/providers/DriverProvider";
import { useProfile } from "@/app/providers/ProfileProvider";
import { buildHouseholdResultNameKeys } from "@/app/lib/results/resultsRowHighlight";
import { loadHouseholdResultEventIds } from "@/app/lib/results/loadHouseholdResultEventIds";
import useTheme from "@/app/providers/useTheme";
import PageTitle from "@/components/ui/PageTitle";
import { useTranslation } from "@/app/i18n/I18nContext";
import FilterDropdown from "@/components/ui/FilterDropdown";
import PageFilterBar from "@/components/ui/PageFilterBar";
import { filterSummaryFromParts, readPageFilterPrefs } from "@/app/lib/pageFilterPrefs";
import { usePageFilterPrefs } from "@/app/lib/usePageFilterPrefs";
import { CalendarDaysIcon } from "@heroicons/react/24/solid";
import {
  extractYearsFromEvents,
  matchesEventTrackFilter,
  matchesEventsCategoryFilter,
} from "./events-sections/helpers";
import { loadPublishedResultEventIds } from "@/app/lib/results/loadEventResults";
import { eventTouchesYear } from "./calendar/calendarHelpers";
import EventsYearList from "./events-sections/EventsYearList";
import { loadHouseholdNominationSummaries } from "@/app/lib/householdNominationSummaries";

function getEventEndDate(event) {
  if (event.is_multi_day && Array.isArray(event.days) && event.days.length > 0) {
    return new Date(event.days[event.days.length - 1].date);
  }
  return new Date(event.event_date);
}

export default function Events() {
  const { palette } = useTheme();
  const { t } = useTranslation();
  const brand = palette.primary;
  const { clubSlug } = useParams();
  const [searchParams] = useSearchParams();
  const { club } = useClub();
  const { membership } = useMembership();
  const { drivers } = useDrivers();
  const { profile } = useProfile();

  const currentYear = new Date().getFullYear();
  const categoryFromUrl = searchParams.get("category");
  const initialCategory =
    categoryFromUrl === "major" || categoryFromUrl === "club" || categoryFromUrl === "all"
      ? categoryFromUrl
      : "all";

  const savedEventsFilters = useMemo(
    () => readPageFilterPrefs(clubSlug, "events"),
    [clubSlug]
  );

  const [view, setView] = useState(() => savedEventsFilters?.view ?? "upcoming");
  const [selectedYear, setSelectedYear] = useState(
    () => savedEventsFilters?.selectedYear ?? currentYear
  );
  const [events, setEvents] = useState([]);
  const [trackNames, setTrackNames] = useState({});
  const [tracks, setTracks] = useState([]);
  const [trackFilter, setTrackFilter] = useState(() => savedEventsFilters?.trackFilter ?? "all");
  const [categoryFilter, setCategoryFilter] = useState(() => {
    if (categoryFromUrl) return initialCategory;
    return savedEventsFilters?.categoryFilter ?? "all";
  });
  const [loading, setLoading] = useState(true);
  const [nominatedEventIds, setNominatedEventIds] = useState(() => new Set());
  const [nominationSummaries, setNominationSummaries] = useState(() => new Map());
  const [eventsWithNominations, setEventsWithNominations] = useState(() => new Set());
  const [eventsWithResults, setEventsWithResults] = useState(() => new Set());
  const [householdResultEventIds, setHouseholdResultEventIds] = useState(() => new Set());

  const householdResultMatch = useMemo(() => {
    const driverIds = new Set((drivers || []).map((d) => d.id).filter(Boolean));
    const driverNameKeys = buildHouseholdResultNameKeys(drivers, { membership, profile });
    return { driverIds, driverNameKeys };
  }, [drivers, membership, profile]);

  useEffect(() => {
    const next = searchParams.get("category");
    if (next === "major" || next === "club" || next === "all") {
      setCategoryFilter(next);
    }
  }, [searchParams]);

  const eventsFilterPrefs = useMemo(
    () => ({
      view,
      categoryFilter,
      trackFilter,
      selectedYear,
    }),
    [view, categoryFilter, trackFilter, selectedYear]
  );
  usePageFilterPrefs(clubSlug, "events", eventsFilterPrefs);

  useEffect(() => {
    async function loadEvents() {
      if (!club?.id) return;

      setLoading(true);

      const { data = [] } = await supabase
        .from("events")
        .select("*")
        .eq("club_id", club.id)
        .eq("is_published", true)
        .order("event_date", { ascending: true });

      const { data: clubTracks = [] } = await supabase
        .from("club_tracks")
        .select("id, name")
        .eq("club_id", club.id)
        .order("name");

      if (clubTracks.length > 0) {
        setTracks(clubTracks);
        setTrackNames(
          clubTracks.reduce((names, track) => {
            names[track.id] = track.name;
            return names;
          }, {})
        );
      } else {
        const trackIds = data.map((event) => event.track).filter(Boolean);
        if (trackIds.length > 0) {
          const { data: eventTracks = [] } = await supabase
            .from("club_tracks")
            .select("id, name")
            .in("id", trackIds);

          setTracks(eventTracks);
          setTrackNames(
            eventTracks.reduce((names, track) => {
              names[track.id] = track.name;
              return names;
            }, {})
          );
        } else {
          setTracks([]);
          setTrackNames({});
        }
      }

      const eventIds = data.map((event) => event.id).filter(Boolean);
      if (eventIds.length > 0) {
        const { data: nominationRows = [] } = await supabase
          .from("nominations")
          .select("event_id")
          .in("event_id", eventIds);
        setEventsWithNominations(
          new Set(nominationRows.map((row) => row.event_id).filter(Boolean))
        );
        setEventsWithResults(await loadPublishedResultEventIds(eventIds));
      } else {
        setEventsWithNominations(new Set());
        setEventsWithResults(new Set());
      }

      setEvents(data);
      setLoading(false);
    }

    loadEvents();
  }, [club?.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadHouseholdNominations() {
      const eventIds = events.map((event) => event.id).filter(Boolean);
      if (!membership?.id) {
        setNominatedEventIds(new Set());
        setNominationSummaries(new Map());
        return;
      }

      const { nominatedEventIds: ids, summariesByEventId } =
        await loadHouseholdNominationSummaries(membership.id, eventIds);

      if (cancelled) return;
      setNominatedEventIds(ids);
      setNominationSummaries(summariesByEventId);
    }

    loadHouseholdNominations();
    return () => {
      cancelled = true;
    };
  }, [membership?.id, events]);

  useEffect(() => {
    let cancelled = false;

    async function loadHouseholdResults() {
      const eventIds = events.map((event) => event.id).filter(Boolean);
      const { driverIds, driverNameKeys } = householdResultMatch;
      if (
        !eventIds.length ||
        (!driverIds.size && !driverNameKeys.size)
      ) {
        setHouseholdResultEventIds(new Set());
        return;
      }

      const ids = await loadHouseholdResultEventIds(eventIds, driverIds, driverNameKeys);
      if (!cancelled) setHouseholdResultEventIds(ids);
    }

    loadHouseholdResults();
    return () => {
      cancelled = true;
    };
  }, [events, householdResultMatch]);

  const yearOptions = useMemo(() => {
    const fromEvents = extractYearsFromEvents(events);
    const set = new Set([currentYear - 1, currentYear, currentYear + 1]);
    fromEvents.forEach((y) => set.add(y));
    return [...set].sort((a, b) => b - a);
  }, [events, currentYear]);

  const previousYearOptions = useMemo(
    () => yearOptions.filter((y) => y < currentYear),
    [yearOptions, currentYear]
  );

  const activePreviousYear = previousYearOptions.includes(selectedYear)
    ? selectedYear
    : previousYearOptions[0] ?? currentYear - 1;

  const now = new Date();

  const displayedEvents = useMemo(() => {
    const trackMatch = (event) => matchesEventTrackFilter(event, trackFilter);
    const categoryMatch = (event) => matchesEventsCategoryFilter(event, categoryFilter);

    let list = events;
    if (view === "year") {
      list = events.filter((event) => eventTouchesYear(event, activePreviousYear));
    } else if (view === "fullYear") {
      list = events.filter((event) => eventTouchesYear(event, currentYear));
    } else {
      list = events.filter((event) => getEventEndDate(event) >= now);
    }

    return list.filter(trackMatch).filter(categoryMatch);
  }, [events, view, activePreviousYear, currentYear, trackFilter, categoryFilter, now]);

  const listYear =
    view === "fullYear" ? currentYear : view === "year" ? activePreviousYear : null;

  const viewOptions = useMemo(
    () => [
      { value: "fullYear", label: t("events.viewFullYear") },
      { value: "upcoming", label: t("events.viewUpcoming") },
      { value: "year", label: t("events.viewPreviousYears") },
    ],
    [t]
  );
  const categoryOptions = useMemo(
    () => [
      { value: "all", label: t("events.filterShowAll") },
      { value: "club", label: t("events.filterClubMeets") },
      { value: "major", label: t("events.filterMajorEvents") },
    ],
    [t]
  );
  const trackOptions = useMemo(
    () => [
      { value: "all", label: t("calendarUi.allTracks") },
      ...tracks.map((track) => ({ value: track.id, label: track.name })),
    ],
    [tracks, t]
  );
  const yearOptionsList = useMemo(
    () => previousYearOptions.map((y) => ({ value: y, label: String(y) })),
    [previousYearOptions]
  );

  const filterSummaryText = useMemo(() => {
    const viewLabel = viewOptions.find((o) => o.value === view)?.label || view;
    const categoryLabel = categoryOptions.find((o) => o.value === categoryFilter)?.label || categoryFilter;
    const parts = [viewLabel, categoryLabel];
    if (tracks.length > 1) {
      const trackLabel = trackOptions.find((o) => o.value === trackFilter)?.label;
      if (trackLabel) parts.push(trackLabel);
    }
    if (view === "year" && previousYearOptions.length > 0) {
      parts.push(String(activePreviousYear));
    }
    return filterSummaryFromParts(parts);
  }, [
    view,
    categoryFilter,
    trackFilter,
    tracks.length,
    viewOptions,
    categoryOptions,
    trackOptions,
    activePreviousYear,
    previousYearOptions.length,
  ]);

  function renderEventFilters({ fullWidth }) {
    const dropdownProps = {
      compact: true,
      fullWidth,
      className: fullWidth ? "min-w-0 w-full" : "shrink-0",
    };
    return (
      <>
        <FilterDropdown
          {...dropdownProps}
          value={view}
          onChange={setView}
          ariaLabel={t("events.viewModeLabel")}
          options={viewOptions}
        />
        <FilterDropdown
          {...dropdownProps}
          value={categoryFilter}
          onChange={setCategoryFilter}
          ariaLabel={t("events.categoryFilterLabel")}
          options={categoryOptions}
        />
        {tracks.length > 1 && (
          <FilterDropdown
            {...dropdownProps}
            value={trackFilter}
            onChange={setTrackFilter}
            ariaLabel={t("calendarUi.filterTrack")}
            options={trackOptions}
          />
        )}
        {view === "year" && previousYearOptions.length > 0 && (
          <FilterDropdown
            {...dropdownProps}
            value={activePreviousYear}
            onChange={(y) => setSelectedYear(Number(y))}
            ariaLabel={t("calendarUi.filterYear")}
            options={yearOptionsList}
          />
        )}
      </>
    );
  }

  return (
    <>
      <PageTitle
        icon={CalendarDaysIcon}
        title={t("events.title")}
        style={{ color: brand }}
      />

      <main className="app-page-main">
        <PageFilterBar
          brand={brand}
          filterLabel={t("events.filtersLabel")}
          summaryText={filterSummaryText}
          mobileFilters={renderEventFilters({ fullWidth: true })}
          desktopFilters={renderEventFilters({ fullWidth: false })}
        />

        {loading && <p className="text-text-muted text-center">{t("events.loading")}</p>}

        {!loading && displayedEvents.length === 0 && (
          <p className="text-text-muted text-center">
            {view === "upcoming" && t("events.noUpcoming")}
            {view === "fullYear" && t("calendarUi.noEventsYear", { year: currentYear })}
            {view === "year" &&
              (previousYearOptions.length === 0
                ? t("calendarUi.noEventsYear", { year: currentYear - 1 })
                : t("calendarUi.noEventsYear", { year: activePreviousYear }))}
          </p>
        )}

        {!loading && displayedEvents.length > 0 && (
          <EventsYearList
            year={listYear}
            events={displayedEvents}
            clubSlug={clubSlug}
            trackNames={trackNames}
            eventsWithResults={eventsWithResults}
            nominatedEventIds={nominatedEventIds}
            householdResultEventIds={householdResultEventIds}
            nominationSummaries={nominationSummaries}
            eventsWithNominations={eventsWithNominations}
          />
        )}
      </main>
    </>
  );
}
