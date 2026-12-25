import { civilDate } from '../../src/domain/civil-date.ts';
import { expect, test } from 'vitest';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { CalendarPolicy, RulesetChange } from '../../src/domain/policies/contract.ts';
import {
  activityIds,
  type ActivityBase,
} from '../../src/domain/calendar/activities/activity-ref.ts';
import {
  activityBases,
  pairsOf,
  released2027,
  releasedGlobal,
  type ReleasedActivities,
} from '../helpers/released-activities.ts';
import {
  calendarYears,
  declaredActivityRules,
  equivalentRulesets,
  policyFor,
  reopenedCriteria,
  reviewBoundary,
  rulesetChangesBetween,
  rulesetVersion,
  rulesetVersionOfKinds,
} from '../../src/domain/policies/registry.ts';
import { kinds } from '../../src/domain/calendar/offers.ts';
import { catalogue, fingerprint, referenceSettings } from '../helpers/catalogue-reference.ts';

const boundPolicies = calendarYears.map(policyFor);
const versionOf = (policy: CalendarPolicy, year: number) =>
  policy.rulesetVersion({
    year,
    offers: [
      {
        id: 'integrado',
        kind: 'integrado' as const,
        delivery: 'a-conferir' as const,
        organization: 'anual' as const,
      },
    ],
  });

test('every bound ruleset has an ordered history ending at the current version', () => {
  expect(boundPolicies.length).toBeGreaterThan(0);
  for (const policy of boundPolicies) {
    expect(policy.catalogue.length).toBeGreaterThan(0);
    const changes = policy.rulesetChanges;
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0].effect).toBe('establishes');
    expect(new Set(changes.map((change) => change.version)).size).toBe(changes.length);
    const criteria = new Set(policy.review.criteria.map((criterion) => criterion.id));
    for (const [index, change] of changes.entries()) {
      expect(change.version.startsWith(policy.rulesetPrefix)).toBe(true);
      expect(change.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (index) expect(change.date >= changes[index - 1].date).toBe(true);
      expect(change.source.trim() && change.summary.trim()).toBeTruthy();
      if (change.effect === 'tightens' && change.criteria !== 'all')
        expect(change.criteria.length, change.version).toBeGreaterThan(0);
      for (const id of change.criteria === 'all' ? [] : (change.criteria ?? []))
        expect(criteria.has(id)).toBe(true);
    }
    expect(versionOf(policy, policy.year)).toBe(changes.at(-1)!.version);
  }
});

/**
 * Saved dates link to a declaration (ID and repetition base), and normalization rejects a link no
 * catalogue declares, so a released pair leaves only with a migration of the stored links. Pairs
 * are protected at two levels: per catalogue, so that a policy of another year cannot drop a pair
 * of its own while another still declares it, and in the global set that `activityIds()` reads,
 * which is what keeps a stored link readable.
 */
const declaredBy = (rules: readonly { id: string; repeat: ActivityBase }[]): ReleasedActivities => {
  const of = (base: ActivityBase) => [
    ...new Set(rules.filter((rule) => rule.repeat === base).map((rule) => rule.id)),
  ];
  return { once: of('once'), cycle: of('cycle'), semester: of('semester'), stage: of('stage') };
};

const protectedCatalogue = (
  name: string,
  declared: ReleasedActivities,
  released: ReleasedActivities,
) => {
  expect(
    pairsOf(released).filter((pair) => !pairsOf(declared).includes(pair)),
    `${name}: uma atividade publicada saiu do catálogo e invalidaria calendários que a vinculam. Mantenha a linha, por exemplo opcional com optionalFor.`,
  ).toEqual([]);
  expect(
    pairsOf(declared).filter((pair) => !pairsOf(released).includes(pair)),
    `${name}: registre a nova atividade em test/helpers/released-activities.ts.`,
  ).toEqual([]);
};

test('released activities stay declared by the 2027 policy, pair by pair', () => {
  const policy = policyFor(2027);
  expect(policy.rulesetPrefix).toBeDefined();
  protectedCatalogue('consup-292-2027', declaredBy(policy.catalogue), released2027);
});

