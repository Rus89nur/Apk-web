/**
 * Генерация Word (.docx): прямая XML-замена маркеров + PizZip.
 * Поддерживаются оба формата шаблона: plain-text маркеры (Number, DateReview…)
 * и docxtemplater {placeholder} синтаксис.
 */
const DocGenerator = (() => {
  const TEMPLATE_KEY = 'wordTemplate';
  const PIZZIP_LOCAL = './assets/vendor/pizzip.min.js';
  const DOCX_LOCAL = './assets/vendor/docxtemplater.js';
  const BLANK_TEMPLATE_FILENAME = 'Blank_akt_template.docx';

  /** Справочник маркеров для UI и подсказок в модале шаблона. */
  const TEMPLATE_MARKER_GUIDE = [
    {
      id: 'scalar',
      title: 'Поля акта — вставьте текстом в документ',
      hint: 'Маркер пишется как обычный текст (без фигурных скобок). Word не должен разбивать его на части.',
      items: [
        { key: 'Number', label: 'Номер акта', source: 'Мастер → дата и номер' },
        { key: 'DateReview', label: 'Дата проверки', source: 'Мастер → дата акта' },
        { key: 'NameObject', label: 'Объект проверки', source: 'Мастер → объект (без кавычек)' },
        { key: 'ReviewObject', label: 'Организация', source: 'Мастер → организация' },
        { key: 'Comission', label: 'Состав комиссии', source: 'Справочник комиссии: должность — ФИО, через запятую' },
        { key: 'Pedstav', label: 'Представители', source: 'Справочник представителей: должность — ФИО' },
        { key: 'Conclusion', label: 'Выводы комиссии', source: 'Мастер → выводы' },
        { key: 'ustranenDate', label: 'Срок устранения', source: 'Мастер → срок устранения' },
        { key: 'predostavlenDate', label: 'Срок предоставления', source: 'Мастер → срок предоставления материалов' },
        { key: 'UtverzderDate', label: 'Дата утверждения', source: 'Мастер → дата утверждения' },
      ],
    },
    {
      id: 'signatures',
      title: 'Подписи — заменяются таблицей',
      hint: 'Вставьте маркер на отдельной строке. При генерации появится таблица с ФИО и линией для подписи.',
      items: [
        { key: 'PredVoice', label: 'Подписи комиссии', source: 'Члены комиссии из справочника' },
        { key: 'PedstavVoice', label: 'Подписи представителей', source: 'Представители из справочника' },
      ],
    },
    {
      id: 'violations',
      title: 'Таблица нарушений — одна строка-образец',
      hint: 'Создайте строку таблицы с маркерами. При генерации строка копируется для каждого нарушения акта.',
      items: [
        { key: 'PoradNum', label: '№ п/п', source: 'Порядковый номер в таблице' },
        { key: 'TitleViolatation', label: 'Место нарушения', source: 'Поле «Место» в карточке нарушения' },
        { key: 'ddescrVi', label: 'Формулировка', source: 'Текст нарушения из карточки / реестра' },
        { key: 'ddescpitVi', label: 'Формулировка (запасной)', source: 'То же, если в шаблоне опечатка в маркере' },
        { key: 'urlDoc', label: 'Нормативный документ', source: 'Ссылка на документ в карточке' },
        { key: 'formula', label: 'Формулировка из правил', source: 'Поле «из правил» в нарушении' },
      ],
    },
    {
      id: 'photos',
      title: 'Фототаблица — одна строка-образец',
      hint: 'Строка с тремя ячейками. tempThree заменяется фотографиями из нарушений.',
      items: [
        { key: 'tempOne', label: '№ фото п/п', source: 'Порядковый номер строки с фото' },
        { key: 'tempTwo', label: '№ пункта акта', source: 'Номер нарушения в акте' },
        { key: 'tempThree', label: 'Фото', source: 'Снимки из карточек нарушений (JPEG)' },
      ],
    },
    {
      id: 'curly',
      title: 'Альтернатива: синтаксис {скобок}',
      hint: 'Если в шаблоне есть {name}, используется docxtemplater. Доступны те же поля: {Number}, {DateReview}, {violations}, {commission}…',
      items: [
        { key: '{Number}', label: 'Номер акта', source: 'Как Number' },
        { key: '{DateReview}', label: 'Дата проверки', source: 'Как DateReview' },
        { key: '{violations}', label: 'Массив нарушений', source: 'Цикл {#violations}…{/violations}' },
        { key: '{Conclusion}', label: 'Выводы', source: 'Как Conclusion' },
      ],
    },
  ];

  /** Справочник маркеров для шаблона справки по ПБ. */
  const SPRAVKA_MARKER_GUIDE = [
    {
      id: 'scalar',
      title: 'Поля справки — вставьте текстом в документ',
      hint: 'Маркер пишется как обычный текст (без фигурных скобок). Word не должен разбивать его на части.',
      items: [
        { key: 'DateReview', label: 'Дата справки', source: 'Мастер справки → дата' },
        { key: 'ObjectsTitles', label: 'Объекты строительства', source: 'Все выбранные объекты через запятую' },
        { key: 'NameObject', label: 'Первый объект', source: 'Первый объект из списка' },
        { key: 'SubcontractorsList', label: 'Субподрядчики', source: 'Шаг «Субподрядчики»' },
        { key: 'RemarksRMM', label: 'Замечания по РММ', source: 'Шаг «Замечания по РММ»' },
        { key: 'Conclusion', label: 'Компенсирующие мероприятия', source: 'Шаг «Замечания по РММ»' },
        { key: 'OrgPbTotal', label: 'Итого специалистов ПБ', source: 'Сумма по таблице работников' },
        { key: 'OrgWorkersTotal', label: 'Итого работников', source: 'Сумма по таблице работников' },
      ],
    },
    {
      id: 'objects',
      title: 'Объекты — одна строка таблицы',
      hint: 'Создайте строку таблицы с маркерами. При генерации строка копируется для каждого объекта.',
      items: [
        { key: 'ObjNum', label: '№ п/п', source: 'Порядковый номер объекта' },
        { key: 'ObjTitle', label: 'Название объекта', source: 'Название из мастера' },
        { key: 'ObjSubtitle', label: 'Код / адрес (строка 1)', source: 'Код объекта или адрес' },
        { key: 'ObjSubtitle2', label: 'Генподрядчик (строка 2)', source: 'ГП и договор или примечание' },
      ],
    },
    {
      id: 'workers',
      title: 'Работники — одна строка таблицы',
      hint: 'Строка копируется для каждой организации из таблицы работников.',
      items: [
        { key: 'OrgNum', label: '№ п/п', source: 'Порядковый номер' },
        { key: 'OrgName', label: 'Организация', source: 'Название из справочника' },
        { key: 'OrgPbCount', label: 'Специалисты ПБ', source: 'Число из таблицы работников' },
        { key: 'OrgWorkersCount', label: 'Работники', source: 'Число из таблицы работников' },
      ],
    },
    {
      id: 'violations',
      title: 'Нарушения — одна строка таблицы',
      hint: 'Строка копируется для каждого нарушения справки.',
      items: [
        { key: 'PoradNum', label: '№ п/п', source: 'Порядковый номер' },
        { key: 'ddescrVi', label: 'Формулировка', source: 'Текст нарушения' },
        { key: 'ddescpitVi', label: 'Формулировка (запасной)', source: 'То же, если в шаблоне опечатка в маркере' },
      ],
    },
  ];

  const BLANK_SPRAVKA_TEMPLATE_FILENAME = 'Blank_spravka_template.docx';

  function getSpravkaMarkerGuide() {
    return SPRAVKA_MARKER_GUIDE.map((g) => ({
      ...g,
      items: g.items.map((item) => ({ ...item })),
    }));
  }

  function getMarkerGuide() {
    return TEMPLATE_MARKER_GUIDE.map((g) => ({
      ...g,
      items: g.items.map((item) => ({ ...item })),
    }));
  }

  function collectMarkerLabels(guide) {
    const map = Object.create(null);
    (guide || []).forEach((g) => {
      (g.items || []).forEach((item) => {
        map[item.key] = item.label;
      });
    });
    return map;
  }

  function getMarkerLabelMap(templateType) {
    const guide = templateType === 'spravka' ? getSpravkaMarkerGuide() : getMarkerGuide();
    return collectMarkerLabels(guide);
  }

  function getMarkerLabel(key, templateType = 'akt') {
    return getMarkerLabelMap(templateType)[key] || key;
  }

  function loadScript(url, checkFn) {
    return new Promise((resolve, reject) => {
      if (checkFn()) return resolve();
      const s = document.createElement('script');
      s.src = url;
      const timer = setTimeout(() => {
        reject(new Error('Время ожидания загрузки библиотеки истекло. Проверьте интернет-соединение.'));
      }, 20000);
      s.onload = () => { clearTimeout(timer); resolve(); };
      s.onerror = () => { clearTimeout(timer); reject(new Error(`Не удалось загрузить: ${url}`)); };
      document.head.appendChild(s);
    });
  }

  async function ensureLibs() {
    if (typeof PizZip === 'undefined' || !(window.docxtemplater || window.Docxtemplater)) {
      GazpromToast.info('Загрузка библиотек для Word…');
    }
    await loadScript(PIZZIP_LOCAL, () => typeof PizZip !== 'undefined');
    await loadScript(DOCX_LOCAL, () => Boolean(window.docxtemplater || window.Docxtemplater));
  }

  async function ensurePizZip() {
    await loadScript(PIZZIP_LOCAL, () => typeof PizZip !== 'undefined');
  }

  function downloadBlob(blob, fileName) {
    if (typeof GazpromFileUtils !== 'undefined') {
      GazpromFileUtils.downloadBlob(blob, fileName);
      return;
    }
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }

  /** ASCII .docx name for Web Share / download (iOS rejects or mangles Cyrillic filenames). */
  function toAsciiDocxFileName(fileName) {
    const raw = String(fileName || 'document.docx').trim() || 'document.docx';
    const withExt = /\.docx$/i.test(raw) ? raw : `${raw}.docx`;
    const base = withExt.replace(/\.docx$/i, '');
    const ascii = base
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    return `${ascii || 'document'}.docx`;
  }

  async function openDocxBlob(blob, fileName) {
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const safeName = toAsciiDocxFileName(fileName);
    const typedBlob =
      blob && typeof blob === 'object' && blob.type === mime
        ? blob
        : new Blob([blob], { type: mime });
    const file = new File([typedBlob], safeName, { type: mime });

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function'
    ) {
      try {
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: safeName });
          return 'shared';
        }
      } catch (err) {
        if (err?.name === 'AbortError') return 'cancelled';
      }
    }

    downloadBlob(typedBlob, safeName);
    return 'download';
  }

  function wParagraph(text, { bold = false } = {}) {
    const body = xmlEscape(String(text ?? ''));
    const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
    return `<w:p><w:r>${rPr}<w:t xml:space="preserve">${body}</w:t></w:r></w:p>`;
  }

  function wParagraphMarkers(text) {
    return `<w:p><w:r><w:t xml:space="preserve">${String(text ?? '')}</w:t></w:r></w:p>`;
  }

  function wTableCell(text) {
    return `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${wParagraphMarkers(text)}</w:tc>`;
  }

  function wTableCellText(text, { bold = false } = {}) {
    return `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${wParagraph(text, { bold })}</w:tc>`;
  }

  function wTableCellMarkers(text) {
    return `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>${wParagraphMarkers(text)}</w:tc>`;
  }

  function wTableRowGuide(cells) {
    return `<w:tr>${cells.join('')}</w:tr>`;
  }

  function wTableRow(cells) {
    return `<w:tr>${cells.map((c) => wTableCell(c)).join('')}</w:tr>`;
  }

  function wTable(rows) {
    return [
      '<w:tbl>',
      '<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>',
      '<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/>',
      '<w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/>',
      '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/>',
      '<w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/>',
      '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/>',
      '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>',
      '</w:tblBorders></w:tblPr>',
      rows.join(''),
      '</w:tbl>',
    ].join('');
  }

  function buildMarkerGuideXmlParts(guide = TEMPLATE_MARKER_GUIDE) {
    const parts = [
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
      wParagraph('ПАМЯТКА ПО МАРКЕРАМ', { bold: true }),
      wParagraph(
        'Маркеры — текстовые «хештеги» в документе. Вставляйте их целиком; Word не должен разбивать маркер на части.'
      ),
      wParagraph(
        'После оформления шаблона удалите эту памятку и загрузите готовый .docx в приложение через «Загрузить .docx».'
      ),
      wParagraph(''),
    ];

    guide.forEach((group) => {
      parts.push(wParagraph(group.title, { bold: true }));
      if (group.hint) parts.push(wParagraph(group.hint));
      parts.push(
        wTable([
          wTableRowGuide([
            wTableCellText('Маркер', { bold: true }),
            wTableCellText('Что подставится', { bold: true }),
            wTableCellText('Откуда в приложении', { bold: true }),
          ]),
          ...group.items.map((item) =>
            wTableRowGuide([
              wTableCellMarkers(item.key),
              wTableCellText(item.label),
              wTableCellText(item.source),
            ])
          ),
        ])
      );
      parts.push(wParagraph(''));
    });

    return parts.join('');
  }

  function buildBlankDocumentXml() {
    const body = [
      wParagraph('АКТ ПРОВЕРКИ № Number', { bold: true }),
      wParagraph(''),
      wParagraphMarkers('Дата проверки: DateReview'),
      wParagraphMarkers('Организация: ReviewObject'),
      wParagraphMarkers('Объект проверки: NameObject'),
      wParagraphMarkers('Комиссия: Comission'),
      wParagraphMarkers('Представители: Pedstav'),
      wParagraph(''),
      wParagraph('Выводы комиссии:', { bold: true }),
      wParagraphMarkers('Conclusion'),
      wParagraph(''),
      wParagraph('Нарушения (таблица — оставьте одну строку с маркерами):', { bold: true }),
      wTable([
        wTableRow(['№', 'Место', 'Формулировка', 'Документ', 'Из правил']),
        wTableRow(['PoradNum', 'TitleViolatation', 'ddescrVi', 'urlDoc', 'formula']),
      ]),
      wParagraph(''),
      wParagraph('Подписи комиссии (маркер заменится таблицей):', { bold: true }),
      wParagraphMarkers('PredVoice'),
      wParagraph(''),
      wParagraph('Подписи представителей:', { bold: true }),
      wParagraphMarkers('PedstavVoice'),
      wParagraph(''),
      wParagraphMarkers('Срок устранения: ustranenDate'),
      wParagraphMarkers('Срок предоставления: predostavlenDate'),
      wParagraphMarkers('Дата утверждения: UtverzderDate'),
      wParagraph(''),
      wParagraph('Фототаблица (одна строка-образец):', { bold: true }),
      wTable([
        wTableRow(['№ фото', '№ пункта', 'Фото']),
        wTableRow(['tempOne', 'tempTwo', 'tempThree']),
      ]),
      wParagraph(''),
      wParagraph('Отредактируйте оформление в Word, сохраните .docx и загрузите в приложение.', { bold: false }),
      buildMarkerGuideXmlParts(),
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>',
    ].join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${body}</w:body>
</w:document>`;
  }

  function buildBlankTemplateZip() {
    const zip = new PizZip();
    zip.file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`
    );
    zip.file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`
    );
    zip.file('word/document.xml', buildBlankDocumentXml());
    zip.file(
      'word/_rels/document.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
    );
    zip.file(
      'word/styles.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
</w:styles>`
    );
    const now = new Date().toISOString();
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>Шаблон акта</dc:title>
  <dc:creator>Gazprom Web</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
