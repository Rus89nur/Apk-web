import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const scripts = ['akt-utils', 'violation-search', 'wizard-modals']
  .map((name) => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8'))
  .join('\n');

function openSearch(catalog, draft = { violations: [] }) {
  const results = { dataset: {}, addEventListener() {}, querySelectorAll: () => [] };
  let input;
  const fields = {
    wizardModalRoot: { classList: { add() {} }, querySelectorAll: () => [] },
    modalTitle: {}, modalBody: {}, modalFooter: {},
    mvMesto: { value: '' },
    mvRegistrySearch: { addEventListener(event, fn) { if (event === 'input') input = fn; } },
    mvRegistryResults: results,
  };
  const editor = vm.runInNewContext(scripts + '\nWizardModals', {
    document: {
      getElementById: (id) => fields[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    GazpromMobileOverlay: { lock() {} },
    window: {},
    requestAnimationFrame() {},
    setTimeout: (callback) => callback(),
    clearTimeout() {},
  });
  editor.init({ getCatalog: () => catalog, getDraft: () => draft });
  editor.openViolationEditor(null);
  return (query, place = '') => {
    fields.mvMesto.value = place;
    fields.mvRegistrySearch.value = query;
    input();
    return results.innerHTML;
  };
}

describe('Новое нарушение — выдача в форме', () => {
  const snow = { number: 1, title: 'Пожарный щит не очищен от снега' };
  const kit = { number: 2, title: 'Пожарный щит не укомплектован' };
  const violationRegistry = [snow, kit];

  it('показывает сообщение об отсутствии только при пустой выдаче', () => {
    const search = openSearch({ violationRegistry });
    const partial = search('пожарный щит занесло снегом');
    expect(partial).toContain('Частичные совпадения');
    expect(partial).toContain(snow.title);
    expect(partial).not.toContain('Ничего не подошло');
    expect(partial.match(/id="mvAddToRegistry"/g)).toHaveLength(1);
    expect(search('нет трамвая')).toContain('Ничего не подошло');
    expect(search('пожарный щит')).not.toContain('Частичные совпадения');
  });

  it('считает актуальный черновик один раз и исключает корзину и другие места', () => {
    const act = (id, item, count, mesto = 'Склад №03') => ({
      id, violations: Array.from({ length: count }, () => ({ title: item.title, mesto })),
    });
    const search = openSearch({
      violationRegistry,
      akts: [act('old', kit, 2), act('draft', snow, 2), act('other', snow, 6, 'Склад 4')],
      trash: [act('removed', snow, 10)],
    }, act('draft', kit, 1));
    const browse = search('', 'Склад 3');
    expect(browse).toContain('3 раза');
    expect(browse.match(/class="mv-suggest-count"/g)).toHaveLength(1);
    const ranked = search('пожарный щит', 'Склад 3');
    expect(ranked).toContain(kit.title);
    expect(ranked.indexOf(kit.title)).toBeLessThan(ranked.indexOf(snow.title));
  });
});