test('the global set of declarations keeps every released pair readable and holds nothing else', () => {
  const global = declaredBy(declaredActivityRules());
  for (const base of activityBases)
    expect([...activityIds(base)].sort(), base).toEqual([...global[base]].sort());
  protectedCatalogue('conjunto global', global, releasedGlobal);
  // The policy's pairs belong to the global set, so no catalogue publishes outside it.
  expect(pairsOf(released2027).filter((pair) => !pairsOf(releasedGlobal).includes(pair))).toEqual(
    [],
  );
});

/**
 * Fingerprint of the expanded catalogue of the current version, over every reference
 * configuration (`referenceSettings`), checked apart from the historical archive above.
 *
 * In the hash: the review criteria, `source` included; the offers each policy excludes; and, for each configuration,
 * the window, the minimums per offer and every expanded row with all its fields (name, basis,
 * decision, criterion, term, cycles, deadline, group, category, variant, instruction, and the like)
 * and, per offer, its applicability, applicability note and counting minimums.
 *
 * Not in the hash: `required`, `applicability`, `optionalFor` and the `activity` link of the row,
 * whose effect `byModality` already carries; the observances and art. 5º classification, which
 * have their own fingerprints; and the review's `evidence` and `dayMinimums`, the policy
 * `scope` declaration and the notices, which carry text or help that does not change what the
 * calendar must satisfy. A change to any of those is a new ruleset version only through the
 * channel that fingerprints it.
 */
const currentFingerprints: Record<string, string> = {
  'consup-292-2027-v10': '38b41ac8441397415e0ec925e5b25f7c5e508dc26dc912ce665ca3bf5baede1b',
  'consup-292-2027-v11': '5e8c4a8a35b1feba8d021c736422e4987a38f2aa499588917158ebf582c34e7c',
  'consup-292-2027-v12': 'bd4b7f261e406dec2d5dca713d53116e5cb7666ad46cdacf5ca6954b762742ba',
  'consup-292-2027-v13': 'abe0073ad62ce36bb8768f4fd804fd0da91b21c82debcc283c9e12cb05a50e43',
  'consup-292-2027-v14': '67f31c7b9d9bf7bc8149bb13d931c23b5f7cebe4bac10a244a5b54661c677a3f',
  'consup-292-2027-v15': '66f3c7839bedf0a6cf4616cfed58a372a44e9367c3f754e3d5ccda2a62b2f215',
  'consup-292-2027-v16': '4156b39b6ebda1485d10af480392523b0e62981cb980f538ccff64ce832d33a8',
  'consup-292-2027-v17': '9a857e18fff4a7532c6ba191274690f9ddc48cbb088e9db45940ef8580344b74',
  'consup-292-2027-v18': '9c91d31fbfe1b62e89e66a51292c4cd5775b1e194e79b2a7688505de60e4e819',
  'consup-292-2027-v19': '360ba9e439f0cd77e641b2970093e21f5578e3b6f82f7edaa021ef022e088af7',
  'consup-292-2027-v20': '1bb13a495a2ffa0c7df731ba5675dc25f2139c6ce78783460a6b09b779a4ea31',
  'consup-292-2027-v21': '7d5dc2408cd87be71ee61a6a12123036366dc528eebd6724aef0e2a128e81264',
  'consup-292-2027-v22': '61dc151ddcba9583052d5e310b47ddcaf19d29c670ba8e7f2d132da4fdf0bdf6',
  'consup-292-2027-v23': '092f3147b2e85e22327520f155fbea7fcd2c59a1042abcd1914342c2ce5fddcb',
  'consup-292-2027-v24': 'f1a5220b3d4075b6359cd4977b33c593c797b6e74c2b2f12a51341dd2560263d',
  'consup-292-2027-v25': 'a82cf071109a7ed9fe7548d753d95c32d55a32f88e10e0829d71d32353af3371',
};

