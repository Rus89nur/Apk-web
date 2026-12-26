import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import PizZip from 'pizzip';
import { describe, it, expect, beforeAll } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

function loadDocGenerator(onDownload) {
  const ctx = vm.createContext({
    console, Blob, Uint8Array, ArrayBuffer, PizZip, atob,
    window: { DOMParser, XMLSerializer, docxtemplater: {} },
    GazpromToast: { success() {} },
    GazpromFileUtils: { downloadBlob: onDownload },
  });
  for (const file of ['akt-utils', 'spravka-utils', 'doc-generator']) {
    vm.runInContext(readFileSync(join(root, 'js', file + '.js'), 'utf8'), ctx);
  }
  return ctx.window.DocGenerator;
}

describe('TemplateBuilder / DocGenerator builder model', () => {
  let DocGenerator;

  beforeAll(() => {
    DocGenerator = loadDocGenerator();
  });

  it('exposes structure presets for akt and spravka', () => {
    const akt = DocGenerator.getBuilderStructurePresets('akt');
    const spravka = DocGenerator.getBuilderStructurePresets('spravka');
    expect(akt.length).toBe(4);
    expect(spravka.length).toBe(5);
    expect(akt[0].previewHtml).toContain('tb-preview-page');
    expect(spravka[4].id).toBe('spravka-full');
  });

  it('buildInitialBuilderModel includes expected markers for akt-violations', () => {
    const model = DocGenerator.buildInitialBuilderModel('akt', 'akt-violations');
    expect(model.templateType).toBe('akt');
    const xml = DocGenerator.buildDocumentXmlFromBuilderModel(model);
    expect(xml).toContain('PoradNum');
    expect(xml).toContain('DateReview');
    expect(xml).toContain('ddescrVi');
    expect(xml).not.toContain('&lt;w:document');
  });

  it('buildInitialBuilderModel spravka-full has all table markers', () => {
    const model = DocGenerator.buildInitialBuilderModel('spravka', 'spravka-full');
    const xml = DocGenerator.buildDocumentXmlFromBuilderModel(model);
    expect(xml).toContain('ObjTitle');
    expect(xml).toContain('OrgName');
    expect(xml).toContain('PoradNum');
    expect(DocGenerator.countMarkersInBuilderModel(model)).toBeGreaterThan(5);
  });

  it('markers are in single w:t runs without splitting', () => {
    const model = DocGenerator.buildInitialBuilderModel('akt', 'akt-text');
    const xml = DocGenerator.buildDocumentXmlFromBuilderModel(model);
    expect(xml).toMatch(/<w:t[^>]*>DateReview<\/w:t>/);
    expect(xml).toMatch(/<w:t[^>]*>Number<\/w:t>/);
  });

  it('applies paragraph alignment in XML', () => {
    const model = {
      templateType: 'akt',
      blocks: [
        DocGenerator.builderParagraph([DocGenerator.builderTextRun('Центр')], 'center'),
      ],
    };
    const xml = DocGenerator.buildDocumentXmlFromBuilderModel(model);
    expect(xml).toContain('<w:jc w:val="center"/>');
  });
});

describe('Экспорт Word из конструктора', () => {
  const sample = {
    number: '15',
    date: '2026-07-15T12:00:00Z',
    objectsCheck: [
      { title: 'Цех А', objectCode: '101', gpLine: 'Подрядчик А' },
      { title: 'Цех Б', objectCode: '202', gpLine: 'Подрядчик Б' },
    ],
    workerRows: [
      { orgName: 'ООО А', pbCount: 1, workersCount: 10 },
      { orgName: 'ООО Б', pbCount: 2, workersCount: 20 },
    ],
    violations: [
      { mesto: 'Склад', title: 'Замечание 1', urlToPravilo: 'п. 5', formulaFromRules: 'Строка 1\nСтрока 2' },
      { mesto: 'Котельная', title: 'Замечание 2' },
    ],
  };

  async function exportXml(type, preset, data = sample) {
    let output;
    const gen = loadDocGenerator((blob) => { output = blob; });
    const builtin = preset === 'builtin';
    let base64;
    if (builtin) {
      base64 = readFileSync(join(root, 'assets/defaults/Шаблон_справки_ПБ.docx'), 'base64');
    } else {
      const model = gen.buildInitialBuilderModel(type, preset);
      const template = await gen.buildDocxBlobFromBuilderModel(model);
      base64 = Buffer.from(await template.arrayBuffer()).toString('base64');
    }
    if (type === 'spravka') {
      await gen.generateFromSpravka(data, {
        [gen.SPRAVKA_TEMPLATE_KEY]: base64,
        spravkaTemplateSource: builtin ? 'builtin' : 'custom',
      });
    } else {
      await gen.generateFromAkt(data, { [gen.TEMPLATE_KEY]: base64 });
    }
    const xml = new PizZip(await output.arrayBuffer()).file('word/document.xml').asText();
    expect(xml).not.toMatch(/\[object Object\]|ObjNum|ObjTitle|ObjSubtitle|OrgNum|OrgName|PoradNum|ddescrVi|tempOne|tempTwo|tempThree/);
    return xml;
  }

  function tableRows(xml) {
    return [...xml.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)]
      .map((row) => row[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  }

  it('сохраняет заголовки, переносы, порядок и значения нарушений без фотографий', async () => {
    const xml = await exportXml('akt', 'akt-violations-photo');
    expect(tableRows(xml)).toEqual([
      '№ Место Формулировка Документ Из правил',
      '1 Склад Замечание 1 п. 5 Строка 1 Строка 2',
      '2 Котельная Замечание 2',
      '№ фото № пункта Фото',
    ]);
    expect(xml).toContain('Строка 1</w:t><w:br/><w:t>Строка 2');
  });

  it.each(['spravka-full', 'builtin'])('выводит объекты и работников по одному разу в таблицах %s', async (preset) => {
    const xml = await exportXml('spravka', preset);
    const rows = tableRows(xml);
    expect(rows.filter((row) => row.includes('(код '))).toEqual([
      expect.stringMatching(/^1\.? «?Цех А»? \(код 101\) Подрядчик А$/),
      expect.stringMatching(/^2\.? «?Цех Б»? \(код 202\) Подрядчик Б$/),
    ]);
    expect(rows.filter((row) => row.includes('ООО'))).toEqual([
      expect.stringMatching(/^1\.? ООО А 1 10$/),
      expect.stringMatching(/^2\.? ООО Б 2 20$/),
    ]);
    expect(rows.filter((row) => row.includes('Замечание'))).toHaveLength(2);
    expect(xml).not.toContain('ПАМЯТКА ПО МАРКЕРАМ');
    if (preset === 'builtin') expect(rows.slice(0, 2)).toEqual(['«Цех А»', '«Цех Б»']);
  });

  it('не оставляет служебных маркеров в справке без записей', async () => {
    const xml = await exportXml('spravka', 'spravka-full', { date: sample.date });
    expect(tableRows(xml)).toHaveLength(3);
  });
});
