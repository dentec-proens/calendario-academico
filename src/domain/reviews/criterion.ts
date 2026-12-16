/** Shape of the review criteria each policy declares. */
export interface ReviewCriterion {
  id: string;
  title: string;
  item: string;
  /** Name/category search used as a weak signal; never proof of compliance. */
  pattern: string | null;
  /** What the norm requires, complete enough to assess the criterion. */
  requirement?: string;
  /** Device and decisions behind the requirement, shown next to it. */
  source?: string;
}
export interface ReviewSection {
  id: string;
  title: string;
  criteria: readonly string[];
}
export interface ReviewSource {
  id: string;
  year: number;
  title: string;
  norm: string;
}
/** Review data is module state shared by every request in a Convex isolate; keep it immutable. */
export const frozenCriteria = (criteria: ReviewCriterion[]): readonly ReviewCriterion[] =>
  Object.freeze(criteria.map((criterion) => Object.freeze(criterion)));
export const frozenSections = (sections: ReviewSection[]): readonly ReviewSection[] =>
  Object.freeze(
    sections.map((section) =>
      Object.freeze({ ...section, criteria: Object.freeze([...section.criteria]) }),
    ),
  );
/** School holidays leave out teacher vacations, which have a criterion of their own. */
export function isTeacherVacation(event: { name: string }) {
  const name = event.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /docent|professor/.test(name) && !name.includes('escolar');
}