test('the expanded catalogue of the current version keeps its fingerprint', () => {
  expect(boundPolicies.length).toBeGreaterThan(0);
  for (const policy of boundPolicies) {
    const version = versionOf(policy, policy.year);
    expect(Object.keys(currentFingerprints), 'Registre a impressão da versão corrente.').toContain(
      version,
    );
    expect(fingerprint(catalogue(policy, policy.year)), version).toBe(currentFingerprints[version]);
  }
});

test('only establishing or tightening versions bind reviews and base identities', () => {
  const change = (version: string, effect: RulesetChange['effect']) =>
    ({
      version,
      effect,
      ...(effect === 'tightens' ? { criteria: 'all' } : {}),
      date: civilDate('2026-10-29'),
      source: 'Fonte sintética',
      summary: 'Mudança sintética',
    }) as RulesetChange;
  const history = [
    change('x-v1', 'establishes'),
    change('x-v2', 'relaxes'),
    change('x-v3', 'editorial'),
    change('x-v4', 'tightens'),
    change('x-v5', 'relaxes'),
  ];
  expect(history.map((item) => reviewBoundary(item.version, history))).toEqual([
    'x-v1',
    'x-v1',
    'x-v1',
    'x-v4',
    'x-v4',
  ]);
  expect(reviewBoundary('x-v9', history)).toBe('x-v9');

  expect(reviewBoundary('consup-292-2027-v2')).toBe('consup-292-2027-v1');
  expect(equivalentRulesets('consup-292-2027-v1', 'consup-292-2027-v2')).toBe(true);
  expect(equivalentRulesets('consup-292-2027-v2', 'consup-292-2027-v3')).toBe(true);
  expect(rulesetChangesBetween('consup-292-2027-v2', 'consup-292-2027-v3')).toMatchObject([
    { version: 'consup-292-2027-v3', effect: 'editorial' },
  ]);
  expect(equivalentRulesets(undefined, 'consup-292-2027-v2')).toBe(false);
  expect(equivalentRulesets('consup-292-2027-v0', 'consup-292-2027-v2')).toBe(false);
  expect(equivalentRulesets('unconfigured:2028', 'consup-292-2027-v1')).toBe(false);
  expect(
    rulesetChangesBetween('consup-292-2027-v1', 'consup-292-2027-v2').map((c) => c.version),
  ).toEqual(['consup-292-2027-v2']);
  expect(rulesetChangesBetween(undefined, 'consup-292-2027-v2')).toHaveLength(2);
});

/** Observances have their own baseline; published requirement archives stay untouched. */
const observanceFingerprints: Record<string, string> = {
  'consup-292-2027-v4': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v5': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v6': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v7': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v8': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v9': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v10': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v11': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v12': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v13': 'afa2cb2556353696ba3b20ec0f40eac2058fb230108a031380c68dde5801d0c2',
  'consup-292-2027-v14': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v15': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v16': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v17': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v18': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v19': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v20': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v21': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v22': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v23': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v24': '4adcbc4dd27bc43a6277d4e5121a3fc82c05a374fe605a055bae65c373900425',
  'consup-292-2027-v25': 'f06ae6b4da85b98f3d228ddd467ebb4b26c4db906380e6bc38a4a548b6b0ee10',
};
test('observance permissions are bound to the current ruleset history', () => {
  for (const policy of boundPolicies) {
    const version = versionOf(policy, policy.year);
    expect(bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(policy.observances))))).toBe(
      observanceFingerprints[version],
    );
  }
  expect(equivalentRulesets('consup-292-2027-v3', 'consup-292-2027-v4')).toBe(true);
  // Opening the Teacher Day to the second semester only relaxes: v14 keeps the v13 reviews.
  expect(equivalentRulesets('consup-292-2027-v13', 'consup-292-2027-v14')).toBe(true);
  // The transfer notice as a date like any other only relaxes: v15 keeps the v14 reviews.
  expect(equivalentRulesets('consup-292-2027-v14', 'consup-292-2027-v15')).toBe(true);
  // The notice once per calendar, without the cycle and its start, only relaxes too.
  expect(equivalentRulesets('consup-292-2027-v15', 'consup-292-2027-v16')).toBe(true);
});

