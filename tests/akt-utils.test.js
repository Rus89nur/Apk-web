import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

function runScript(ctx, file, globalName) {
  const expose = `\nif (typeof ${globalName} !== "undefined") this.${globalName} = ${globalName};\n`;
  vm.runInContext(readFileSync(join(root, file), 'utf8') + expose, ctx);
}

function loadScripts() {
  const ctx = { console, Date, Math, JSON, parseInt, String, Number, isNaN: Number.isNaN };
  vm.createContext(ctx);
  runScript(ctx, 'js/akt-utils.js', 'AktUtils');
  return ctx;
}

function loadScriptsWithCatalog() {
  const ctx = { console, Date, Math, JSON, parseInt, String, Number, isNaN: Number.isNaN };
  vm.createContext(ctx);
  runScript(ctx, 'js/akt-utils.js', 'AktUtils');
  runScript(ctx, 'js/violation-templates.js', 'ViolationTemplates');
  runScript(ctx, 'js/violation-types.js', 'ViolationTypes');
  return ctx;
}

describe('AktUtils', () => {
  let AktUtils;
  beforeAll(() => {
    AktUtils = loadScripts().AktUtils;
  });

  it('isDraft returns true for empty url', () => {
    expect(AktUtils.isDraft({ urlToFllACT: null })).toBe(true);
    expect(AktUtils.isDraft({ urlToFllACT: '' })).toBe(true);
  });

  it('isDraft returns false for web completed', () => {
    expect(AktUtils.isDraft({ urlToFllACT: 'web:completed/abc' })).toBe(false);
  });

  it('nextAktNumber increments max', () => {
    expect(AktUtils.nextAktNumber([{ number: '5' }, { number: '12' }])).toBe('13');
  });

  it('occupiedNumbers excludes current id', () => {
    const set = AktUtils.occupiedNumbers(
      [{ id: 'a', number: '1' }, { id: 'b', number: '2' }],
      'a'
    );
    expect(set.has('1')).toBe(false);
    expect(set.has('2')).toBe(true);
  });

  it('occupiedNumbers filters by calendar year', () => {
    const akts = [
      { id: 'a', number: '5', date: '2025-06-01T00:00:00.000Z' },
      { id: 'b', number: '6', date: '2026-03-01T00:00:00.000Z' },
      { id: 'c', number: '7', date: '2026-08-01T00:00:00.000Z' },
    ];
    const set2026 = AktUtils.occupiedNumbers(akts, null, 2026);
    expect(set2026.has('5')).toBe(false);
    expect(set2026.has('6')).toBe(true);
    expect(set2026.has('7')).toBe(true);
    expect(set2026.size).toBe(2);
  });

  it('nextAktNumber is global max across years', () => {
    const akts = [
      { number: '3', date: '2024-01-01T00:00:00.000Z' },
      { number: '12', date: '2026-01-01T00:00:00.000Z' },
    ];
    expect(AktUtils.nextAktNumber(akts)).toBe('13');
  });

  it('availableAktNumbers skips numbers taken in that year', () => {
    const akts = [
      { id: 'a', number: '2', date: '2026-01-01T12:00:00.000Z' },
      { id: 'b', number: '5', date: '2026-06-01T12:00:00.000Z' },
      { id: 'c', number: '2', date: '2025-06-01T12:00:00.000Z' },
    ];
    const free2026 = AktUtils.availableAktNumbers(akts, 2026, null, 6);
    expect(free2026).toEqual(['1', '3', '4', '6']);
    const free2025 = AktUtils.availableAktNumbers(akts, 2025, null, 4);
    expect(free2025).toEqual(['1', '3', '4']);
  });

  it('availableAktNumbers keeps the number of the akt being edited', () => {
    const akts = [
      { id: 'a', number: '2', date: '2026-01-01T12:00:00.000Z' },
      { id: 'b', number: '3', date: '2026-06-01T12:00:00.000Z' },
    ];
    const free = AktUtils.availableAktNumbers(akts, 2026, 'a', 4);
    expect(free).toEqual(['1', '2', '4']);
  });

  it('nextAktNumberForYear uses max in same calendar year only', () => {
    const akts = [
      { id: 'a', number: '28', date: '2026-05-01T00:00:00.000Z' },
      { id: 'b', number: '5', date: '2025-06-01T00:00:00.000Z' },
      { id: 'c', number: '40', date: '2024-01-01T00:00:00.000Z' },
    ];
    expect(AktUtils.nextAktNumberForYear(akts, 2026)).toBe('29');
    expect(AktUtils.nextAktNumberForYear(akts, 2025)).toBe('6');
    expect(AktUtils.nextAktNumberForYear(akts, 2023)).toBe('1');
  });

  it('applyCurrentEditable ignores short acts', () => {
    const catalog = { akts: [], editableAkt: null, editableAktReference: null };
    const short = {
      id: 's1',
      number: '9',
      violations: [{ title: 'Сокращенный: X', vid: 'X' }],
    };
    AktUtils.applyCurrentEditable(catalog, short);
    expect(catalog.editableAkt).toBe(null);
    const full = { id: 'f1', number: '10', violations: [{ title: 'Нарушение', vid: '' }] };
    AktUtils.applyCurrentEditable(catalog, full);
    expect(catalog.editableAkt?.akt?.id).toBe('f1');
  });

  it('getFullEditableAkt returns only full editable', () => {
    const short = {
      editableAkt: {
        akt: { id: 's', violations: [{ title: 'Сокращенный: X' }] },
      },
    };
    expect(AktUtils.getFullEditableAkt(short)).toBe(null);
    const full = {
      editableAkt: {
        akt: { id: 'f', violations: [{ title: 'Полное' }] },
      },
    };
    expect(AktUtils.getFullEditableAkt(full)?.id).toBe('f');
  });

  it('isShortFormat detects prefixed violations', () => {
    const short = {
      violations: [{ title: 'Сокращенный: Работы на высоте', vid: 'Работы на высоте' }],
    };
    const full = { violations: [{ title: 'Нет ограждения', vid: '' }] };
    expect(AktUtils.isShortFormat(short)).toBe(true);
    expect(AktUtils.isShortFormat(full)).toBe(false);
  });

  it('isFullFormat respects short exclusion and url', () => {
    expect(
      AktUtils.isFullFormat({
        number: '5',
        violations: [],
        urlToFllACT: 'web:completed/x',
      })
    ).toBe(true);
    expect(
      AktUtils.isFullFormat({
        number: '5',
        violations: [{ title: 'Сокращенный: X' }],
        urlToFllACT: 'web:completed/x',
      })
    ).toBe(false);
    expect(AktUtils.isFullFormat({ number: '19', violations: [] })).toBe(true);
  });

  it('getEliminationDeadline uses report date for short acts', () => {
    const akt = {
      violations: [{ title: 'Сокращенный: Прочие работы' }],
      actPredostavlenDate: '2026-07-01T00:00:00.000Z',
      actustranenDate: '2026-08-01T00:00:00.000Z',
      date: '2026-06-01T00:00:00.000Z',
    };
    expect(AktUtils.getEliminationDeadline(akt)).toBe('2026-07-01T00:00:00.000Z');
  });

  describe('Сроки устранения', () => {
    let AktUtils;
    beforeEach(() => {
      // VM получает Date при загрузке скрипта. Задаём местное время до её создания.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 15, 12) });
      AktUtils = loadScripts().AktUtils;
    });
    afterEach(() => vi.useRealTimers());

    it('getViolationEliminationDeadline prefers akt date over stale record', () => {
      const akt = {
        violations: [{ id: 'v1', title: 'Test' }],
        actustranenDate: '2026-12-31T00:00:00.000Z',
        date: '2026-06-01T00:00:00.000Z',
      };
      const el = {
        isEliminated: false,
        originalEliminationDate: '2026-06-01T00:00:00.000Z',
        deadlineHistory: [],
      };
      expect(AktUtils.getViolationEliminationDeadline(el, akt)).toBe('2026-12-31T00:00:00.000Z');
      expect(AktUtils.isViolationEliminationOverdue(el, akt)).toBe(false);
    });

    it('getViolationEliminationDeadline prefers later akt date over stale extension history', () => {
      const akt = {
        violations: [{ id: 'v1', title: 'Test' }],
        actustranenDate: '2026-12-31T00:00:00.000Z',
        date: '2026-06-01T00:00:00.000Z',
      };
      const el = {
        isEliminated: false,
        originalEliminationDate: '2026-06-01T00:00:00.000Z',
        deadlineHistory: [
          {
            deadlineDate: '2026-06-15T00:00:00.000Z',
            changeDate: '2026-06-16T00:00:00.000Z',
            isOriginal: false,
          },
        ],
      };
      expect(AktUtils.getViolationEliminationDeadline(el, akt)).toBe('2026-12-31T00:00:00.000Z');
      expect(AktUtils.isViolationEliminationOverdue(el, akt)).toBe(false);
    });

    it('isDeadlineExpired is false on deadline day and true after', () => {
      const deadline = '2026-07-15T00:00:00.000Z';
      vi.setSystemTime(new Date(2026, 6, 15, 23, 59, 59, 999));
      expect(AktUtils.isDeadlineExpired(deadline)).toBe(false);
      vi.setSystemTime(new Date(2026, 6, 16, 0, 0, 0));
      expect(AktUtils.isDeadlineExpired(deadline)).toBe(true);
    });

    it('syncViolationEliminationsForAkt updates stale record when akt deadline moved forward', () => {
      const akt = {
        id: 'akt-6',
        number: '6',
        violations: [{ id: 'v1', title: 'Test' }],
        actustranenDate: '2026-07-31T00:00:00.000Z',
        date: '2026-06-01T00:00:00.000Z',
      };
      const catalog = {
        violationEliminations: [
          {
            id: 'e1',
            aktId: 'akt-6',
            violationId: 'v1',
            isEliminated: false,
            originalEliminationDate: '2026-06-01T00:00:00.000Z',
            newEliminationDate: '2026-06-15T00:00:00.000Z',
            deadlineHistory: [],
          },
        ],
      };
      expect(AktUtils.isViolationEliminationOverdue(catalog.violationEliminations[0], akt)).toBe(false);
      const changed = AktUtils.syncViolationEliminationsForAkt(catalog, akt);
      expect(changed).toBe(true);
      expect(catalog.violationEliminations[0].originalEliminationDate).toBe('2026-07-31T00:00:00.000Z');
      expect(catalog.violationEliminations[0].newEliminationDate).toBeNull();
      expect(AktUtils.isViolationEliminationOverdue(catalog.violationEliminations[0], akt)).toBe(false);
      vi.setSystemTime(new Date(2026, 7, 1));
      expect(AktUtils.isViolationEliminationOverdue(catalog.violationEliminations[0], akt)).toBe(true);
    });
  });

  it('getViolationEliminationDeadline keeps later per-violation extension', () => {
    const akt = {
      violations: [{ id: 'v1', title: 'Test' }],
      actustranenDate: '2026-08-01T00:00:00.000Z',
      date: '2026-06-01T00:00:00.000Z',
    };
    const el = {
      isEliminated: false,
      deadlineHistory: [
        {
          deadlineDate: '2026-10-01T00:00:00.000Z',
          changeDate: '2026-06-20T00:00:00.000Z',
          isOriginal: false,
        },
      ],
    };
    expect(AktUtils.getViolationEliminationDeadline(el, akt)).toBe('2026-10-01T00:00:00.000Z');
  });

  it('findViolationElimination prefers eliminated duplicate', () => {
    const list = [
      { id: 'a', aktId: 'akt-1', violationId: 'v1', isEliminated: false },
      { id: 'b', aktId: 'akt-1', violationId: 'v1', isEliminated: true, eliminationDate: '2026-01-01T00:00:00.000Z' },
    ];
    const found = AktUtils.findViolationElimination(list, 'akt-1', 'v1');
    expect(found?.id).toBe('b');
  });

  it('buildShortViolations creates prefixed rows', () => {
    const list = AktUtils.buildShortViolations({ 'Работы на высоте': 2 });
    expect(list).toHaveLength(2);
    expect(list[0].title).toBe('Сокращенный: Работы на высоте');
    expect(list[0].vid).toBe('Работы на высоте');
  });

  it('getShortAktTypeTitles без ViolationTypes даёт SHORT_VIOLATION_TYPES', () => {
    const titles = AktUtils.getShortAktTypeTitles();
    expect(titles).toHaveLength(AktUtils.SHORT_VIOLATION_TYPES.length);
    AktUtils.SHORT_VIOLATION_TYPES.forEach((t) => expect(titles).toContain(t));
  });

  it('parseShortViolationCounts считает произвольный vid вне SHORT_VIOLATION_TYPES', () => {
    const counts = AktUtils.parseShortViolationCounts({
      violations: [
        { title: 'Сокращенный: Прочие несоответствия', vid: 'Прочие несоответствия' },
        { title: 'Сокращенный: Прочие несоответствия', vid: 'Прочие несоответствия' },
      ],
    });
    expect(counts['Прочие несоответствия']).toBe(2);
  });

  it('buildShortViolations пишет переданный новый вид', () => {
    const list = AktUtils.buildShortViolations(
      { 'Прочие несоответствия': 1 },
      ['Прочие несоответствия']
    );
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('Сокращенный: Прочие несоответствия');
    expect(list[0].vid).toBe('Прочие несоответствия');
  });

  it('capitalizeFirstLetter uppercases first letter in Russian text', () => {
    expect(AktUtils.capitalizeFirstLetter('не проведён инструктаж')).toBe('Не проведён инструктаж');
    expect(AktUtils.capitalizeFirstLetter('  иванов')).toBe('  Иванов');
    expect(AktUtils.capitalizeFirstLetter('Уже с заглавной')).toBe('Уже с заглавной');
    expect(AktUtils.capitalizeFirstLetter('123abc')).toBe('123abc');
    expect(AktUtils.capitalizeFirstLetter('')).toBe('');
  });

  it('lowercaseFirstLetter lowercases first letter in Russian text', () => {
    expect(AktUtils.lowercaseFirstLetter('Начальник участка')).toBe('начальник участка');
    expect(AktUtils.lowercaseFirstLetter('  Главный инженер')).toBe('  главный инженер');
    expect(AktUtils.lowercaseFirstLetter('уже с маленькой')).toBe('уже с маленькой');
    expect(AktUtils.lowercaseFirstLetter('123abc')).toBe('123abc');
    expect(AktUtils.lowercaseFirstLetter('')).toBe('');
  });

  it('computeConclusionDatesFromInspection matches iOS (+1 month, +7 days)', () => {
    const inspection = '2026-03-09T12:00:00.000Z';
    const dates = AktUtils.computeConclusionDatesFromInspection(inspection);
    expect(AktUtils.toDateInputValue(dates.actustranenDate)).toBe('2026-04-09');
    expect(AktUtils.toDateInputValue(dates.actPredostavlenDate)).toBe('2026-04-09');
    expect(AktUtils.toDateInputValue(dates.actUtverzdenDate)).toBe('2026-03-16');
  });

  it('computeConclusionDatesFromInspection shifts weekend dates to previous workday', () => {
    const inspection = '2026-02-07T12:00:00.000Z';
    const dates = AktUtils.computeConclusionDatesFromInspection(inspection);
    expect(AktUtils.toDateInputValue(dates.actustranenDate)).toBe('2026-03-06');
    expect(AktUtils.toDateInputValue(dates.actPredostavlenDate)).toBe('2026-03-06');
    expect(AktUtils.toDateInputValue(dates.actUtverzdenDate)).toBe('2026-02-13');
  });

  it('applyInspectionDateChange recalculates all dates when inspection day changes', () => {
    const akt = {
      date: '2026-01-10T12:00:00.000Z',
      actustranenDate: '2026-05-01T12:00:00.000Z',
      actPredostavlenDate: '2026-05-01T12:00:00.000Z',
      actUtverzdenDate: '2026-01-20T12:00:00.000Z',
      conclusionDatesManual: { elim: true, pred: true, utver: true },
      conclusionDatesInspectionBasis: '2026-01-10T12:00:00.000Z',
    };
    AktUtils.applyInspectionDateChange(akt, '2026-02-01T12:00:00.000Z');
    expect(AktUtils.toDateInputValue(akt.actustranenDate)).toBe('2026-02-27');
    expect(AktUtils.toDateInputValue(akt.actPredostavlenDate)).toBe('2026-02-27');
    expect(AktUtils.toDateInputValue(akt.actUtverzdenDate)).toBe('2026-02-06');
    expect(akt.conclusionDatesManual).toEqual({ elim: false, pred: false, utver: false });
  });

  it('applyInspectionDateChange preserves manual dates when inspection day unchanged', () => {
    const akt = {
      date: '2026-01-10T12:00:00.000Z',
      actustranenDate: '2026-05-01T12:00:00.000Z',
      actPredostavlenDate: '2026-05-01T12:00:00.000Z',
      actUtverzdenDate: '2026-01-20T12:00:00.000Z',
      conclusionDatesManual: { elim: true, pred: true, utver: true },
      conclusionDatesInspectionBasis: '2026-01-10T12:00:00.000Z',
    };
    AktUtils.applyInspectionDateChange(akt, '2026-01-10T15:00:00.000Z');
    expect(AktUtils.toDateInputValue(akt.actustranenDate)).toBe('2026-05-01');
    expect(AktUtils.toDateInputValue(akt.actPredostavlenDate)).toBe('2026-05-01');
    expect(AktUtils.toDateInputValue(akt.actUtverzdenDate)).toBe('2026-01-20');
    expect(akt.conclusionDatesManual).toEqual({ elim: true, pred: true, utver: true });
  });

  it('ensureConclusionDateTracking preserves legacy acts without manual flags', () => {
    const akt = {
      date: '2026-06-01T12:00:00.000Z',
      actustranenDate: '2026-08-01T12:00:00.000Z',
      actPredostavlenDate: '2026-08-01T12:00:00.000Z',
      actUtverzdenDate: '2026-06-10T12:00:00.000Z',
    };
    AktUtils.ensureConclusionDateTracking(akt);
    expect(akt.conclusionDatesInspectionBasis).toBe('2026-06-01T12:00:00.000Z');
    expect(akt.conclusionDatesManual).toEqual({ elim: true, pred: true, utver: true });
    AktUtils.applyInspectionDateChange(akt, '2026-06-01T12:00:00.000Z');
    expect(AktUtils.toDateInputValue(akt.actustranenDate)).toBe('2026-08-01');
  });

  it('stripSurroundingQuotes removes paired and lone edge quotes', () => {
    expect(AktUtils.stripSurroundingQuotes('«Котельная №2»')).toBe('Котельная №2');
    expect(AktUtils.stripSurroundingQuotes('"Котельная №2"')).toBe('Котельная №2');
    expect(AktUtils.stripSurroundingQuotes('«Котельная №2')).toBe('Котельная №2');
    expect(AktUtils.stripSurroundingQuotes('Котельная №2»')).toBe('Котельная №2');
  });

  it('createEmptyDraft sets iOS-style conclusion dates', () => {
    const draft = AktUtils.createEmptyDraft({ akts: [], organizations: [] });
    expect(draft.conclusionDatesManual).toEqual({ elim: false, pred: false, utver: false });
    expect(draft.conclusionDatesInspectionBasis).toBe(draft.date);
    const expected = AktUtils.computeConclusionDatesFromInspection(draft.date);
    expect(AktUtils.toDateInputValue(draft.actustranenDate)).toBe(
      AktUtils.toDateInputValue(expected.actustranenDate)
    );
    expect(AktUtils.toDateInputValue(draft.actPredostavlenDate)).toBe(
      AktUtils.toDateInputValue(expected.actPredostavlenDate)
    );
    expect(AktUtils.toDateInputValue(draft.actUtverzdenDate)).toBe(
      AktUtils.toDateInputValue(expected.actUtverzdenDate)
    );
  });
});