</cp:coreProperties>`
    );
    zip.file(
      'docProps/app.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>Gazprom Web</Application>
</Properties>`
    );
    return zip;
  }

  function formatAnalyticsDateRu(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return String(iso || '');
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }

  function buildRegistryAnalyticsDocumentXml(model) {
    const meta = model?.meta || {};
    const parts = [
      wParagraph('Аналитическая справка по выявленным нарушениям', { bold: true }),
      wParagraph(''),
      wParagraph(`Дата формирования: ${formatAnalyticsDateRu(meta.generatedAt)}`),
      wParagraph(`Период: ${meta.period || 'весь период'}`),
      wParagraph(`Число нарушений: ${meta.total ?? 0}`),
    ];
    parts.push(wParagraph(''));
    parts.push(wParagraph('Часть I. Выжимка по видам нарушений', { bold: true }));
    parts.push(wParagraph(''));

    const byVid = model?.byVid || [];
    if (!byVid.length) {
      parts.push(wParagraph('Нет данных для группировки по видам.'));
    } else {
      byVid.forEach((row) => {
        parts.push(
          wParagraph(`${row.vid} — ${row.count} шт., доля ${row.sharePct}%`, { bold: true })
        );
        (row.samples || []).forEach((s) => {
          parts.push(wParagraph(`• ${s}`));
        });
        parts.push(wParagraph(''));
      });
    }

    parts.push(wParagraph('Типовые кластеры формулировок', { bold: true }));
    parts.push(wParagraph(''));
    const clusters = model?.clusters || [];
    if (!clusters.length) {
      parts.push(wParagraph('Совпадений по кластерам не найдено.'));
      parts.push(wParagraph(''));
    } else {
      clusters.forEach((c) => {
        parts.push(wParagraph(`${c.title} — ${c.count} шт.`, { bold: true }));
        (c.samples || []).forEach((s) => {
          parts.push(wParagraph(`• ${s}`));
        });
        parts.push(wParagraph(''));
      });
    }

    parts.push(wParagraph('Часть II. Чек-лист направлений проверки', { bold: true }));
    parts.push(wParagraph(''));
    (model?.checklist || []).forEach((block, idx) => {
      parts.push(wParagraph(`${idx + 1}. ${block.direction}`, { bold: true }));
      (block.questions || []).forEach((q, qIdx) => {
        parts.push(wParagraph(`${qIdx + 1}) ${q}`));
      });
      parts.push(wParagraph(''));
    });

    parts.push(
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>'
    );

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${parts.join('')}</w:body>
</w:document>`;
  }

  async function downloadRegistryAnalyticsDocx(model) {
    await ensurePizZip();
    const zip = buildBlankTemplateZip();
    const xml = buildRegistryAnalyticsDocumentXml(model);
    zip.file('word/document.xml', xml);
    const now = new Date().toISOString();
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>Аналитическая справка по выявленным нарушениям</dc:title>
  <dc:creator>Gazprom Web</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
</cp:coreProperties>`
    );
    const blob = zip.generate({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const fileName =
      typeof RegistryAnalytics !== 'undefined' && RegistryAnalytics.analyticsFileName
        ? RegistryAnalytics.analyticsFileName(model)
        : `Analiticheskaya_spravka_reestr_${String(model?.meta?.generatedAt || now).slice(0, 10)}.docx`;
    return openDocxBlob(blob, fileName);
  }

  async function downloadBlankTemplate() {
    await ensurePizZip();
    const zip = buildBlankTemplateZip();
    const blob = zip.generate({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    return openDocxBlob(blob, BLANK_TEMPLATE_FILENAME);
  }

  function buildBlankSpravkaDocumentXml() {
    const body = [
      wParagraph('СПРАВКА О СОСТОЯНИИ ПРОИЗВОДСТВЕННОЙ БЕЗОПАСНОСТИ', { bold: true }),
      wParagraph(''),
      wParagraphMarkers('Дата: DateReview'),
      wParagraphMarkers('Объекты: ObjectsTitles'),
      wParagraphMarkers('Субподрядчики: SubcontractorsList'),
      wParagraph(''),
      wParagraph('Объекты (таблица — одна строка с маркерами):', { bold: true }),
      wTable([
        wTableRow(['№', 'Объект', 'Код / адрес', 'Генподрядчик']),
        wTableRow(['ObjNum', 'ObjTitle', 'ObjSubtitle', 'ObjSubtitle2']),
      ]),
      wParagraph(''),
      wParagraph('Работники (таблица — одна строка с маркерами):', { bold: true }),
      wTable([
        wTableRow(['№', 'Организация', 'Спец. ПБ', 'Работники']),
        wTableRow(['OrgNum', 'OrgName', 'OrgPbCount', 'OrgWorkersCount']),
      ]),
      wParagraph(''),
      wParagraphMarkers('Итого спец. ПБ: OrgPbTotal'),
      wParagraphMarkers('Итого работников: OrgWorkersTotal'),
      wParagraph(''),
      wParagraph('Нарушения (таблица — одна строка с маркерами):', { bold: true }),
      wTable([
        wTableRow(['№', 'Формулировка']),
        wTableRow(['PoradNum', 'ddescrVi']),
      ]),
      wParagraph(''),
      wParagraph('Замечания по РММ:', { bold: true }),
      wParagraphMarkers('RemarksRMM'),
      wParagraph(''),
      wParagraph('Компенсирующие мероприятия:', { bold: true }),
      wParagraphMarkers('Conclusion'),
      wParagraph(''),
      wParagraph('Отредактируйте оформление в Word, сохраните .docx и загрузите в приложение.', { bold: false }),
      buildMarkerGuideXmlParts(SPRAVKA_MARKER_GUIDE),
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>',
    ].join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${body}</w:body>
</w:document>`;
  }

  function buildBlankSpravkaTemplateZip() {
    const zip = buildBlankTemplateZip();
    zip.file('word/document.xml', buildBlankSpravkaDocumentXml());
    const now = new Date().toISOString();
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>Шаблон справки по ПБ</dc:title>
  <dc:creator>Gazprom Web</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
</cp:coreProperties>`
    );
    return zip;
  }

  async function downloadBlankSpravkaTemplate() {
    await ensurePizZip();
    const zip = buildBlankSpravkaTemplateZip();
    const blob = zip.generate({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    return openDocxBlob(blob, BLANK_SPRAVKA_TEMPLATE_FILENAME);
  }

  async function loadTemplateBlob(catalogOverride) {
    const catalog = catalogOverride || (await GazpromStore.get());
    const b64 = catalog?.[TEMPLATE_KEY];
    if (!b64) return null;
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function saveTemplate(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const b64 = btoa(binary);
    const catalog = (await GazpromStore.get()) || { akts: [] };
    catalog[TEMPLATE_KEY] = b64;
    catalog.wordTemplateName = file.name;
    await GazpromStore.set(catalog, { skipPhotoIngest: true });
    GazpromToast.success('Шаблон Word сохранён');
  }

  /** Запасной вариант, если в кэше старый akt-utils.js без lowercaseFirstLetter. */
  function lowercaseFirstLetterFallback(text) {
    const val = String(text ?? '');
    if (!val) return val;
    const m = val.match(/^(\s*)(\p{Lu})/u);
    if (!m) return val;
    const idx = m[1].length;
    return val.slice(0, idx) + m[2].toLocaleLowerCase('ru-RU') + val.slice(idx + 1);
  }

  function lowercaseFirstLetter(text) {
    if (typeof AktUtils.lowercaseFirstLetter === 'function') {
      return AktUtils.lowercaseFirstLetter(text);
    }
    return lowercaseFirstLetterFallback(text);
  }

  function splitSubtitleLines(subTitle) {
    const parts = String(subTitle || '').split(/\r?\n/);
    return {
      line1: parts[0] || '',
      line2: parts.slice(1).join('\n'),
    };
  }

  function buildSpravkaObjects(source) {
    return (source.objectsCheck || []).map((o, i) => {
      const sub = splitSubtitleLines(o.subTitle);
      const title = AktUtils.stripSurroundingQuotes(o.title || '');
      const codeRaw = String(o.objectCode || '').trim();
      const gpRaw = String(o.gpLine || '').trim();
      return {
        n: i + 1,
        ObjNum: i + 1,
        title: o.title || '',
        subtitle: o.subTitle || '',
        ObjTitle: title,
        ObjSubtitle: codeRaw ? `(код ${codeRaw})` : sub.line1,
        ObjSubtitle2: gpRaw || sub.line2,
      };
    });
  }

  function buildSpravkaWorkerOrgs(source) {
    const rows = source.workerRows;
    if (Array.isArray(rows) && rows.length) {
      return rows.map((row, i) => ({
        OrgNum: i + 1,
        OrgName: row.orgName || '',
        OrgPbCount: String(row.pbCount ?? ''),
        OrgWorkersCount: String(row.workersCount ?? ''),
      }));
    }
    return (source.organizations || []).map((o, i) => ({
      OrgNum: i + 1,
      OrgName: o.title || '',
      OrgPbCount: '',
      OrgWorkersCount: '',
    }));
  }

  function buildSpravkaTemplateData(spravka, catalog = null) {
    const source = {
      objectsCheck: spravka.objectsCheck || [],
      violations: spravka.violations || [],
      workerRows: spravka.workerRows || [],
      subcontractorsList: spravka.subcontractorsList || '',
      remarksRMM: spravka.remarksRMM || '',
      conclusion: spravka.conclusion || '',
      date: spravka.date,
    };
    const objects = buildSpravkaObjects(source);
    const objectsTitles = objects.map((o) => `«${o.ObjTitle}»`).join(', ');
    const workerOrgs = buildSpravkaWorkerOrgs(source);
    const pbTotal = workerOrgs.reduce((s, r) => s + (parseInt(r.OrgPbCount, 10) || 0), 0);
    const workersTotal = workerOrgs.reduce((s, r) => s + (parseInt(r.OrgWorkersCount, 10) || 0), 0);
    const violations = (source.violations || []).map((v, i) => {
      const formatted = typeof SpravkaUtils?.formatViolationText === 'function'
        ? SpravkaUtils.formatViolationText(v, spravka.violationFormat)
        : (v.title || '');
      return {
        PoradNum: i + 1,
        TitleViolatation: v.mesto || '',
        ddescrVi: formatted,
        ddescpitVi: formatted,
        urlDoc: v.urlToPravilo || '',
        formula: v.formulaFromRules || '',
      };
    });

    return {
      DateReview: AktUtils.formatDateShort(source.date),
      NameObject: objects[0]?.ObjTitle || '',
      ObjectsTitles: objectsTitles,
      SubcontractorsList: source.subcontractorsList || '',
      RemarksRMM: source.remarksRMM || '',
      Conclusion: source.conclusion || '',
      objects,
      workerOrgs,
      violations,
      OrgPbTotal: String(pbTotal),
      OrgWorkersTotal: String(workersTotal),
      violationCount: violations.length,
      objectCount: objects.length,
    };
  }

  function buildTemplateData(akt, catalog = null) {
    function formatFioForSign(fio) {
      const raw = String(fio || '').trim();
      if (!raw) return '';
      const parts = raw.split(/\s+/).filter(Boolean);
      if (parts.length >= 3) {
        const [lastName, firstName, middleName] = parts;
        const first = firstName?.[0] ? `${firstName[0]}.` : '';
        const middle = middleName?.[0] ? `${middleName[0]}.` : '';
        return `${first}${middle} ${lastName}`.trim();
      }
      return raw;
    }

    function jobTitleInText(jobTitle) {
      return lowercaseFirstLetter(String(jobTitle || '').trim());
    }

    function jobTitleForSign(jobTitle) {
      return AktUtils.capitalizeFirstLetter(String(jobTitle || '').trim());
    }

    function formatJobFioInText(p) {
      const job = jobTitleInText(p.jobTitle);
      const fio = String(p.fio || '').trim();
      return `${job}${job && fio ? ' - ' : ''}${fio}`;
    }

    function formatSignerLine(p) {
      const fioShort = formatFioForSign(p.fio);
      const jobTitle = jobTitleForSign(p.jobTitle);
      return `${jobTitle || ''}${jobTitle && fioShort ? ' ' : ''}${fioShort || ''}`.trim();
    }

    const commissionList = (akt.comission || []);

    // Описание в тексте акта: должность с маленькой буквы — "должность - ФИО"
    const commissionText = commissionList.map(formatJobFioInText).join(', ');

    const predsAll = (akt.predstavitelyComission || []);
    const pedstavText = predsAll.map(formatJobFioInText).join(', ');

    const pred = predsAll[0];
    const mainObject = (akt.objectsCheck || [])[0];
    const nameObject = AktUtils.stripSurroundingQuotes(mainObject?.title || '');
    const predVoiceLines = commissionList.map(formatSignerLine).filter(Boolean);
    const predVoiceText = predVoiceLines.join('\n\n');

    const pedstavVoiceLines = predsAll.map(formatSignerLine).filter(Boolean);
    const pedstavVoiceText = pedstavVoiceLines.join('\n\n');

    // Нарушения для таблицы
    const violations = (akt.violations || []).map((v, i) => ({
      PoradNum:          i + 1,
      TitleViolatation:  v.mesto || '',                     // только место нарушения
      ddescrVi:          v.title || '',                     // формулировка нарушения (карточка)
      ddescpitVi:        v.title || '',                     // формулировка нарушения (карточка)
      urlDoc:            v.urlToPravilo || '',               // ссылка на нормативный документ
      n: i + 1, title: v.title || '', mesto: v.mesto || '',
      vid: v.vid || '',
      formula: v.formulaFromRules || '',
      urlToPravilo: v.urlToPravilo || '',
    }));

    const objects = buildSpravkaObjects(akt);
    const objectsTitles = objects.map((o) => `«${o.ObjTitle}»`).join(', ');

    const workerOrgs = buildSpravkaWorkerOrgs({
      workerRows: akt.workerRows,
      organizations: catalog?.organizations,
    });

    const commission = commissionList.map((p, i) => {
      const job = jobTitleInText(p.jobTitle);
      const fio = String(p.fio || '').trim();
      return {
        n: i + 1,
        fio,
        job,
        jobFio: `${job}${job && fio ? ' - ' : ''}${fio}`,
      };
    });

    return {
      Number:           akt.number || '',
      DateReview:       AktUtils.formatDateShort(akt.date),
      NameObject:       nameObject,
      ReviewObject:     akt.organization?.title || '',
      Comission:        commissionText,
      Pedstav:          pedstavText,
      PredVoice:        predVoiceText,
      predVoiceLines,
      PedstavVoice:     pedstavVoiceText,
      pedstavVoiceLines,
      Conclusion:       akt.komissijaVyvody || akt.description || '',
      ustranenDate:     AktUtils.formatDateShort(akt.actustranenDate),
      predostavlenDate: AktUtils.formatDateShort(akt.actPredostavlenDate),
      violations,
      // запасные имена
      number:    akt.number || '',
      date:      AktUtils.formatDateShort(akt.date),
      org:       akt.organization?.title || '',
      orgShort:  akt.organization?.shortTitle || '',
      description: akt.description || '',
      elimDate:  AktUtils.formatDateShort(akt.actustranenDate),
      predDate:  AktUtils.formatDateShort(akt.actPredostavlenDate),
      utverDate: AktUtils.formatDateShort(akt.actUtverzdenDate),
      UtverzderDate: AktUtils.formatDateShort(akt.actUtverzdenDate),
      utverzderDate: AktUtils.formatDateShort(akt.actUtverzdenDate),
      predFio:   pred?.fio || '',
      predJob:   jobTitleInText(pred?.jobTitle),
      commission,
      objects,
      ObjectsTitles:    objectsTitles,
      SubcontractorsList: '',
      RemarksRMM:       akt.description || '',
      workerOrgs,
      OrgPbTotal:       '',
      OrgWorkersTotal:  '',
      violationCount: violations.length,
      objectCount:    objects.length,
    };
  }

  /** Текст ячейки Word: переносы строк → w:br, спецсимволы экранируются. */
  function toWordMultilineTextXml(text) {
    const lines = String(text ?? '').split(/\r?\n/).map((s) => xmlEscape(s));
    if (lines.length <= 1) return lines[0] ?? '';
    return lines.join('</w:t><w:br/><w:t>');
  }

  /** Поля нарушений в таблице акта — вставляются как в форме, с переносами. */
  const VIOLATION_TABLE_MULTILINE_MARKERS = new Set([
    'TitleViolatation',
    'ddescrVi',
    'ddescpitVi',
    'urlDoc',
    'formula',
    'ObjSubtitle',
    'ObjSubtitle2',
    'RemarkText',
  ]);

  function buildSignatureTableXml(lines) {
    const signers = (lines || []).filter(Boolean);
    if (!signers.length) return '';

    // 1 cm ≈ 567 twips
    const w1 = 5103; // 9.00 cm
    const w2 = 425;  // 0.75 cm
    const w3 = 4099; // 7.23 cm

    const rows = signers.map((line) => {
      const signer = xmlEscape(line);
      return [
        '<w:tr>',
        `<w:tc><w:tcPr><w:tcW w:w="${w1}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders></w:tcPr><w:p><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr><w:t>${signer}</w:t></w:r></w:p></w:tc>`,
        `<w:tc><w:tcPr><w:tcW w:w="${w2}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders></w:tcPr><w:p/></w:tc>`,
        `<w:tc><w:tcPr><w:tcW w:w="${w3}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:right w:val="nil"/><w:bottom w:val="single" w:sz="8" w:space="0" w:color="auto"/></w:tcBorders></w:tcPr><w:p/></w:tc>`,
        '</w:tr>',
        '<w:tr>',
        `<w:tc><w:tcPr><w:tcW w:w="${w1}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders></w:tcPr><w:p/></w:tc>`,
        `<w:tc><w:tcPr><w:tcW w:w="${w2}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders></w:tcPr><w:p/></w:tc>`,
        `<w:tc><w:tcPr><w:tcW w:w="${w3}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t>(подпись)</w:t></w:r></w:p></w:tc>`,
        '</w:tr>',
      ].join('');
    }).join('');

    return [
      `<w:tbl>`,
      `<w:tblPr><w:tblW w:w="${w1 + w2 + w3}" w:type="dxa"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr>`,
      `<w:tblGrid><w:gridCol w:w="${w1}"/><w:gridCol w:w="${w2}"/><w:gridCol w:w="${w3}"/></w:tblGrid>`,
      rows,
      `</w:tbl>`,
    ].join('');
  }

  /** Все вхождения маркера (в шаблоне их два: до и после фототаблицы). */
  function replaceAllMarkersWithSignatureTable(xml, marker, lines) {
    const hasLines = (lines || []).some(Boolean);
    let result = xml;
    let tableEndPos = -1;
    let found = false;
    while (result.indexOf(marker) !== -1) {
      const next = replaceMarkerWithSignatureTable(
        result,
        marker,
        hasLines ? lines : []
      );
      if (!next.found) break;
      found = true;
      result = next.xml;
      if (next.tableEndPos > 0) tableEndPos = next.tableEndPos;
      if (hasLines && next.tableEndPos < 0) break;
    }
    return { xml: result, tableEndPos, found };
  }

  function replaceMarkerWithSignatureTable(xml, marker, lines) {
    const pos = xml.indexOf(marker);
    if (pos === -1) return { xml, tableEndPos: -1, found: false };

    const beforeMarker = xml.slice(0, pos);
    const wtMatch = beforeMarker.match(/<w:t(?:\s[^>]*)?>[^<]*$/);
    if (wtMatch) {
      const tStart = beforeMarker.length - wtMatch[0].length;
      const tOpenEnd = xml.indexOf('>', tStart);
      const tEnd = tOpenEnd === -1 ? -1 : xml.indexOf('</w:t>', tOpenEnd);
      if (tOpenEnd !== -1 && tEnd !== -1) {
        const tBody = xml.slice(tOpenEnd + 1, tEnd).split(marker).join('');
        xml = xml.slice(0, tOpenEnd + 1) + tBody + xml.slice(tEnd);
      } else {
        xml = xml.split(marker).join('');
      }
    } else {
      xml = xml.split(marker).join('');
    }

    const pEndTag = '</w:p>';
    const pEnd = xml.indexOf(pEndTag, pos);
    if (pEnd === -1) return { xml, tableEndPos: -1, found: true };

    const tableXml = buildSignatureTableXml(lines);
    if (!tableXml) return { xml, tableEndPos: -1, found: true };

    const insertPos = pEnd + pEndTag.length;
    const newXml = xml.slice(0, insertPos) + tableXml + xml.slice(insertPos);
    return { xml: newXml, tableEndPos: insertPos + tableXml.length, found: true };
  }

  /** Конец внешней таблицы с маркером tempOne (фототаблица шаблона). */
  function findPhotoTableEndPos(xml) {
    const match = xml.match(PHOTO_ROW_RE);
    if (!match) return -1;
    const rowStart = xml.indexOf(match[0]);
    if (rowStart === -1) return -1;
    const before = xml.slice(0, rowStart);
    let depth =
      (before.match(/<w:tbl[\s>]/g) || []).length -
      (before.match(/<\/w:tbl>/g) || []).length;
    if (depth <= 0) return -1;
    let pos = rowStart + match[0].length;
    while (depth > 0) {
      const close = xml.indexOf('</w:tbl>', pos);
      if (close === -1) return -1;
      depth -= 1;
      pos = close + '</w:tbl>'.length;
    }
    return pos;
  }

  function nextRelationshipIds(relsXML, count) {
    let maxNum = 0;
    for (const m of relsXML.matchAll(/Id="rId(\d+)"/g)) {
      maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return Array.from({ length: count }, (_, i) => `rId${maxNum + 1 + i}`);
  }

  /** Проверка document.xml перед упаковкой docx (как scripts/validate-docx-xml.mjs). */
  function validateDocumentXml(xml) {
    const issues = [];
    const WT_OPEN = /<w:t(?:\s|>|\/)/g;
    for (const m of xml.matchAll(WT_OPEN)) {
      const start = m.index;
      const openEnd = xml.indexOf('>', start);
      const end = xml.indexOf('</w:t>', openEnd);
      if (end === -1) continue;
      const body = xml.slice(openEnd + 1, end);
      if (
        body.includes('<w:drawing') ||
        body.includes('<w:tbl') ||
        body.includes('<w:p ') ||
        body.includes('<w:p>') ||
        body.includes('<w:r ')
      ) {
        issues.push('элементы внутри w:t');
        break;
      }
    }
    const tblOpen = (xml.match(/<w:tbl[\s>]/g) || []).length;
    const tblClose = (xml.match(/<\/w:tbl>/g) || []).length;
    if (tblOpen !== tblClose) {
      issues.push(`несбалансированные таблицы (${tblOpen}/${tblClose})`);
    }
    return issues;
  }

  function assertValidDocumentXml(xml) {
    const issues = validateDocumentXml(xml);
    if (issues.length) {
      throw new Error(
        'Ошибка структуры Word-документа. Пересоздайте акт. Детали: ' + issues.join('; ')
      );
    }
  }

  /** Подписи комиссии (PredVoice) и представителей (PedstavVoice) — по всем маркерам в шаблоне. */
  function applySignatureTables(xml, tplData, photoTableEnd = -1) {
    let result = xml;
    const commLines = tplData.predVoiceLines || [];
    const repLines = tplData.pedstavVoiceLines || [];

    const commission = replaceAllMarkersWithSignatureTable(result, 'PredVoice', commLines);
    result = commission.xml;

    const representatives = replaceAllMarkersWithSignatureTable(result, 'PedstavVoice', repLines);
    result = representatives.xml;

    if (repLines.length && !representatives.found && commission.tableEndPos > 0) {
      const repTableXml = buildSignatureTableXml(repLines);
      if (repTableXml) {
        return (
          result.slice(0, commission.tableEndPos) +
          repTableXml +
          result.slice(commission.tableEndPos)
        );
      }
    }

    if (commLines.length && !commission.found) {
      const endPos =
        photoTableEnd > 0 ? photoTableEnd : findPhotoTableEndPos(result);
      const commTableXml = buildSignatureTableXml(commLines);
      const repTableXml = buildSignatureTableXml(repLines);
      if (endPos > 0 && commTableXml) {
        const block = commTableXml + (repTableXml || '');
        return result.slice(0, endPos) + block + result.slice(endPos);
      }
    }

    return result;
  }

  function replacePredVoiceWithTable(xml, lines) {
    return replaceMarkerWithSignatureTable(xml, 'PredVoice', lines).xml;
  }

  /** Экранирует спецсимволы XML в значениях */
  function xmlEscape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Строка может содержать несколько ключей (ObjNum и ObjTitle) или
  // только название объекта. Каждую строку-образец размножаем один раз.
  function expandTableRows(xml, rowKeys, rows, markers) {
    // Более длинный ObjSubtitle2 должен совпасть раньше ObjSubtitle.
    const markerPattern = new RegExp([...markers].sort((a, b) => b.length - a.length).join('|'), 'g');
    return xml.replace(/<w:tr\b[^>]*>(?:(?!<w:tr\b)[\s\S])*?<\/w:tr>/g, (templateRow) => {
      if (!rowKeys.some((key) => templateRow.includes(key))) return templateRow;
      return rows.map((item) => templateRow.replace(markerPattern, (marker) => {
        const raw = String(item[marker] ?? '');
        return VIOLATION_TABLE_MULTILINE_MARKERS.has(marker)
          ? toWordMultilineTextXml(raw)
          : xmlEscape(raw);
      })).join('');
    });
  }

  function expandObjectAndWorkerTables(xml, data) {
    xml = expandTableRows(xml, ['ObjNum', 'ObjTitle'], data.objects,
      ['ObjNum', 'ObjTitle', 'ObjSubtitle', 'ObjSubtitle2']);
    return expandTableRows(xml, ['OrgNum'], data.workerOrgs,
      ['OrgNum', 'OrgName', 'OrgPbCount', 'OrgWorkersCount']);
  }

  const PHOTO_ROW_RE = /<w:tr[^>]*>(?:(?!<\/w:tr>)[\s\S])*?tempOne[\s\S]*?<\/w:tr>/;
  const TEMP_THREE_RUN_RE =
    /<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?tempThree(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/;

  function buildImageEmbedXml(relId, imageIndex) {
    return `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="2880000" cy="2880000"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${imageIndex}" name="Image${imageIndex}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="image${imageIndex}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2880000" cy="2880000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  function replaceTempThreeInRow(row, imageRunsXml) {
    if (TEMP_THREE_RUN_RE.test(row)) {
      return row.replace(TEMP_THREE_RUN_RE, imageRunsXml || '');
    }
    return row.split('tempThree').join(imageRunsXml || '');
  }

  function ensureImageContentTypes(zip) {
    const path = '[Content_Types].xml';
    let ct = zip.files[path]?.asText() || '';
    if (/Extension="jpe?g"/i.test(ct)) return;
    const insert =
      '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Default Extension="jpg" ContentType="image/jpeg"/>';
    if (ct.includes('<Default Extension="xml"')) {
      ct = ct.replace('<Default Extension="xml"', insert + '<Default Extension="xml"');
    } else {
      ct = ct.replace('</Types>', insert + '</Types>');
    }
    zip.file(path, ct);
  }

  /** Целевой размер готового акта с фото (байт). Оригиналы в IndexedDB не меняются. */
  const TARGET_ACT_MAX_BYTES = 8_000_000;
  const DOC_PHOTO_MIN_BYTES = 50_000;
  const DOC_PHOTO_MAX_BYTES = 200_000;

  function countViolationPhotos(violations) {
    return (violations || []).reduce((n, v) => n + (v.photo?.length || 0), 0);
  }

  /** Бюджет на одно фото в docx: делим оставшийся лимит на число снимков. */
  function computeDocPhotoByteBudget(violations, templateBytes) {
    const count = countViolationPhotos(violations);
    if (count <= 0) return DOC_PHOTO_MAX_BYTES;
    const tplSize = templateBytes?.byteLength ?? templateBytes?.length ?? 400_000;
    const overhead = Math.min(tplSize + 300_000, 1_800_000);
    const forPhotos = Math.max(500_000, TARGET_ACT_MAX_BYTES - overhead);
    const perPhoto = Math.floor(forPhotos / count);
    return Math.max(DOC_PHOTO_MIN_BYTES, Math.min(DOC_PHOTO_MAX_BYTES, perPhoto));
  }

  async function blobToJpegBytes(blob, maxDim, quality) {
    if (!blob || typeof document === 'undefined') return null;
    let bitmap;
    try {
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(blob);
      } else {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        bitmap = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = dataUrl;
        });
      }
      const srcW = bitmap.width || bitmap.naturalWidth || 1;
      const srcH = bitmap.height || bitmap.naturalHeight || 1;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0, w, h);
      if (typeof bitmap.close === 'function') bitmap.close();

      return new Promise((resolve) => {
        canvas.toBlob(
          (out) => {
            if (!out) return resolve(null);
            out.arrayBuffer()
              .then((buf) => resolve(new Uint8Array(buf)))
              .catch(() => resolve(null));
          },
          'image/jpeg',
          quality
        );
      });
    } catch {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      return null;
    }
  }

  /**
   * Сжатие только для фототаблицы docx. Оригиналы в PhotoStore / карточках нарушений не трогаем.
   */
  async function compressPhotoForDocx(dataUrl, maxBytes) {
    if (!dataUrl) return null;
    let blob;
    try {
      blob = await fetch(dataUrl).then((r) => r.blob());
    } catch {
      return null;
    }

    const dimSteps =
      maxBytes < 85_000
        ? [600, 500, 400]
        : maxBytes < 130_000
          ? [760, 640, 520]
          : [920, 780, 640];
    const qualities = [0.7, 0.56, 0.44, 0.34];

    let best = null;
    for (const maxDim of dimSteps) {
      for (const q of qualities) {
        const bytes = await blobToJpegBytes(blob, maxDim, q);
        if (!bytes?.length) continue;
        if (!best || bytes.length < best.length) best = bytes;
        if (bytes.length <= maxBytes) return bytes;
      }
    }
    return best;
  }

  async function loadPhotoJpegBytes(photoRef, maxBytes) {
    const dataUrl = await AktUtils.photoSrcAsync(photoRef);
    if (!dataUrl) return null;
    return compressPhotoForDocx(dataUrl, maxBytes);
  }

  /**
   * Фототаблица: tempOne — № п/п (порядок строк в таблице), tempTwo — № пункта по акту (PoradNum),
   * tempThree — JPEG.
   */
  async function processPhotoTable(xml, zip, violations, templateBytes) {
    const match = xml.match(PHOTO_ROW_RE);
    if (!match) return { xml, photoTableEnd: -1 };

    const photoTableEndBefore = findPhotoTableEndPos(xml);
    const photoRowTemplate = match[0];
    const photoByteBudget = computeDocPhotoByteBudget(violations, templateBytes);
    let allPhotoRows = '';
    const pendingImages = [];
    let rowIndex = 0;

    for (let i = 0; i < (violations || []).length; i++) {
      const violation = violations[i];
      if (!violation.photo?.length) continue;
      rowIndex += 1;
      const poradNum = i + 1;
      let row = photoRowTemplate;
      row = row.split('tempOne').join(`${rowIndex}.`);
      row = row.split('tempTwo').join(`${poradNum}.`);

      let imageXMLSnippets = '';
      for (const photoRef of violation.photo) {
        const bytes = await loadPhotoJpegBytes(photoRef, photoByteBudget);
        if (!bytes?.length) continue;
        pendingImages.push({ bytes });
        const imageIndex = pendingImages.length;
        imageXMLSnippets += buildImageEmbedXml(`__REL_${imageIndex}__`, imageIndex);
      }

      row = replaceTempThreeInRow(row, imageXMLSnippets);
      allPhotoRows += row;
    }

    const relsPath = 'word/_rels/document.xml.rels';
    let relsXML = zip.files[relsPath]?.asText() || '';
    const relIds = nextRelationshipIds(relsXML, pendingImages.length);

    pendingImages.forEach((item, i) => {
      const relId = relIds[i];
      const imageName = `image_gen_${i + 1}.jpg`;
      item.relId = relId;
      item.imageName = imageName;
      zip.file(`word/media/${imageName}`, item.bytes);
    });

    allPhotoRows = allPhotoRows.replace(/__REL_(\d+)__/g, (_, n) => {
      const item = pendingImages[parseInt(n, 10) - 1];
      return item?.relId || '';
    });

    xml = xml.replace(PHOTO_ROW_RE, () => allPhotoRows);
    const photoTableEnd = photoTableEndBefore > 0
      ? photoTableEndBefore + allPhotoRows.length - photoRowTemplate.length
      : -1;

    if (relsXML && pendingImages.length) {
      const relsSnippets = pendingImages
        .map(
          (item) =>
            `<Relationship Id="${item.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${item.imageName}"/>`
        )
        .join('');
      relsXML = relsXML.replace('</Relationships>', relsSnippets + '</Relationships>');
      zip.file(relsPath, relsXML);
      ensureImageContentTypes(zip);
    }

    return { xml, photoTableEnd };
  }

  /** Заменяет скалярный маркер; Pedstav не затрагивает PedstavVoice. */
  function replaceScalarMarker(xml, key, val) {
    if (key === 'Pedstav') {
      return xml.replace(/Pedstav(?!Voice)/g, val);
    }
    return xml.split(key).join(val);
  }

  const MULTILINE_SCALAR_KEYS = new Set([
    'PredVoice',
    'PedstavVoice',
    'Conclusion',
    'RemarksRMM',
    'ddescrVi',
    'ddescpitVi',
  ]);

  /** Заменяет скалярные маркеры в XML их значениями */
  function replaceScalarMarkers(xml, data, markerKeys) {
    let result = xml;
    for (const key of markerKeys) {
      const val = MULTILINE_SCALAR_KEYS.has(key)
        ? toWordMultilineTextXml(data[key] || '')
        : xmlEscape(String(data[key] || ''));
      result = replaceScalarMarker(result, key, val);
    }
    return result;
  }

  const SPRAVKA_TEMPLATE_KEY = 'spravkaTemplate';
  const SPRAVKA_DEFAULT_TEMPLATE = './assets/defaults/Шаблон_справки_ПБ.docx';

  async function loadSpravkaTemplateBlob(catalogOverride) {
    const catalog = catalogOverride || (await GazpromStore.get());
    const b64 = catalog?.[SPRAVKA_TEMPLATE_KEY];
    if (b64) {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    const res = await fetch(SPRAVKA_DEFAULT_TEMPLATE, { cache: 'no-store' });
    if (!res.ok) throw new Error('Шаблон справки не найден. Положите Шаблон_справки_ПБ.docx в assets/defaults/');
    return new Uint8Array(await res.arrayBuffer());
  }

  async function generateFromSpravka(spravka, catalogOverride) {
    await ensureLibs();
    const catalog = catalogOverride || (await GazpromStore.get());
    const templateBytes = await loadSpravkaTemplateBlob(catalog);
    const zip = new PizZip(templateBytes);
    let xml = zip.files['word/document.xml']?.asText() || '';
    const tplData = buildSpravkaTemplateData(spravka, catalog);

    // Памятка входит в стандартный шаблон для редактирования, но не в готовую справку.
    if (!catalog?.[SPRAVKA_TEMPLATE_KEY] || catalog.spravkaTemplateSource === 'builtin') {
      const guide = xml.indexOf('ПАМЯТКА ПО МАРКЕРАМ ШАБЛОНА СПРАВКИ');
      const pageBreak = xml.lastIndexOf('<w:p><w:r><w:br w:type="page"/></w:r></w:p>', guide);
      const section = xml.indexOf('<w:sectPr', guide);
      if (guide >= 0 && pageBreak >= 0 && section > guide) {
        xml = xml.slice(0, pageBreak) + xml.slice(section);
      }
    }
    xml = expandObjectAndWorkerTables(xml, tplData);
    xml = expandTableRows(xml, ['PoradNum'], tplData.violations, ['PoradNum', 'ddescrVi', 'ddescpitVi']);
    xml = replaceScalarMarkers(xml, tplData, [
      'DateReview', 'NameObject', 'ObjectsTitles', 'SubcontractorsList',
      'RemarksRMM', 'Conclusion', 'OrgPbTotal', 'OrgWorkersTotal',
      'ddescrVi', 'ddescpitVi',
    ]);

    assertValidDocumentXml(xml);
    zip.file('word/document.xml', xml);
    const blob = zip.generate({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const fileName = `Справка_ПБ_${AktUtils.toDateInputValue(spravka.date)}.docx`;
    downloadBlob(blob, fileName);
    GazpromToast.success('Справка сформирована — открывается в Word');
  }

  // Метка связывает текст с нарушением даже при одинаковых формулировках.
  // После подстановки шаблона заменяем её форматированием Word.
  function markAttentionFields(rows, violations) {
    if (!violations?.some(v => v.requiresAttention)) return null;
    const tag = '\uE000' + Math.random().toString(36).slice(2) + '\uE001';
    rows.forEach((row, i) => {
      if (!violations[i].requiresAttention) return;
      for (const key of Object.keys(row)) {
        if (!row[key]) continue;
        // Имена полей шаблона удаляются при очистке XML. В метке храним только тип текста.
        const kind = ['ddescrVi', 'ddescpitVi', 'title'].includes(key) ? 'title' : 'field';
        const prefix = tag + i + ':' + kind + ':';
        row[key] = String(row[key]).replace(/[^\r\n]+/g, line => prefix + line + tag);
      }
    });
    return tag;
  }

  function addWordComments(zip, comments) {
    const relPath = 'word/_rels/document.xml.rels';
    const typesPath = '[Content_Types].xml';
    const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';
    const rels = zip.file(relPath).asText();
    if (!rels.includes(ns)) {
      let id = 1;
      while (rels.includes('rId' + id + '"')) id++;
      const rel = `<Relationship Id="rId${id}" Type="${ns}" Target="comments.xml"/>`;
      zip.file(relPath, rels.replace('</Relationships>', rel + '</Relationships>'));
    }
    const types = zip.file(typesPath).asText();
    if (!types.includes('/word/comments.xml')) {
      const entry = '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>';
      zip.file(typesPath, types.replace('</Types>', entry + '</Types>'));
    }
    const nodes = comments.map(({ id, text }) =>
      `<w:comment w:id="${id}" w:author="АПК"><w:p><w:r><w:t xml:space="preserve">${toWordMultilineTextXml(text)}</w:t></w:r></w:p></w:comment>`
    ).join('');
    const original = zip.file('word/comments.xml')?.asText() ||
      '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:comments>';
    zip.file('word/comments.xml', original.replace(/(<w:comments\b[^>]*)\/>/, '$1></w:comments>')
      .replace('</w:comments>', () => nodes + '</w:comments>'));
  }

  function colorAttentionRuns(xml, tag, zip, violations) {
    if (!tag) return xml;
    const red = '<w:color w:val="FF0000"/>';
    const pending = new Map();
    const comments = [];
    let nextId = 0;
    violations.forEach((v, i) => {
      const text = v.attentionComment?.trim();
      if (!v.requiresAttention || !text) return;
      // Предпочитаем формулировку, а если её нет в шаблоне — первое поле строки.
      const prefix = tag + i + ':';
      const key = xml.includes(prefix + 'title:') ? 'title' : null;
      pending.set(i, { text, key });
    });
    if (pending.size) {
      const existing = zip.file('word/comments.xml')?.asText() || '';
      for (const match of existing.matchAll(/w:id=["'](\d+)["']/g)) {
        nextId = Math.max(nextId, Number(match[1]) + 1);
      }
    }
    const result = xml.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, run => {
      if (!run.includes(tag)) return run;
      const start = run.match(/^<w:r\b[^>]*>/)[0];
      const props = run.match(/<w:rPr\b[^>]*\/>|<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/)?.[0] || '';
      const colored = props.includes('</w:rPr>')
        ? props.replace(/<w:color\b[^>]*\/>/g, '').replace('</w:rPr>', red + '</w:rPr>')
        : '<w:rPr>' + red + '</w:rPr>';
      // В одном фрагменте Word могут соседствовать несколько нарушений.
      const content = run.slice(start.length, -6).replace(props, '');
      const pieces = [];
      let plain = '';
      for (const part of content.split(/(<w:t\b[^>]*>[\s\S]*?<\/w:t>)/g)) {
        if (!part.includes(tag)) {
          plain += part;
          continue;
        }
        const text = part.slice(part.indexOf('>') + 1, -6);
        text.split(tag).forEach((value, i) => {
          if (!value) return;
          const marker = i % 2 ? value.match(/^(\d+):(\w+):/) : null;
          const index = marker ? Number(marker[1]) : -1;
          const node = '<w:t xml:space="preserve">' + value.slice(marker?.[0].length || 0) + '</w:t>';
          if (i % 2 === 0) {
            plain += node;
            return;
          }
          if (plain) pieces.push(start + props + plain + '</w:r>');
          plain = '';
          const runXml = start + colored + node + '</w:r>';
          const comment = pending.get(index);
          if (!comment || (comment.key && comment.key !== marker[2])) {
            pieces.push(runXml);
            return;
          }
          pending.delete(index);
          const id = nextId++;
          comments.push({ id, text: comment.text });
          pieces.push(`<w:commentRangeStart w:id="${id}"/>${runXml}<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`);
        });
      }
      if (plain) pieces.push(start + props + plain + '</w:r>');
      return pieces.join('');
    });
    if (comments.length) addWordComments(zip, comments);
    return result;
  }

  // Word копирует язык маркера в каждую строку таблицы, даже если стиль документа русский.
  function setAktProofingLanguage(zip) {
    const parser = new window.DOMParser();
    const serializer = new window.XMLSerializer();
    for (const path of Object.keys(zip.files)) {
      if (!/^word\/(document|styles|stylesWithEffects|settings|comments|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(path)) continue;
      const doc = parser.parseFromString(zip.file(path).asText(), 'application/xml');
      const root = doc.documentElement;
      const ns = root.lookupNamespaceURI('w');
      if (!ns) continue;
      const elements = name => Array.from(doc.getElementsByTagNameNS(ns, name));
      function child(parent, name, first = false) {
        const existing = Array.from(parent.childNodes).find(n => n.namespaceURI === ns && n.localName === name);
        if (existing) return existing;
        const el = doc.createElementNS(ns, 'w:' + name);
        parent.insertBefore(el, first ? parent.firstChild : null);
        return el;
      }
      if (root.localName === 'styles') {
        const defaults = child(root, 'docDefaults', true);
        child(child(child(defaults, 'rPrDefault', true), 'rPr'), 'lang');
      }
      for (const text of elements('t')) {
        const run = text.parentNode;
        if (run.localName === 'r') child(child(run, 'rPr', true), 'lang');
      }
      for (const lang of elements('lang')) lang.setAttributeNS(ns, 'w:val', 'ru-RU');
      // Убираем сохранённые результаты проверки шаблона, чтобы Word проверил новый текст.
      for (const el of [...elements('proofErr'), ...elements('proofState')]) el.parentNode.removeChild(el);
      zip.file(path, serializer.serializeToString(doc));
    }
  }

  async function generateFromAkt(akt, catalogOverride) {
    await ensureLibs();

    const templateBytes = await loadTemplateBlob(catalogOverride);
    if (!templateBytes) {
      throw new Error('Загрузите шаблон Word (.docx) в Настройках → Шаблон акта');
    }

    const zip = new PizZip(templateBytes);
    let xml = zip.files['word/document.xml']?.asText() || '';

    const hasCurlyTokens = /\{[a-zA-Z]/.test(xml);

    const catalog = catalogOverride || (await GazpromStore.get());
    const tplData = buildTemplateData(akt, catalog);
    const attentionTag = markAttentionFields(tplData.violations, akt.violations);
    let blob;

    if (hasCurlyTokens) {
      // Шаблон использует {placeholder} — docxtemplater
      await loadScript(DOCX_LOCAL, () => Boolean(window.docxtemplater || window.Docxtemplater));
      const DocxTemplate = window.docxtemplater || window.Docxtemplater;
      if (!DocxTemplate) throw new Error('Библиотека docxtemplater не загружена');
      const doc = new DocxTemplate(zip, { paragraphLoop: true, linebreaks: true });
      doc.render(tplData);
      const outZip = doc.getZip();
      let xmlOut = outZip.files['word/document.xml']?.asText() || '';
      const photoResult = await processPhotoTable(xmlOut, outZip, akt.violations || [], templateBytes);
      xmlOut = applySignatureTables(photoResult.xml, tplData, photoResult.photoTableEnd);
      xmlOut = colorAttentionRuns(xmlOut, attentionTag, outZip, akt.violations);
      assertValidDocumentXml(xmlOut);
      outZip.file('word/document.xml', xmlOut);
      setAktProofingLanguage(outZip);
      blob = outZip.generate({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    } else {
      // Шаблон использует plain-text маркеры — прямая XML-замена
      // 1. Таблицы справки: объекты, работники
      xml = expandObjectAndWorkerTables(xml, tplData);

      // 2. Строки таблицы нарушений (ddescpitVi — вариант из старых шаблонов).
      xml = expandTableRows(xml, ['PoradNum'], tplData.violations,
        ['PoradNum', 'TitleViolatation', 'ddescrVi', 'ddescpitVi', 'urlDoc', 'formula']);

      // 3. Фототаблица (tempOne / tempTwo / tempThree)
      const photoResult = await processPhotoTable(xml, zip, akt.violations || [], templateBytes);
      xml = photoResult.xml;

      // 4. Подписи комиссии и представителей
      xml = applySignatureTables(xml, tplData, photoResult.photoTableEnd);

      // 5. Заменяем скалярные маркеры
      xml = replaceScalarMarkers(xml, tplData, [
        'Number', 'DateReview', 'NameObject', 'ReviewObject',
        'Comission', 'Pedstav', 'Conclusion',
        'ustranenDate', 'predostavlenDate',
        'UtverzderDate', 'utverzderDate',
        'ObjectsTitles', 'SubcontractorsList', 'RemarksRMM',
        'OrgPbTotal', 'OrgWorkersTotal',
        'ddescrVi', 'ddescpitVi',  // FIX 4: чистим если остались вне таблицы
      ]);

      xml = colorAttentionRuns(xml, attentionTag, zip, akt.violations);
      assertValidDocumentXml(xml);
      zip.file('word/document.xml', xml);
      setAktProofingLanguage(zip);
      blob = zip.generate({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    }

    // Скачиваем файл — автоматически открывается в Word на Mac/Windows
    const fileName = `Акт_${akt.number}_${AktUtils.toDateInputValue(akt.date)}.docx`;
    downloadBlob(blob, fileName);
    GazpromToast.success(`Акт № ${akt.number} сформирован — открывается в Word`);
  }

  function hasTemplate() {
    return GazpromStore.get().then((c) => {
      const key = TEMPLATE_KEY;
      return Boolean(c?.[key] || c?.wordTemplate || c?.wordTemplateOffloaded);
    });
  }

  async function getTemplateName() {
    const c = await GazpromStore.get();
    return c?.wordTemplateName || null;
  }

  async function getSpravkaTemplateName() {
    const c = await GazpromStore.get();
    return c?.spravkaTemplateName || null;
  }

  function hasSpravkaTemplate(catalog) {
    const key = SPRAVKA_TEMPLATE_KEY;
    return Boolean(
      catalog?.[key]
      || catalog?.spravkaTemplateOffloaded
      || catalog?.spravkaTemplateSource === 'builtin'
      || catalog?.activeSpravkaTemplatePresetId
    );
  }

  /* ——— Мастер шаблонов: модель → OOXML ——— */

  const BUILDER_DEFAULT_FONT = 'Times New Roman';
  const BUILDER_DEFAULT_SIZE = 12;

  function builderUid() {
    return `b_${Math.random().toString(36).slice(2, 11)}`;
  }

  function builderTextRun(text, opts = {}) {
    return {
      kind: 'text',
      text: String(text ?? ''),
      font: opts.font || BUILDER_DEFAULT_FONT,
      sizePt: opts.sizePt || BUILDER_DEFAULT_SIZE,
      bold: Boolean(opts.bold),
    };
  }

  function builderMarkerRun(key) {
    return { kind: 'marker', key: String(key) };
  }

  function builderParagraph(runs, align = 'left') {
    const list = Array.isArray(runs) && runs.length ? runs : [builderTextRun('')];
    return { type: 'paragraph', id: builderUid(), align, runs: list };
  }

  function builderTableRow(cells) {
    return cells.map((cell) => {
      if (Array.isArray(cell)) return { runs: cell };
      if (cell?.kind === 'text' || cell?.kind === 'marker') return { runs: [cell] };
      return { runs: [builderTextRun(cell)] };
    });
  }

  function builderTable(rows) {
    return { type: 'table', id: builderUid(), rows: rows.map((cells) => builderTableRow(cells)) };
  }

  const AKT_STRUCTURE_PRESETS = [
    {
      id: 'akt-text',
      title: 'Только текст',
      description: 'Заголовок и поля акта без таблиц',
      previewHtml:
        '<div class="tb-preview-page"><strong>АКТ № Номер акта</strong><p>Дата: <mark>Дата проверки</mark></p><p>Объект: <mark>Объект проверки</mark></p><p>Выводы: <mark>Выводы комиссии</mark></p></div>',
    },
    {
      id: 'akt-violations',
      title: 'Таблица нарушений',
      description: 'Текст + таблица с маркерами нарушений',
      previewHtml:
        '<div class="tb-preview-page"><strong>АКТ</strong><table class="tb-preview-table"><tr><th>№</th><th>Место</th><th>Текст</th></tr><tr><td><mark>№ п/п</mark></td><td><mark>Место нарушения</mark></td><td><mark>Формулировка</mark></td></tr></table></div>',
    },
    {
      id: 'akt-violations-photo',
      title: 'Нарушения и фото',
      description: 'Таблица нарушений и фототаблица',
      previewHtml:
        '<div class="tb-preview-page"><table class="tb-preview-table"><tr><th>№</th><th>Формулировка</th></tr><tr><td><mark>№ п/п</mark></td><td><mark>Формулировка</mark></td></tr></table><table class="tb-preview-table tb-preview-table--photo"><tr><th>№</th><th>Пункт</th><th>Фото</th></tr><tr><td><mark>№ фото п/п</mark></td><td><mark>№ пункта акта</mark></td><td><mark>Фото</mark></td></tr></table></div>',
    },
    {
      id: 'akt-signatures',
      title: 'С подписями',
      description: 'Полный акт с таблицей нарушений и блоками подписей',
      previewHtml:
        '<div class="tb-preview-page"><strong>АКТ</strong><table class="tb-preview-table"><tr><td><mark>№ п/п</mark></td><td><mark>Формулировка</mark></td></tr></table><p>Подписи: <mark>Подписи комиссии</mark></p><p><mark>Подписи представителей</mark></p></div>',
    },
  ];

  const SPRAVKA_STRUCTURE_PRESETS = [
    {
      id: 'spravka-text',
      title: 'Только текст',
      description: 'Заголовок и поля справки',
      previewHtml:
        '<div class="tb-preview-page"><strong>СПРАВКА ПБ</strong><p>Дата: <mark>Дата справки</mark></p><p>Объекты: <mark>Объекты строительства</mark></p><p><mark>Замечания по РММ</mark></p></div>',
    },
    {
      id: 'spravka-objects',
      title: 'Таблица объектов',
      description: 'Текст + таблица объектов строительства',
      previewHtml:
        '<div class="tb-preview-page"><table class="tb-preview-table"><tr><th>№</th><th>Объект</th></tr><tr><td><mark>№ п/п</mark></td><td><mark>Название объекта</mark></td></tr></table></div>',
    },
    {
      id: 'spravka-workers',
      title: 'Таблица работников',
      description: 'Текст + таблица организаций и численности',
      previewHtml:
        '<div class="tb-preview-page"><table class="tb-preview-table"><tr><th>№</th><th>Орг.</th><th>ПБ</th></tr><tr><td><mark>№ п/п</mark></td><td><mark>Организация</mark></td><td><mark>Специалисты ПБ</mark></td></tr></table><p>Итого: <mark>Итого специалистов ПБ</mark></p></div>',
    },
    {
      id: 'spravka-violations',
      title: 'Таблица нарушений',
      description: 'Текст + таблица нарушений',
      previewHtml:
        '<div class="tb-preview-page"><table class="tb-preview-table"><tr><th>№</th><th>Формулировка</th></tr><tr><td><mark>№ п/п</mark></td><td><mark>Формулировка</mark></td></tr></table></div>',
    },
    {
      id: 'spravka-full',
      title: 'Полный набор',
      description: 'Все таблицы: объекты, работники, нарушения',
      previewHtml:
        '<div class="tb-preview-page"><table class="tb-preview-table"><tr><td><mark>№ п/п</mark></td><td><mark>Название объекта</mark></td></tr></table><table class="tb-preview-table"><tr><td><mark>№ п/п</mark></td><td><mark>Организация</mark></td></tr></table><table class="tb-preview-table"><tr><td><mark>№ п/п</mark></td><td><mark>Формулировка</mark></td></tr></table></div>',
    },
  ];

  function getBuilderStructurePresets(templateType) {
    return templateType === 'spravka'
      ? SPRAVKA_STRUCTURE_PRESETS.map((p) => ({ ...p }))
      : AKT_STRUCTURE_PRESETS.map((p) => ({ ...p }));
  }

  function buildAktBlocksForStructure(structureId) {
    const t = builderTextRun;
    const m = builderMarkerRun;
    const blocks = [
      builderParagraph([t('АКТ ПРОВЕРКИ № ', { bold: true }), m('Number')], 'center'),
      builderParagraph([]),
      builderParagraph([t('Дата проверки: '), m('DateReview')]),
      builderParagraph([t('Организация: '), m('ReviewObject')]),
      builderParagraph([t('Объект проверки: '), m('NameObject')]),
      builderParagraph([t('Комиссия: '), m('Comission')]),
      builderParagraph([t('Представители: '), m('Pedstav')]),
      builderParagraph([]),
      builderParagraph([t('Выводы комиссии:', { bold: true })]),
      builderParagraph([m('Conclusion')]),
    ];

    if (structureId === 'akt-violations' || structureId === 'akt-violations-photo' || structureId === 'akt-signatures') {
      blocks.push(
        builderParagraph([]),
        builderParagraph([t('Нарушения (таблица — одна строка с маркерами):', { bold: true })]),
        builderTable([
          [t('№', { bold: true }), t('Место', { bold: true }), t('Формулировка', { bold: true }), t('Документ', { bold: true }), t('Из правил', { bold: true })],
          [m('PoradNum'), m('TitleViolatation'), m('ddescrVi'), m('urlDoc'), m('formula')],
        ])
      );
    }

    if (structureId === 'akt-violations-photo') {
      blocks.push(
        builderParagraph([]),
        builderParagraph([t('Фототаблица (одна строка-образец):', { bold: true })]),
        builderTable([
          [t('№ фото', { bold: true }), t('№ пункта', { bold: true }), t('Фото', { bold: true })],
          [m('tempOne'), m('tempTwo'), m('tempThree')],
        ])
      );
    }

    if (structureId === 'akt-signatures') {
      blocks.push(
        builderParagraph([]),
        builderParagraph([t('Подписи комиссии:', { bold: true })]),
        builderParagraph([m('PredVoice')]),
        builderParagraph([]),
        builderParagraph([t('Подписи представителей:', { bold: true })]),
        builderParagraph([m('PedstavVoice')]),
        builderParagraph([]),
        builderParagraph([t('Срок устранения: '), m('ustranenDate')]),
        builderParagraph([t('Срок предоставления: '), m('predostavlenDate')]),
        builderParagraph([t('Дата утверждения: '), m('UtverzderDate')])
      );
    }

    return blocks;
  }

  function buildSpravkaBlocksForStructure(structureId) {
    const t = builderTextRun;
    const m = builderMarkerRun;
    const blocks = [
      builderParagraph([t('СПРАВКА О СОСТОЯНИИ ПРОИЗВОДСТВЕННОЙ БЕЗОПАСНОСТИ', { bold: true })], 'center'),
      builderParagraph([]),
      builderParagraph([t('Дата: '), m('DateReview')]),
      builderParagraph([t('Объекты: '), m('ObjectsTitles')]),
      builderParagraph([t('Субподрядчики: '), m('SubcontractorsList')]),
    ];

    const withObjects = ['spravka-objects', 'spravka-full'].includes(structureId);
    const withWorkers = ['spravka-workers', 'spravka-full'].includes(structureId);
    const withViolations = ['spravka-violations', 'spravka-full'].includes(structureId);

    if (withObjects) {
      blocks.push(
        builderParagraph([]),
        builderParagraph([t('Объекты (таблица — одна строка с маркерами):', { bold: true })]),
        builderTable([
          [t('№', { bold: true }), t('Объект', { bold: true }), t('Код / адрес', { bold: true }), t('Генподрядчик', { bold: true })],
          [m('ObjNum'), m('ObjTitle'), m('ObjSubtitle'), m('ObjSubtitle2')],
        ])
      );
    }

    if (withWorkers) {
      blocks.push(
        builderParagraph([]),
        builderParagraph([t('Работники (таблица — одна строка с маркерами):', { bold: true })]),
        builderTable([
          [t('№', { bold: true }), t('Организация', { bold: true }), t('Спец. ПБ', { bold: true }), t('Работники', { bold: true })],
          [m('OrgNum'), m('OrgName'), m('OrgPbCount'), m('OrgWorkersCount')],
        ]),
        builderParagraph([t('Итого спец. ПБ: '), m('OrgPbTotal')]),
        builderParagraph([t('Итого работников: '), m('OrgWorkersTotal')])
      );
    }

    if (withViolations) {
      blocks.push(
        builderParagraph([]),
        builderParagraph([t('Нарушения (таблица — одна строка с маркерами):', { bold: true })]),
        builderTable([
          [t('№', { bold: true }), t('Формулировка', { bold: true })],
          [m('PoradNum'), m('ddescrVi')],
        ])
      );
    }

    blocks.push(
      builderParagraph([]),
      builderParagraph([t('Замечания по РММ:', { bold: true })]),
      builderParagraph([m('RemarksRMM')]),
      builderParagraph([]),
      builderParagraph([t('Компенсирующие мероприятия:', { bold: true })]),
      builderParagraph([m('Conclusion')])
    );

    return blocks;
  }

  function buildInitialBuilderModel(templateType, structureId) {
    const type = templateType === 'spravka' ? 'spravka' : 'akt';
    const blocks =
      type === 'spravka'
        ? buildSpravkaBlocksForStructure(structureId || 'spravka-text')
        : buildAktBlocksForStructure(structureId || 'akt-text');
    return {
      templateType: type,
      structureId: structureId || (type === 'spravka' ? 'spravka-text' : 'akt-text'),
      blocks: blocks.map((b) => ({
        ...b,
        id: b.id || builderUid(),
        runs: b.runs ? b.runs.map((r) => ({ ...r })) : undefined,
        rows: b.rows
          ? b.rows.map((row) => row.map((cell) => ({ runs: cell.runs.map((r) => ({ ...r })) })))
          : undefined,
      })),
    };
  }

  function wRunFromBuilderRun(run) {
    if (!run) return '';
    if (run.kind === 'marker') {
      return `<w:r><w:t xml:space="preserve">${xmlEscape(run.key)}</w:t></w:r>`;
    }
    const rPrParts = [];
    if (run.bold) rPrParts.push('<w:b/>');
    if (run.font) {
      const f = xmlEscape(run.font);
      rPrParts.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`);
    }
    if (run.sizePt) rPrParts.push(`<w:sz w:val="${Math.round(Number(run.sizePt) * 2)}"/>`);
    const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
    const text = xmlEscape(String(run.text ?? ''));
    return `<w:r>${rPr}<w:t xml:space="preserve">${text}</w:t></w:r>`;
  }

  function wParagraphFromBuilderBlock(block) {
    const alignTag = {
      center: '<w:jc w:val="center"/>',
      right: '<w:jc w:val="right"/>',
      both: '<w:jc w:val="both"/>',
    }[block.align];
    const pPr = alignTag ? `<w:pPr>${alignTag}</w:pPr>` : '';
    const runs = (block.runs || []).map(wRunFromBuilderRun).join('');
    const body = runs || '<w:r><w:t xml:space="preserve"></w:t></w:r>';
    return `<w:p>${pPr}${body}</w:p>`;
  }

  function wTableCellFromBuilderCell(cell) {
    const runs = (cell?.runs || []).map(wRunFromBuilderRun).join('');
    const inner = runs
      ? `<w:p>${runs}</w:p>`
      : '<w:p><w:r><w:t xml:space="preserve"></w:t></w:r></w:p>';
    return `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${inner}</w:tc>`;
  }

  function wTableFromBuilderBlock(block) {
    const rows = (block.rows || []).map(
      (row) => `<w:tr>${row.map((cell) => wTableCellFromBuilderCell(cell)).join('')}</w:tr>`
    );
    return wTable(rows);
  }

  function buildDocumentXmlFromBuilderModel(model) {
    const blocks = model?.blocks || [];
    const bodyParts = blocks.map((block) => {
      if (block.type === 'table') return wTableFromBuilderBlock(block);
      return wParagraphFromBuilderBlock(block);
    });
    bodyParts.push(
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>'
    );
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyParts.join('')}</w:body>
</w:document>`;
    assertValidDocumentXml(xml);
    return xml;
  }

  function countMarkersInBuilderModel(model) {
    let count = 0;
    (model?.blocks || []).forEach((block) => {
      if (block.type === 'paragraph') {
        (block.runs || []).forEach((r) => {
          if (r.kind === 'marker') count += 1;
        });
      } else if (block.type === 'table') {
        (block.rows || []).forEach((row) => {
          row.forEach((cell) => {
            (cell.runs || []).forEach((r) => {
              if (r.kind === 'marker') count += 1;
            });
          });
        });
      }
    });
    return count;
  }

  async function buildDocxBlobFromBuilderModel(model) {
    await ensurePizZip();
    const zip =
      model?.templateType === 'spravka' ? buildBlankSpravkaTemplateZip() : buildBlankTemplateZip();
    const xml = buildDocumentXmlFromBuilderModel(model);
    zip.file('word/document.xml', xml);
    const title =
      model?.templateType === 'spravka' ? 'Шаблон справки по ПБ' : 'Шаблон акта';
    const now = new Date().toISOString();
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xmlEscape(title)}</dc:title>
  <dc:creator>Gazprom Web</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
</cp:coreProperties>`
    );
    return zip.generate({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }

  return {
    saveTemplate,
    generateFromAkt,
    generateFromSpravka,
    hasTemplate,
    getTemplateName,
    buildTemplateData,
    buildSpravkaTemplateData,
    toWordMultilineTextXml,
    getMarkerGuide,
    getSpravkaMarkerGuide,
    getMarkerLabelMap,
    getMarkerLabel,
    downloadBlankTemplate,
    downloadBlankSpravkaTemplate,
    downloadRegistryAnalyticsDocx,
    buildRegistryAnalyticsDocumentXml,
    openDocxBlob,
    toAsciiDocxFileName,
    BLANK_TEMPLATE_FILENAME,
    BLANK_SPRAVKA_TEMPLATE_FILENAME,
    TEMPLATE_KEY,
    SPRAVKA_TEMPLATE_KEY,
    SPRAVKA_DEFAULT_TEMPLATE,
    hasSpravkaTemplate,
    getSpravkaTemplateName,
    getBuilderStructurePresets,
    buildInitialBuilderModel,
    buildDocumentXmlFromBuilderModel,
    buildDocxBlobFromBuilderModel,
    countMarkersInBuilderModel,
    builderTextRun,
    builderMarkerRun,
    builderParagraph,
    builderTable,
    BUILDER_DEFAULT_FONT,
    BUILDER_DEFAULT_SIZE,
  };
})();

if (typeof window !== 'undefined') {
  window.DocGenerator = DocGenerator;
}