/** The art. 5º classification has its own baseline: changing it needs a new ruleset version. */
const schoolDayFingerprints: Record<string, string> = {
  'consup-292-2027-v5': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v6': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v7': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v8': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v9': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v10': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v11': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v12': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v13': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v14': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v15': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v16': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v17': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v18': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v19': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v20': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v21': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v22': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v23': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v24': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
  'consup-292-2027-v25': 'd87ba71081c910887995df3fb28fc342e22cb9846d881e597754de209f24e6f7',
};
test('school-day classification is bound to the current ruleset history', () => {
  for (const policy of boundPolicies) {
    const version = versionOf(policy, policy.year);
    expect(bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(policy.schoolDay))))).toBe(
      schoolDayFingerprints[version],
    );
  }
  expect(reviewBoundary('consup-292-2027-v5')).toBe('consup-292-2027-v5');
  expect(equivalentRulesets('consup-292-2027-v4', 'consup-292-2027-v5')).toBe(false);
  // Default categories only colour new dates: v6 keeps the v5 reviews and bases.
  expect(equivalentRulesets('consup-292-2027-v5', 'consup-292-2027-v6')).toBe(true);
  // Splitting the art. 11, VII, deadline adds a required activity: v7 binds reviews again.
  expect(reviewBoundary('consup-292-2027-v7')).toBe('consup-292-2027-v7');
  expect(equivalentRulesets('consup-292-2027-v6', 'consup-292-2027-v7')).toBe(false);
  // An optional notice only relaxes: v8 keeps the v7 reviews and bases.
  expect(equivalentRulesets('consup-292-2027-v7', 'consup-292-2027-v8')).toBe(true);
  // Vacations become required activities: v10 binds reviews again.
  expect(reviewBoundary('consup-292-2027-v10')).toBe('consup-292-2027-v10');
  expect(equivalentRulesets('consup-292-2027-v9', 'consup-292-2027-v10')).toBe(false);
  // Art. 11, VIII, requires the transfer notice in every offer: v17 binds reviews again.
  expect(reviewBoundary('consup-292-2027-v17')).toBe('consup-292-2027-v17');
  expect(equivalentRulesets('consup-292-2027-v16', 'consup-292-2027-v17')).toBe(false);
  // Names without the rule only reword: v18 keeps the v17 reviews and bases.
  expect(equivalentRulesets('consup-292-2027-v17', 'consup-292-2027-v18')).toBe(true);
  // Art. 11, VII, stops reaching integrated offers: v19 reopens the reviews of that criterion.
  expect(reviewBoundary('consup-292-2027-v19')).toBe('consup-292-2027-v19');
  expect(equivalentRulesets('consup-292-2027-v18', 'consup-292-2027-v19')).toBe(false);
  // Saturdays become a criterion of their own: v20 reopens only that criterion.
  expect(reviewBoundary('consup-292-2027-v20')).toBe('consup-292-2027-v20');
  expect(equivalentRulesets('consup-292-2027-v19', 'consup-292-2027-v20')).toBe(false);
  // Art. 11, XI, diary cannot end before final results: v21 reopens criterion XI.
  expect(reviewBoundary('consup-292-2027-v21')).toBe('consup-292-2027-v21');
  expect(equivalentRulesets('consup-292-2027-v20', 'consup-292-2027-v21')).toBe(false);
  // Semantic grouping in the checklist is editorial: v22 keeps v21 reviews and bases.
  expect(equivalentRulesets('consup-292-2027-v21', 'consup-292-2027-v22')).toBe(true);
  // Allowing the 2nd-semester RIT in the following year relaxes XII: v23 keeps v22 reviews.
  expect(equivalentRulesets('consup-292-2027-v22', 'consup-292-2027-v23')).toBe(true);
  // The teaching plan once a year in annual offers relaxes XII: v24 keeps v23 reviews.
  expect(equivalentRulesets('consup-292-2027-v23', 'consup-292-2027-v24')).toBe(true);
  // Citing only the resolution is editorial: v25 keeps v24 reviews.
  expect(equivalentRulesets('consup-292-2027-v24', 'consup-292-2027-v25')).toBe(true);
});

