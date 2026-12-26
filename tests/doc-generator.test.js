import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { describe, it, expect, beforeAll } from 'vitest';
import PizZip from 'pizzip';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

function loadDocGenerator() {
  const ctx = { console, Date, Math, JSON, parseInt, String, Number, isNaN: Number.isNaN };
  vm.createContext(ctx);
  const expose = '\nif (typeof AktUtils !== "undefined") this.AktUtils = AktUtils;\n';
  vm.runInContext(readFileSync(join(root, 'js/akt-utils.js'), 'utf8') + expose, ctx);
  vm.runInContext(
    readFileSync(join(root, 'js/doc-generator.js'), 'utf8') +
      '\nif (typeof DocGenerator !== "undefined") this.DocGenerator = DocGenerator;\n',
    ctx
  );
  return ctx.DocGenerator;
}

function loadDocGeneratorWithDom({ shareFiles = false, shareAbort = false } = {}) {
  const downloads = [];
  const openCalls = [];
  const shareCalls = [];

  const fakeAnchor = () => ({
    href: '',
    download: '',
    type: '',
    rel: '',
    click() {},
  });

  const ctx = {
    console,
    Date,
    Math,
    JSON,
    parseInt,
    String,
    Number,
    isNaN: Number.isNaN,
    Blob,
    File,
    Uint8Array,
    ArrayBuffer,
    URL: {
      createObjectURL: () => 'blob:mock',
      revokeObjectURL() {},
    },
    PizZip,
    document: {
      createElement(tag) {
        if (tag === 'a') return fakeAnchor();
        if (tag === 'script') return { src: '', onload: null, onerror: null };
        return {};
      },
      body: { appendChild() {}, removeChild() {} },
      head: { appendChild() {} },
    },
    navigator: {},
    window: {
      open(...args) {
        openCalls.push(args);
        return null;
      },
    },
    GazpromFileUtils: {
      downloadBlob(blob, fileName) {
        downloads.push({ blob, fileName });
      },
    },
    RegistryAnalytics: {
      analyticsFileName(model) {
        const iso = String(model?.meta?.generatedAt || '').slice(0, 10) || '1970-01-01';
        return `Analiticheskaya_spravka_reestr_${iso}.docx`;
      },
    },
  };

  if (shareFiles) {
    ctx.navigator.canShare = () => true;
    ctx.navigator.share = async (payload) => {
      if (shareAbort) {
        const err = new Error('Abort');
        err.name = 'AbortError';
        throw err;
      }
      shareCalls.push(payload);
    };
  }

  vm.createContext(ctx);
  vm.runInContext(
    readFileSync(join(root, 'js/doc-generator.js'), 'utf8') +
      '\nif (typeof DocGenerator !== "undefined") this.DocGenerator = DocGenerator;\n',
    ctx
  );
  return { ctx, DocGenerator: ctx.DocGenerator, downloads, openCalls, shareCalls };
}

