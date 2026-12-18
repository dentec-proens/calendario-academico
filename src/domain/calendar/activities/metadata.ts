/** Subjects shown by the step 6 checklist, in display order; each catalogue row declares one. */
export const activityGroups = [
  ['admission', 'Ingresso e vida acadêmica'],
  ['assessment', 'Avaliação e resultados'],
  ['teaching', 'Docentes: documentos e formação'],
  ['campus', 'Eventos, semanas e comunidade'],
  ['other', 'Outros eventos e impedimentos'],
] as const;
export type ActivityGroup = (typeof activityGroups)[number][0];

/**
 * Subjects offered in the Activities step filter: `other` holds only vacations, which live in
 * their own step, so listing it in the filter would always yield an empty option.
 */
export const checklistActivityGroups = activityGroups.filter(([id]) => id !== 'other');

/**
 * Display order of activity IDs inside each subject group. Presentation sorts by this table
 * without disturbing `expandRules`, which groups rows by repetition basis.
 */
export const activityDisplayOrder: Readonly<Record<ActivityGroup, readonly string[]>> = {
  admission: [
    'admission-notice',
    'regular-admission-notice',
    'registration',
    'enrolment',
    'adjustment',
    'recognition',
    'withdrawal',
    'component-cancellation',
  ],
  assessment: [
    'stage',
    'results',
    'council',
    'pedagogical-meeting',
    'final',
    'final-appeal',
    'extraordinary-council',
    'diary',
  ],
  teaching: ['teaching-plan', 'pit', 'rit', 'pedagogical-training', 'collective-planning'],
  campus: [
    'family-meeting',
    'campus-events',
    'alumni-meeting',
    'internship-event',
    'robotics',
    'course-showcase',
    'women-week',
    'ethics-week',
    'cultural-week',
  ],
  other: ['school-vacation', 'teacher-vacation'],
};

/**
 * Abbreviations in the names of the art. 11, XII deadlines, with what the rules say about them.
 */
export const activityAbbreviations = {
  PIT: 'Plano Individual de Trabalho, documento que os docentes submetem a cada semestre (Art. 11, XII)',
  RIT: 'Relatório Individual de Trabalho, documento que os docentes submetem a cada semestre (Art. 11, XII)',
} as const;

/** The abbreviation an activity name uses, if any. */
export function abbreviationIn(name: string) {
  return (Object.keys(activityAbbreviations) as (keyof typeof activityAbbreviations)[]).find(
    (abbreviation) => new RegExp(`\\b${abbreviation}\\b`).test(name),
  );
}

/**
 * Which form a requirement needs. Number of hours and stage order stay in their own fields
 * (`minHours`, the stage identifier); the variant only selects the form blocks. `stage` and
 * `vacation` are filled in steps of their own and stay out of the list of activities.
 */
export type ActivityVariant = 'activity' | 'hours' | 'stage' | 'vacation';