/**
 * Fingerprint of each review criterion of the current version: its `requirement` and the expanded
 * rows it reviews (`reviewCriterionId`) in every reference configuration. `*` holds what no
 * criterion owns: the excluded offers, the windows, the rows without a criterion of the policy, the
 * art. 5º classification and the observances. A criterion's title, item, source and search pattern
 * name or cite the requirement without changing it, so they stay out.
 */
function criterionFingerprints(policy: CalendarPolicy, year: number): Record<string, string> {
  const { criteria, excludedModalities, states } = catalogue(policy, year);
  const ids: unknown[] = criteria.map((criterion) => criterion.id);
  const rowsOf = (owns: (id: unknown) => boolean) =>
    states.map((state) =>
      state.requirements.filter((row) =>
        owns((row as { reviewCriterionId?: string }).reviewCriterionId),
      ),
    );
  const short = (value: unknown) => fingerprint(value).slice(0, 16);
  return {
    ...Object.fromEntries(
      criteria.map((criterion) => [
        criterion.id,
        short({ requirement: criterion.requirement, rows: rowsOf((id) => id === criterion.id) }),
      ]),
    ),
    '*': short({
      excludedModalities,
      windows: states.map((state) => state.window),
      rows: rowsOf((id) => !ids.includes(id)),
      schoolDay: policy.schoolDay,
      observances: policy.observances,
    }),
  };
}

/**
 * Recorded for every version since v16; v16 and v17 were computed from their own commits. Register
 * the fingerprints of each new version. A `tightens` version must name in `criteria` every
 * criterion whose fingerprint it changed, and a change to `*` makes it `'all'`: a reopened
 * parecer keeps the other criteria, so an undeclared one would keep an assessment the new rules
 * no longer support.
 */