describe('DocGenerator.buildTemplateData', () => {
  let DocGenerator;

  beforeAll(() => {
    DocGenerator = loadDocGenerator();
  });

  it('strips quotes from object name and formats signatures and attendees', () => {
    const data = DocGenerator.buildTemplateData({
      number: '1',
      date: '2026-06-01T12:00:00.000Z',
      objectsCheck: [{ title: '«Котельная №2»' }],
      organization: { title: 'ООО Тест' },
      comission: [{ fio: 'Иванов Иван Иванович', jobTitle: 'Председатель' }],
      predstavitelyComission: [
        { fio: 'Петров Пётр Петрович', jobTitle: 'Директор' },
        { fio: 'Сидоров Сидор Сидорович', jobTitle: 'Инженер' },
      ],
      violations: [],
    });

    expect(data.NameObject).toBe('Котельная №2');
    expect(data.Pedstav).toBe('директор - Петров Пётр Петрович, инженер - Сидоров Сидор Сидорович');
    expect(data.predVoiceLines).toEqual(['Председатель И.И. Иванов']);
    expect(data.pedstavVoiceLines).toEqual(['Директор П.П. Петров', 'Инженер С.С. Сидоров']);
  });

  it('preserves violation text with line breaks and spaces in template data', () => {
    const data = DocGenerator.buildTemplateData({
      number: '2',
      date: '2026-06-01T12:00:00.000Z',
      violations: [
        {
          title: '  Первая строка\nВторая строка  ',
          mesto: 'Лестница\n2 этаж',
          urlToPravilo: 'п. 1\nп. 2',
          formulaFromRules: 'Формула\nс переносом',
        },
      ],
    });

    expect(data.violations[0].ddescrVi).toBe('  Первая строка\nВторая строка  ');
    expect(data.violations[0].TitleViolatation).toBe('Лестница\n2 этаж');
    expect(data.violations[0].urlDoc).toBe('п. 1\nп. 2');
    expect(data.violations[0].formula).toBe('Формула\nс переносом');
  });

  it('converts line breaks to Word XML breaks for table cells', () => {
    expect(DocGenerator.toWordMultilineTextXml('строка 1\nстрока 2')).toBe(
      'строка 1</w:t><w:br/><w:t>строка 2'
    );
    expect(DocGenerator.toWordMultilineTextXml('одна строка')).toBe('одна строка');
    expect(DocGenerator.toWordMultilineTextXml('a<b\n&c')).toBe(
      'a&lt;b</w:t><w:br/><w:t>&amp;c'
    );
  });

  it('blank template includes marker guide groups', () => {
    const guide = DocGenerator.getMarkerGuide();
    expect(guide.length).toBeGreaterThan(3);
    expect(guide.some((g) => g.items.some((i) => i.key === 'Number'))).toBe(true);
    expect(guide.some((g) => g.items.some((i) => i.key === 'PoradNum'))).toBe(true);
    expect(guide[0].items[0]).toMatchObject({ key: expect.any(String), label: expect.any(String) });
  });

  it('blank template download filenames are ASCII .docx', () => {
    expect(DocGenerator.BLANK_TEMPLATE_FILENAME).toBe('Blank_akt_template.docx');
    expect(DocGenerator.BLANK_SPRAVKA_TEMPLATE_FILENAME).toBe('Blank_spravka_template.docx');
    expect(DocGenerator.BLANK_TEMPLATE_FILENAME).toMatch(/^[\x20-\x7E]+\.docx$/);
    expect(DocGenerator.BLANK_SPRAVKA_TEMPLATE_FILENAME).toMatch(/^[\x20-\x7E]+\.docx$/);
  });

  it('toAsciiDocxFileName strips non-ASCII and keeps .docx', () => {
    expect(DocGenerator.toAsciiDocxFileName('Шаблон_акта_пустой.docx')).toMatch(
      /^[\x20-\x7E]+\.docx$/
    );
    expect(DocGenerator.toAsciiDocxFileName('Analiticheskaya_spravka_reestr_2026-03-05.docx')).toBe(
      'Analiticheskaya_spravka_reestr_2026-03-05.docx'
    );
  });
});

describe('DocGenerator registry analytics docx', () => {
  it('downloadRegistryAnalyticsDocx yields valid zip with analytics title and Latin filename', async () => {
    const { DocGenerator, downloads, openCalls } = loadDocGeneratorWithDom();
    const model = {
      meta: {
        total: 1,
        generatedAt: '2026-03-05T10:00:00.000Z',
        period: '2025, март',
      },
      byVid: [{ vid: 'Альфа', count: 1, sharePct: 100, samples: ['Пример'] }],
      clusters: [],
      checklist: [{ direction: 'Направление', questions: ['Вопрос?'] }],
    };

    const result = await DocGenerator.downloadRegistryAnalyticsDocx(model);
    expect(result).toBe('download');
    expect(openCalls).toHaveLength(0);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].fileName).toBe('Analiticheskaya_spravka_reestr_2026-03-05.docx');
    expect(downloads[0].fileName).toMatch(/^[\x20-\x7E]+\.docx$/);

    const blob = downloads[0].blob;
    expect(blob.type).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');

    const zip = new PizZip(bytes);
    const xml = zip.files['word/document.xml']?.asText() || '';
    expect(xml).toContain('Аналитическая справка по выявленным нарушениям');
    expect(xml).toContain('Период: 2025, март');
    expect(xml).toContain('Число нарушений: 1');
    expect(xml).not.toContain('Число формулировок');
  });

  it('openDocxBlob download path never calls window.open', async () => {
    const { DocGenerator, downloads, openCalls } = loadDocGeneratorWithDom();
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const blob = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], { type: mime });

    const result = await DocGenerator.openDocxBlob(blob, 'Analiticheskaya_spravka_reestr_2026-03-05.docx');
    expect(result).toBe('download');
    expect(openCalls).toHaveLength(0);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].fileName).toBe('Analiticheskaya_spravka_reestr_2026-03-05.docx');
  });

  it('openDocxBlob uses navigator.share when canShare(files) and skips window.open', async () => {
    const { DocGenerator, downloads, openCalls, shareCalls } = loadDocGeneratorWithDom({
      shareFiles: true,
    });
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const blob = new Blob([new Uint8Array([0x50, 0x4b])], { type: mime });

    const result = await DocGenerator.openDocxBlob(
      blob,
      'Analiticheskaya_spravka_reestr_2026-03-05.docx'
    );
    expect(result).toBe('shared');
    expect(shareCalls).toHaveLength(1);
    expect(shareCalls[0].title).toBe('Analiticheskaya_spravka_reestr_2026-03-05.docx');
    expect(shareCalls[0].files[0].name).toBe('Analiticheskaya_spravka_reestr_2026-03-05.docx');
    expect(shareCalls[0].files[0].type).toBe(mime);
    expect(downloads).toHaveLength(0);
    expect(openCalls).toHaveLength(0);
  });

  it('openDocxBlob AbortError from share returns cancelled without download', async () => {
    const { DocGenerator, downloads, openCalls } = loadDocGeneratorWithDom({
      shareFiles: true,
      shareAbort: true,
    });
    const blob = new Blob([new Uint8Array([0x50, 0x4b])], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const result = await DocGenerator.openDocxBlob(blob, 'doc.docx');
    expect(result).toBe('cancelled');
    expect(downloads).toHaveLength(0);
    expect(openCalls).toHaveLength(0);
  });
});