describe('AktUtils short types from catalog', () => {
  let AktUtils;
  let ViolationTemplates;

  beforeAll(() => {
    const ctx = loadScriptsWithCatalog();
    AktUtils = ctx.AktUtils;
    ViolationTemplates = ctx.ViolationTemplates;
  });

  function emptyClassifier() {
    return {
      akts: [],
      violationTypes: [],
      typeMappings: {},
      violationTypesDualRegistriesV4: true,
      violationTypeRegistries: [],
    };
  }

  it('getShortAktTypeTitles берёт активные виды из каталога, не legacy', () => {
    const catalog = {
      akts: [],
      violationTypes: [
        { id: 'a', title: 'Прочие несоответствия', status: 'active', registryId: 'smart-forms' },
        { id: 'b', title: 'Нарушение требований пожарной безопасности', status: 'active', registryId: 'smart-forms' },
      ],
      typeMappings: {},
      violationTypesDualRegistriesV4: true,
    };
    const titles = AktUtils.getShortAktTypeTitles(catalog);
    expect(titles).toContain('Прочие несоответствия');
    expect(titles).toContain('Нарушение требований пожарной безопасности');
    expect(titles).not.toContain('Работы на высоте');
    expect(titles).not.toContain('Пожарная безопасность');
  });

  it('getShortAktTypeTitles включает активные виды Smart Forms после ensureCatalog', () => {
    const catalog = { akts: [] };
    const titles = AktUtils.getShortAktTypeTitles(catalog);
    expect(titles).toContain(
      'Нарушение требований по безопасному производству работ на высоте'
    );
    expect(titles).not.toContain('Работы на высоте');
  });

  it('getShortAktTypeTitles объединяет legacy-vid из акта с каталогом', () => {
    const catalog = emptyClassifier();
    const akt = {
      violations: [{ title: 'Сокращенный: Работы на высоте', vid: 'Работы на высоте' }],
    };
    const titles = AktUtils.getShortAktTypeTitles(catalog, akt);
    expect(titles).toContain('Работы на высоте');
  });

  it('getShortAktTypeTitles не откатывается на legacy при пустом классификаторе', () => {
    const titles = AktUtils.getShortAktTypeTitles(emptyClassifier());
    expect(titles).toHaveLength(0);
    expect(titles).not.toContain('Работы на высоте');
  });

  describe('capitalizeFioWords', () => {
    it('каждое слово с заглавной', () => {
      expect(AktUtils.capitalizeFioWords('иванов иван')).toBe('Иванов Иван');
      expect(AktUtils.capitalizeFioWords('и.и. иванов')).toBe('И.И. Иванов');
    });
  });

  describe('normalizeRepresentativeFio', () => {
    it('полное ФИО → «И. И. Иванов»', () => {
      expect(AktUtils.normalizeRepresentativeFio('Иванов Иван Иванович')).toBe('И. И. Иванов');
    });

    it('варианты с точками / без пробелов / нижний регистр → «И. И. Иванов»', () => {
      expect(AktUtils.normalizeRepresentativeFio('И. И. Иванов')).toBe('И. И. Иванов');
      expect(AktUtils.normalizeRepresentativeFio('И.И.Иванов')).toBe('И. И. Иванов');
      expect(AktUtils.normalizeRepresentativeFio('И.И. Иванов')).toBe('И. И. Иванов');
      expect(AktUtils.normalizeRepresentativeFio('и.и. иванов')).toBe('И. И. Иванов');
      expect(AktUtils.normalizeRepresentativeFio('и и иванов')).toBe('И. И. Иванов');
    });

    it('два слова → «И. Иванов»', () => {
      expect(AktUtils.normalizeRepresentativeFio('Иванов Иван')).toBe('И. Иванов');
      expect(AktUtils.normalizeRepresentativeFio('И. Иванов')).toBe('И. Иванов');
      expect(AktUtils.normalizeRepresentativeFio('И.Иванов')).toBe('И. Иванов');
    });

    it('одно слово → «Иванов»', () => {
      expect(AktUtils.normalizeRepresentativeFio('Иванов')).toBe('Иванов');
      expect(AktUtils.normalizeRepresentativeFio('иванов')).toBe('Иванов');
    });

    it('пустая / пробелы → пустая строка', () => {
      expect(AktUtils.normalizeRepresentativeFio('')).toBe('');
      expect(AktUtils.normalizeRepresentativeFio('   ')).toBe('');
      expect(AktUtils.normalizeRepresentativeFio(null)).toBe('');
    });

    it('дефис в фамилии сохраняется', () => {
      expect(AktUtils.normalizeRepresentativeFio('Иванов-Петров Иван Иванович')).toBe('И. И. Иванов-Петров');
    });
  });

  describe('field suggestions helpers', () => {
    it('collectJobTitleSuggestions берёт уникальные должности', () => {
      const catalog = {
        predstavitely: [
          { jobTitle: 'Директор' },
          { jobTitle: 'директор' },
          { jobTitle: 'Инженер' },
          { jobTitle: '' },
        ],
        comissionPeople: [{ jobTitle: 'Начальник' }],
      };
      expect(AktUtils.collectJobTitleSuggestions(catalog)).toEqual(['Директор', 'Инженер', 'Начальник']);
    });

    it('collectOrganizationSuggestions из представителей и organizations', () => {
      const catalog = {
        predstavitely: [{ organization: 'ООО А' }, { organization: 'ооо а' }],
        organizations: [{ title: 'ООО Б' }, { title: 'ООО А' }],
      };
      expect(AktUtils.collectOrganizationSuggestions(catalog)).toEqual(['ООО А', 'ООО Б']);
    });

    it('filterFieldSuggestions как mesto: includes, без exact, лимит', () => {
      const items = ['Главный инженер', 'Инженер ОТ', 'Директор'];
      expect(AktUtils.filterFieldSuggestions(items, '', '')).toEqual([]);
      expect(AktUtils.filterFieldSuggestions(items, 'инж', '')).toEqual(['Главный инженер', 'Инженер ОТ']);
      expect(AktUtils.filterFieldSuggestions(items, 'Директор', '')).toEqual([]);
    });
  });
});