const criterionFingerprintsByVersion: Record<string, Record<string, string>> = {
  'consup-292-2027-v16': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    minutes: 'fccede90a82284c4',
    I: '7580ce1264ad4a08',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: 'a536907673b988a9',
    VIII: 'ffde03271a9b599c',
    IX: '3c50590fee9116c3',
    X: '3af0ad6adc287ba0',
    XI: '59638db441abbe3c',
    XII: '9e9265656d465cb1',
    XIII: 'a2ae55f83d75adda',
    XIV: 'f6e69f112c412780',
    XV: 'e175e67c0ce603e9',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '94c270bdede0fe26',
    XXI: 'cce47712da0f2b38',
    XXII: 'de3670f2e513f8cc',
    XXIII: '694854e481b925cd',
    XXIV: 'b56717ac2845c35d',
    XXV: '283bf63045921423',
    XXVI: '152a609a77c0c06f',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v17': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    minutes: 'fccede90a82284c4',
    I: '7580ce1264ad4a08',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: 'a536907673b988a9',
    VIII: '2131f34ba8128b65',
    IX: '3c50590fee9116c3',
    X: '3af0ad6adc287ba0',
    XI: '59638db441abbe3c',
    XII: '9e9265656d465cb1',
    XIII: 'a2ae55f83d75adda',
    XIV: 'f6e69f112c412780',
    XV: 'e175e67c0ce603e9',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '94c270bdede0fe26',
    XXI: 'cce47712da0f2b38',
    XXII: 'de3670f2e513f8cc',
    XXIII: '694854e481b925cd',
    XXIV: 'b56717ac2845c35d',
    XXV: '283bf63045921423',
    XXVI: '152a609a77c0c06f',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v18': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    minutes: 'fccede90a82284c4',
    I: '7580ce1264ad4a08',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: 'a536907673b988a9',
    VIII: '2131f34ba8128b65',
    IX: '3c50590fee9116c3',
    X: '3af0ad6adc287ba0',
    XI: '59638db441abbe3c',
    XII: '9e9265656d465cb1',
    XIII: 'a2ae55f83d75adda',
    XIV: 'f6e69f112c412780',
    XV: 'e175e67c0ce603e9',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: 'bc354deac43489d1',
    XXIII: '3ecaabb4edd259e9',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v19': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    minutes: 'fccede90a82284c4',
    I: '7580ce1264ad4a08',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '2131f34ba8128b65',
    IX: '3c50590fee9116c3',
    X: '3af0ad6adc287ba0',
    XI: '59638db441abbe3c',
    XII: '9e9265656d465cb1',
    XIII: 'a2ae55f83d75adda',
    XIV: 'f6e69f112c412780',
    XV: 'e175e67c0ce603e9',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: 'bc354deac43489d1',
    XXIII: '3ecaabb4edd259e9',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v20': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    saturdays: 'b76521dbd7522e84',
    minutes: 'fccede90a82284c4',
    I: '7580ce1264ad4a08',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '2131f34ba8128b65',
    IX: '3c50590fee9116c3',
    X: '3af0ad6adc287ba0',
    XI: '59638db441abbe3c',
    XII: '9e9265656d465cb1',
    XIII: 'a2ae55f83d75adda',
    XIV: 'f6e69f112c412780',
    XV: 'e175e67c0ce603e9',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: 'bc354deac43489d1',
    XXIII: '3ecaabb4edd259e9',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v21': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    saturdays: 'b76521dbd7522e84',
    minutes: 'fccede90a82284c4',
    I: '7580ce1264ad4a08',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '2131f34ba8128b65',
    IX: '3c50590fee9116c3',
    X: '3af0ad6adc287ba0',
    XI: '2c2f45f2b756bdb3',
    XII: '9e9265656d465cb1',
    XIII: 'a2ae55f83d75adda',
    XIV: 'f6e69f112c412780',
    XV: 'e175e67c0ce603e9',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: 'bc354deac43489d1',
    XXIII: '3ecaabb4edd259e9',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v22': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    saturdays: 'b76521dbd7522e84',
    minutes: 'fccede90a82284c4',
    I: '9d2a5c64dfa20f73',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '2131f34ba8128b65',
    IX: '98c657159ea94c73',
    X: '7a6ff998cd6cb376',
    XI: '30244e7541bc3778',
    XII: '2f4381a79d86e4df',
    XIII: 'f5963bbb77fa53c0',
    XIV: 'fde8091b4fb5e942',
    XV: '61e6a03fb08d263c',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: '643f9a7043f2dbb6',
    XXIII: 'bfc31789457bfb99',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v23': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    saturdays: 'b76521dbd7522e84',
    minutes: 'fccede90a82284c4',
    I: '9d2a5c64dfa20f73',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '38a5ba2bc1603229',
    IX: '98c657159ea94c73',
    X: '7a6ff998cd6cb376',
    XI: '30244e7541bc3778',
    XII: '30a9f0b5dddeb566',
    XIII: 'f5963bbb77fa53c0',
    XIV: 'fde8091b4fb5e942',
    XV: '61e6a03fb08d263c',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: '643f9a7043f2dbb6',
    XXIII: 'bfc31789457bfb99',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v24': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    saturdays: 'b76521dbd7522e84',
    minutes: 'fccede90a82284c4',
    I: '9d2a5c64dfa20f73',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '38a5ba2bc1603229',
    IX: '98c657159ea94c73',
    X: '7a6ff998cd6cb376',
    XI: '30244e7541bc3778',
    XII: 'cc242beb745fc83a',
    XIII: 'f5963bbb77fa53c0',
    XIV: 'fde8091b4fb5e942',
    XV: '61e6a03fb08d263c',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: '643f9a7043f2dbb6',
    XXIII: 'bfc31789457bfb99',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': '21b1efc8f6fd5ba1',
  },
  'consup-292-2027-v25': {
    annual: 'f9d1e18949d40800',
    semester: 'dd1921025b8106f9',
    window: '84493e1cc402e204',
    saturdays: 'b76521dbd7522e84',
    minutes: 'fccede90a82284c4',
    I: '9d2a5c64dfa20f73',
    II: '9c179b2bc5fc6fb8',
    III: 'ada3e36840d28943',
    IV: '3e30dac234313537',
    V: 'e9a0548fe624c65e',
    VI: 'd673362e281f6340',
    VII: '985f296fe26ad052',
    VIII: '38a5ba2bc1603229',
    IX: '98c657159ea94c73',
    X: '7a6ff998cd6cb376',
    XI: '30244e7541bc3778',
    XII: 'cc242beb745fc83a',
    XIII: 'f5963bbb77fa53c0',
    XIV: 'fde8091b4fb5e942',
    XV: '61e6a03fb08d263c',
    XVI: '69ae8783e2c22115',
    XVII: '559d7f442b2d5f4b',
    XVIII: 'bdaf93c342b50d1d',
    XIX: '78799703c4608a31',
    XX: '9da75541af2714f0',
    XXI: '0d5d791bffb2acd3',
    XXII: '643f9a7043f2dbb6',
    XXIII: 'bfc31789457bfb99',
    XXIV: 'a2e730f79cba4117',
    XXV: '065709bcee50e59d',
    XXVI: '889d255627ab49e3',
    '*': 'c38edbbcdffec700',
  },
};

