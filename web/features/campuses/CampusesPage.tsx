import { useNavigate } from '@tanstack/react-router';
import { useQuery } from 'convex/react';
import { calendarYears, defaultCalendarYear } from '#src/domain/policies/registry.ts';
import { useFeatureRoute } from '../../app/navigation.ts';
import { useAppSession } from '../../app/session.tsx';
import { functions } from '../../shared/convex/client.ts';
import { useUrlSearchText } from '../../shared/forms/useUrlSearchText.ts';
import type { CampusCoverage } from './campus-coverage.ts';
import CampusesPanel from './CampusesPanel.tsx';

export default function CampusesPage() {
  const { info, permissions, notify } = useAppSession();
  const route = useFeatureRoute();
  const navigate = useNavigate();
  const searchText = useUrlSearchText();

  const parsedYear = Number(route.ano);
  const year = calendarYears.includes(parsedYear) ? parsedYear : defaultCalendarYear;
  const overview = useQuery(functions.campuses.campusOverview, { year });

  function updateSearch(patch: { ano?: string; cobertura?: CampusCoverage }) {
    void navigate({
      to: '/campi',
      search: (previous) => ({
        ...previous,
        ...(patch.ano !== undefined ? { ano: patch.ano || undefined } : {}),
        ...('cobertura' in patch ? { cobertura: patch.cobertura } : {}),
      }),
      replace: true,
    });
  }

  return (
    <CampusesPanel
      overview={overview}
      year={year}
      availableYears={overview?.availableYears ?? calendarYears}
      coverage={route.cobertura}
      search={searchText.text}
      userId={info.user.id}
      canEditCalendars={permissions.editCalendars}
      canManageFlow={permissions.manageCampusFlow}
      onYearChange={(nextYear) =>
        updateSearch({ ano: nextYear === defaultCalendarYear ? '' : String(nextYear) })
      }
      onCoverageChange={(nextCoverage) => updateSearch({ cobertura: nextCoverage })}
      onSearchChange={searchText.setText}
      notify={notify}
    />
  );
}