it.each([['plain', ''], ['curly', ''], ['plain', 'А & <Б>\nВ'], ['curly', 'А & <Б>\nВ']])(
  'colors only the flagged violation in a %s Word template with optional comment %s', async (format, attentionComment) => {
  const { ctx, DocGenerator, downloads } = loadDocGeneratorWithDom();
  Object.assign(ctx.window, { DOMParser, XMLSerializer });
  Object.assign(ctx, { atob, GazpromToast: { success() {} }, TextEncoder, TextDecoder });
  vm.runInContext(readFileSync(join(root, 'js/akt-utils.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(root, 'assets/vendor/docxtemplater.js'), 'utf8'), ctx);
  const zip = new PizZip(readFileSync(join(root, 'assets/defaults/akt-template.docx')));
  const path = 'word/document.xml';
  if (format === 'curly') {
    zip.file(path, zip.file(path).asText().replace('ddescpitVi', '{#violations}{title}{/violations}'));
  }
  const title = 'Проверка & тест';
  await DocGenerator.generateFromAkt({
    date: '2026-01-01', number: 1, violations: [
      ...Array.from({ length: 11 }, () => ({ title: 'Другая строка' })),
      { title },
      { title: '12 кВ: проверка', requiresAttention: true },
      { title, requiresAttention: true, attentionComment },
    ],
  }, { [DocGenerator.TEMPLATE_KEY]: zip.generate({ type: 'base64' }) });
  const output = new PizZip(await downloads[0].blob.arrayBuffer());
  const result = output.file(path).asText();
  const doc = new DOMParser().parseFromString(result, 'application/xml');
  for (const part of ['document', 'styles', ...(attentionComment ? ['comments'] : [])]) {
    const xml = output.file('word/' + part + '.xml').asText();
    const parsed = new DOMParser().parseFromString(xml, 'application/xml');
    const languages = Array.from(parsed.getElementsByTagName('w:lang'), el => el.getAttribute('w:val'));
    expect([...new Set(languages)]).toEqual(['ru-RU']);
    expect(xml).not.toContain('<w:proofErr');
    expect(xml).not.toContain('<w:noProof');
  }
  expect(output.file('word/settings.xml').asText()).not.toContain('<w:proofState');
  const texts = Array.from(doc.getElementsByTagName('w:t'), el => el.textContent);
  expect(texts.filter(t => t.includes('12 кВ'))).toEqual(['12 кВ: проверка']);
  expect(texts.filter(t => t.includes(title)).at(-1)).toBe(title);
  if (format === 'plain') {
    expect(texts).toContain('13');
    expect(texts).toContain('14');
  }
  const comments = output.file('word/comments.xml');
  if (attentionComment) {
    expect(comments.asText()).toContain('А &amp; &lt;Б&gt;</w:t><w:br/><w:t>В');
    expect(output.file('[Content_Types].xml').asText()).toContain('/word/comments.xml');
    expect(output.file('word/_rels/document.xml.rels').asText()).toContain('Target="comments.xml"');
    expect(result.match(/<w:commentReference /g)).toHaveLength(1);
    expect(result.indexOf('<w:commentRangeStart')).toBeGreaterThan(result.indexOf('Проверка &amp; тест'));
    expect(result.split('<w:commentRangeStart')[1].split('<w:commentRangeEnd')[0]).toContain('Проверка &amp; тест');
  } else {
    expect(comments).toBeNull();
    expect(result).not.toContain('commentReference');
  }
  const runs = result.match(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g).filter(run => run.includes('Проверка &amp; тест'));
  expect(runs.map(run => run.includes('FF0000'))).toEqual([false, true]);
  expect(result).not.toContain('\uE000');
});
