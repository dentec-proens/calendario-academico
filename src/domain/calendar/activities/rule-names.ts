/**
 * The names of the 2027 activities that carried their rule until consup-292-2027-v18, by activity.
 * A date keeps the name it was created with, so a date still named exactly so, and linked to that
 * activity, takes the new name; a name the campus wrote stays. The migration renames the stored
 * dates, and the reading of a save renames those an editor opened before it still sends. Both
 * leave in the contraction.
 */
const namesWithRule: ReadonlyMap<string, { readonly old: string; readonly name: string }> = new Map(
  [
    [
      'robotics',
      {
        old: 'Fase local da Olimpíada Brasileira de Robótica — até 31/08/2027',
        name: 'Fase local da Olimpíada Brasileira de Robótica',
      },
    ],
    [
      'course-showcase',
      { old: 'Mostra de Cursos do campus — até 30/09/2027', name: 'Mostra de Cursos do campus' },
    ],
    [
      'pedagogical-training',
      { old: 'Formação pedagógica — mínimo de 40 horas anuais', name: 'Formação pedagógica' },
    ],
    [
      'collective-planning',
      {
        old: 'Planejamento/replanejamento coletivo — mínimo de 20 horas anuais',
        name: 'Planejamento/replanejamento coletivo',
      },
    ],
    [
      'women-week',
      {
        old: 'Semana de Valorização de Mulheres que Fizeram História — segunda semana de março',
        name: 'Semana de Valorização de Mulheres que Fizeram História',
      },
    ],
    [
      'ethics-week',
      {
        old: 'Semana da Ética e da Cidadania — primeira semana de maio',
        name: 'Semana da Ética e da Cidadania',
      },
    ],
    [
      'cultural-week',
      { old: 'Semana Cultural Interescolar — outubro', name: 'Semana Cultural Interescolar' },
    ],
  ],
);

/** The date with the new name, or the same date when its name is not an old one of its activity. */
export function withoutRuleInName<T extends { name: string; activity?: { activityId: string } }>(
  event: T,
): T {
  const names = event.activity && namesWithRule.get(event.activity.activityId);
  return names && event.name === names.old ? { ...event, name: names.name } : event;
}