test('a tightening version names every criterion whose requirements it changed', () => {
  for (const policy of boundPolicies) {
    const versions = policy.rulesetChanges.map((change) => change.version);
    const recorded = versions.filter((version) => version in criterionFingerprintsByVersion);
    // Reopening trusts the `criteria` lists only from the first version with fingerprints.
    expect(recorded[0]).toBe(policy.criteriaFingerprintedSince);
    expect(recorded, 'Registre a impressão por critério de cada versão.').toEqual(
      versions.slice(versions.indexOf(recorded[0])),
    );
    const version = versionOf(policy, policy.year);
    expect(criterionFingerprints(policy, policy.year), version).toEqual(
      criterionFingerprintsByVersion[version],
    );
    for (const [index, after] of recorded.entries()) {
      const change = policy.rulesetChanges.find((item) => item.version === after)!;
      if (!index || change.effect !== 'tightens' || change.criteria === 'all') continue;
      const before = criterionFingerprintsByVersion[recorded[index - 1]];
      const current = criterionFingerprintsByVersion[after];
      const changed = [...new Set([...Object.keys(before), ...Object.keys(current)])].filter(
        (id) => before[id] !== current[id],
      );
      expect(
        changed.filter((id) => !change.criteria.includes(id)),
        `${after}: declare em criteria os critérios que a versão mudou ('all' se mudou '*').`,
      ).toEqual([]);
    }
  }
});

test('the queue reads the same ruleset version from the offer kinds alone', () => {
  for (const policy of boundPolicies)
    for (const settings of referenceSettings) {
      const state = { ...settings, year: policy.year };
      expect(rulesetVersionOfKinds(policy.year, kinds(state))).toBe(rulesetVersion(state));
    }
});

const v = (n: number) => `consup-292-2027-v${n}`;

test('a newer ruleset reopens only the criteria its tightening versions name', () => {
  expect(reopenedCriteria(v(16), v(17))).toEqual(['VIII']);
  expect(reopenedCriteria(v(19), v(20))).toEqual(['saturdays']);
  expect(reopenedCriteria(v(16), v(16))).toEqual([]);
  expect(reopenedCriteria(v(17), v(17))).toEqual([]);
});

test('work saved before the fingerprinted versions reopens every criterion', () => {
  // Before v16 the lists of criteria were not checked, so they cannot keep any assessment.
  expect(reopenedCriteria(v(15), v(17))).toBe('all');
  expect(reopenedCriteria(v(9), v(17))).toBe('all');
  expect(reopenedCriteria(v(4), v(17))).toBe('all');
});

test('reopening fails closed when the history cannot tell what changed', () => {
  expect(reopenedCriteria(undefined, v(17))).toBe('all');
  expect(reopenedCriteria(v(0), v(17))).toBe('all');
  expect(reopenedCriteria('unconfigured:2027', v(17))).toBe('all');
  expect(reopenedCriteria(v(16), v(99))).toBe('all');
  expect(reopenedCriteria(v(16), 'unconfigured:2027')).toBe('all');
  expect(reopenedCriteria(v(17), v(16))).toBe('all');
  expect(reopenedCriteria(v(16), undefined)).toBe('all');
});
