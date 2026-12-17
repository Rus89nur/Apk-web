/**
 * ViolationSearch — умный поиск по реестру и нарушениям акта.
 *
 * filterRegistry / filterActViolations — строгий поиск:
 * - нормализация (регистр, ё→е, пунктуация, тире, пробелы);
 * - кавычки "..." / «...» — точная фраза;
 * - несколько слов — логика И (каждый токен должен встретиться);
 * - короткие токены (1–2 символа) — только точное вхождение, без префиксов;
 * - ранжирование: формулировка > номер > вид > прочие поля.
 *
 * suggestRegistry / placesMatch / mapPhotoHints — мягкий подбор модалки нарушения.
 */
const ViolationSearch = (() => {
  const MIN_PREFIX_LEN = 3;
  const MAX_RESULTS = 200;
  const LEADER_SCORE_RATIO = 1.35;
  const PLACE_BONUS = 30;
  const DESCRIPTION_ALL_TOKENS_BONUS = 32;
  const PHOTO_HINT_MIN_ITEM = 0.25;
  const PHOTO_HINT_MIN_TOP = 0.35;

  const STOP_WORDS = new Set([
    'в', 'во', 'на', 'по', 'с', 'со', 'к', 'ко', 'о', 'об', 'у', 'от', 'из',
    'для', 'при', 'до', 'за', 'а', 'и', 'или', 'это', 'как', 'же', 'бы', 'ли', 'то', 'что', 'где',
  ]);
  /** Не участвует в подсчёте «полного» совпадения — иначе «не» встречается почти в каждой формулировке. */
  const SUGGEST_WEAK_TOKENS = new Set(['не']);

  const ABSENCE_QUERY = new Set(['нет', 'отсутствует', 'отсутствуют', 'отсутствие', 'нету', 'без']);
  const LABOR_SAFETY = /(^|[^А-Яа-яЁё])ОТ(?![А-Яа-яЁё])/;

  const STEM_ENDINGS = [
    'иями', 'ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими',
    'ах', 'ях', 'ов', 'ев', 'ом', 'ем', 'ам', 'ям', 'им', 'ым', 'ей', 'ия', 'ии', 'ию',
    'ой', 'ый', 'ий', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ых', 'их', 'ую', 'юю',
    'а', 'я', 'ы', 'и', 'у', 'ю', 'е', 'о', 'ь',
  ];

  const SYNONYM_GROUPS = [
    ['каска', 'шлем'],
    ['работник', 'рабочий', 'персонал'],
    ['осмотр', 'осматривать', 'осматривают', 'проверка', 'проверяли', 'проверили'],
    ['неисправный', 'неисправен', 'сломанный', 'сломан', 'сломался', 'сломалась', 'разбитый', 'поломка'],
    ['повреждение', 'поврежденный', 'поврежден', 'порван'],
    ['просрочен', 'просроченный', 'истек', 'истекший'],
    ['пломба', 'опломбировано', 'опломбирован', 'опломбирование'],
    ['заблокирован', 'закрыт', 'заперт'],
    ['машина', 'автомобиль', 'авто', 'автотранспортный'],
    ['привязь', 'страховка'],
    ['колпак', 'плафон', 'рассеиватель'],
    ['скрутка', 'скручен', 'скрутили', 'скрутить'],
    ['предмет', 'вещь', 'вещи'],
    ['комплект', 'укомплектован', 'укомплектованность'],
    ['перезаряд', 'перезарядк', 'перезарядка', 'перезаряж', 'перезаряжен', 'зарядк', 'зарядка'],
    ['щитовая', 'электрощитовая'],
    ['захламление', 'загромождение', 'завален', 'заставлен', 'загроможден', 'захламлен'],
    ['светильник', 'лампа', 'электролампа'],
    ['эвакуация', 'эвакуационный'],
    ['ппр', 'противопожарный', 'противопожарного'],
    ['проход', 'проезд', 'путь', 'путях', 'путей', 'пути'],
    ['лестница', 'стремянка'],
    ['знак', 'табличка'],
    ['перчатки', 'рукавицы'],
    ['баллон', 'газобаллон'],
    ['провод', 'кабель', 'проводка', 'электропроводка', 'электропровод'],
    ['розетка', 'электророзетка'],
    ['аптечка', 'медикаменты'],
    ['ограждение', 'перила'],
    ['котлован', 'траншея'],
    ['мусор', 'отходы'],
    ['курение', 'курит', 'курят', 'курили', 'курить'],
    ['проведен', 'провели', 'проводили', 'проведение'],
    ['прошел', 'проходят', 'прошли', 'прохождение'],
    ['сиз', 'спецодежда'],
  ];

  // Сокращения раскрываем только в подборе, не меняя строгий поиск.
  const ABBREVIATIONS = new Map([
    ['пб', ['пожарная', 'безопасность']],
    ['от', ['охрана', 'труд']],
    ['сиз', ['средства', 'индивидуальной', 'защиты']],
    ['медосмотр', ['медицинский', 'осмотр']],
    ['ушм', ['шлифовальный', 'инструмент']],
  ]);

  function normalize(str) {
    return String(str ?? '')
      .toLowerCase()
      .replace(/\u0451/g, '\u0435')
      .replace(/[\u00a0\u202f\u2007\u2009\u200a\u200b\ufeff]/g, ' ')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .replace(/[^0-9a-z\u0430-\u044f\-]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function expandText(normalized) {
    if (!normalized) return '';
    const dehyphen = normalized.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    return dehyphen === normalized ? normalized : `${normalized} ${dehyphen}`;
  }

  function parseQuery(raw) {
    const query = String(raw ?? '').trim();
    if (!query) {
      return { raw: '', phrases: [], tokens: [], isEmpty: true };
    }

    const phrases = [];
    let rest = query;

    const pullQuoted = (pattern) => {
      rest = rest.replace(pattern, (_, inner) => {
        const p = normalize(inner);
        if (p) phrases.push(p);
        return ' ';
      });
    };

    pullQuoted(/"([^"]+)"/g);
    pullQuoted(/«([^»]+)»/g);
    pullQuoted(/'([^']+)'/g);

    const tokens = expandText(normalize(rest))
      .split(' ')
      .filter((t) => t.length > 0);

    return { raw: query, phrases, tokens, isEmpty: !phrases.length && !tokens.length };
  }

  function registryFields(item) {
    return {
      number: item?.number != null ? String(item.number) : '',
      title: item?.title || '',
      subTitle: item?.subTitle || '',
      description: item?.description || '',
      vid: item?.vid || '',
      formulaFromRules: item?.formulaFromRules || '',
    };
  }

  function actViolationFields(v) {
    return {
      number: '',
      title: v?.title || '',
      subTitle: v?.subTitle || '',
      description: v?.description || '',
      vid: v?.vid || '',
      formulaFromRules: v?.formulaFromRules || '',
      urlToPravilo: v?.urlToPravilo || '',
      mesto: v?.mesto || '',
    };
  }

  function fieldWeightsRegistry() {
    return {
      title: 40,
      number: 35,
      subTitle: 22,
      vid: 18,
      description: 15,
      formulaFromRules: 12,
    };
  }

  function fieldWeightsAct() {
    return {
      title: 40,
      subTitle: 22,
      urlToPravilo: 22,
      mesto: 20,
      vid: 18,
      description: 15,
      formulaFromRules: 12,
      number: 0,
    };
  }

  function buildFieldMaps(fields, weights) {
    const maps = {};
    for (const [key, weight] of Object.entries(weights)) {
      const raw = fields[key] || '';
      const norm = normalize(raw);
      maps[key] = {
        raw,
        norm,
        expanded: expandText(norm),
        weight,
      };
    }
    const combined = Object.values(maps)
      .map((f) => f.expanded)
      .filter(Boolean)
      .join(' ');
    return { maps, combined: expandText(combined) };
  }

  function tokenMatchesField(token, field) {
    if (!token || !field.expanded) return false;
    if (field.expanded.includes(token)) return true;
    if (token.length < MIN_PREFIX_LEN) return false;
    const words = field.expanded.split(' ').filter((w) => w.length >= MIN_PREFIX_LEN);
    return words.some((word) => word.startsWith(token) || token.startsWith(word));
  }

  function phraseMatchesField(phrase, field) {
    if (!phrase || !field.expanded) return false;
    return field.expanded.includes(phrase);
  }

  function scoreNeedle(needle, fieldMaps, combined, isPhrase) {
    let best = 0;
    for (const field of Object.values(fieldMaps)) {
      const hit = isPhrase
        ? phraseMatchesField(needle, field)
        : tokenMatchesField(needle, field);
      if (!hit) continue;
      const exactWord = field.expanded
        .split(' ')
        .some((w) => w === needle);
      best = Math.max(best, field.weight + (exactWord ? 8 : 0));
    }
    if (!best && combined.includes(needle)) best = 4;
    return best;
  }

  function scoreItem(fields, weights, parsed) {
    const { maps, combined } = buildFieldMaps(fields, weights);
    let score = 0;

    for (const phrase of parsed.phrases) {
      const part = scoreNeedle(phrase, maps, combined, true);
      if (!part) return -1;
      score += part * 2;
    }

    for (const token of parsed.tokens) {
      const part = scoreNeedle(token, maps, combined, false);
      if (!part) return -1;
      score += part;
    }

    if (parsed.tokens.length > 1) {
      const title = maps.title?.expanded || '';
      if (parsed.tokens.every((t) => title.includes(t))) score += 25;
    }

    return score;
  }

  function filterAndRank(items, query, mapFields, weights, { vidFilter, catalog } = {}) {
    let list = [...(items || [])];
    if (vidFilter) {
      list = list.filter((x) => {
        if (x.vid === vidFilter) return true;
        if (catalog && typeof ViolationTypes !== 'undefined') {
          return ViolationTypes.resolveVid(catalog, x.vid) === vidFilter;
        }
        return false;
      });
    }

    const parsed = parseQuery(query);
    if (parsed.isEmpty) return list;

    const scored = [];
    for (const item of list) {
      const fields = mapFields(item);
      const score = scoreItem(fields, weights, parsed);
      if (score >= 0) scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score || (a.item.number || 0) - (b.item.number || 0));
    return scored.slice(0, MAX_RESULTS).map((x) => x.item);
  }

  function filterRegistry(items, query, { vidFilter, catalog } = {}) {
    return filterAndRank(items, query, registryFields, fieldWeightsRegistry(), { vidFilter, catalog });
  }

  function filterActViolations(violations, query) {
    return filterAndRank(violations, query, actViolationFields, fieldWeightsAct());
  }

  function placeKey(value) {
    const normalized = normalize(value);
    if (!normalized) return '';
    const dehyphen = normalized.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (!dehyphen) return '';
    return dehyphen
      .split(' ')
      .filter(Boolean)
      .map((token) => {
        if (!/^\d+$/.test(token)) return token;
        const stripped = token.replace(/^0+/, '');
        return stripped || '0';
      })
      .join(' ');
  }

  function placesMatch(a, b) {
    const left = placeKey(a);
    const right = placeKey(b);
    if (!left || !right) return false;
    return left === right;
  }

  function isDigits(token) {
    return /^\d+$/.test(token);
  }

  function wordsOf(expanded) {
    return expanded ? expanded.split(' ').filter(Boolean) : [];
  }

  function stemRu(word) {
    if (/^щит(а|у|е|ом|ы|ов|ам|ами|ах)$/.test(word)) return 'щит';
    if (!word || word.length < 5 || isDigits(word)) return word;
    for (const ending of STEM_ENDINGS) {
      if (!word.endsWith(ending)) continue;
      if (word.length - ending.length < 4) continue;
      if (word.length === ending.length) continue;
      return word.slice(0, word.length - ending.length);
    }
    return word;
  }

  // Вычисляем основы один раз. Не связываем разные предметы только по общей
  // приставке (например, электророзетку и электроинструмент).
  const synonyms = new Map();
  for (const group of SYNONYM_GROUPS) {
    const stems = new Set(group.map(stemRu));
    for (const stem of stems) synonyms.set(stem, stems);
  }

  // У записей реестра могут меняться поля без замены самого объекта.
  const suggestCache = new WeakMap();
  const suggestWeights = {
    title: 40, description: 32, number: 35, subTitle: 16, vid: 14, formulaFromRules: 10,
  };

  function suggestFields(item) {
    const fields = registryFields(item);
    const cached = suggestCache.get(item);
    if (cached && Object.keys(fields).every((key) => fields[key] === cached[key].raw)) {
      return cached;
    }
    const { maps } = buildFieldMaps(fields, suggestWeights);
    for (const field of Object.values(maps)) {
      field.words = new Set(wordsOf(field.expanded));
      field.stems = new Set(Array.from(field.words, stemRu));
      // «Не оснащён огнетушителем» означает отсутствие предмета, «не опломбирован» — нет.
      field.missing = /(?:^| )не (?:оснащен|обеспечен|оборудован|укомплектован|установлен|имеет|имеют|применя|использу)/.test(field.norm);
    }
    if (item && typeof item === 'object') suggestCache.set(item, maps);
    return maps;
  }

  // Ограниченное расстояние редактирования с перестановкой двух соседних букв.
  function levenshteinWithin(a, b, maxDist) {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    // В коротких основах допускаем перестановку, но не подмену буквы
    // («маска» → «каска», «маска» → «масло»).
    const substitution = la === 4 && lb === 4 ? 2 : 1;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    let beforePrev;
    let prev = new Array(lb + 1);
    for (let j = 0; j <= lb; j += 1) prev[j] = j;
    for (let i = 1; i <= la; i += 1) {
      const cur = new Array(lb + 1);
      cur[0] = i;
      let rowMin = cur[0];
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j += 1) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : substitution;
        const del = prev[j] + 1;
        const ins = cur[j - 1] + 1;
        const sub = prev[j - 1] + cost;
        let val = Math.min(del, ins, sub);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, beforePrev[j - 2] + 1);
        }
        cur[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      beforePrev = prev;
      prev = cur;
    }
    return prev[lb];
  }

  function typoHit({ token, stem }, field) {
    if (token.length < 5 || token.length > 32 || /\d/.test(token)) return false;
    const maxDist = stem.length >= 8 ? 2 : 1;
    for (const word of field.stems) {
      if (word.length < 4 || Math.abs(word.length - stem.length) > maxDist || /\d/.test(word)) continue;
      if (stem.length < 6 && word[0] !== stem[0] && !(word[0] === stem[1] && word[1] === stem[0])) continue;
      if (levenshteinWithin(stem, word, maxDist) <= maxDist) return true;
    }
    return false;
  }

  function queryTerm(token, tokens) {
    const stem = stemRu(token);
    const aliases = new Set(synonyms.get(stem));
    // Просрочка у разных предметов означает разное. Не подмешиваем
    // перезарядку в запросы про аптечки и сроки испытания лестниц.
    if (aliases.has(stemRu('просрочен')) && tokens.some((t) => t.startsWith('огнетуш'))) {
      aliases.add(stemRu('перезарядка'));
    }
    const absence = ABSENCE_QUERY.has(token);
    if (absence) {
      for (const word of ABSENCE_QUERY) aliases.add(stemRu(word));
    }
    const expansion = ABBREVIATIONS.get(stem)?.map(stemRu);
    return { token, stem, aliases, expansion, absence };
  }

  function fieldMatch(term, field, key) {
    const { token, stem, aliases, expansion } = term;
    // В исходном тексте отличаем аббревиатуру ОТ от предлога «от».
    if (token === 'от') {
      if (LABOR_SAFETY.test(field.raw)) return 'exact';
      return expansion.every((part) => field.stems.has(part)) ? 'synonym' : null;
    }
    if (field.words.has(token)) return 'exact';
    if (isDigits(token)) return null;
    if (field.stems.has(stem)) return 'stem';
    if (term.absence && field.missing) return 'synonym';
    if (!term.absence && key !== 'formulaFromRules' && token.length >= MIN_PREFIX_LEN) {
      for (const word of field.words) {
        if (word.startsWith(token)) return 'prefix';
      }
    }
    if (expansion && expansion.every((part) => field.stems.has(part))) return 'synonym';
    for (const alias of aliases) {
      if (field.stems.has(alias)) return 'synonym';
    }
    return null;
  }

  // Сравниваем качество совпадения и поле вместе. Словоформа в названии
  // важнее буквального упоминания в длинном тексте пункта правил.
  const matchQuality = { exact: 1.2, stem: 1, prefix: 0.9, synonym: 0.8, typo: 0.65 };

  function matchToken(term, maps) {
    let best = null;
    let inTitle = false;
    let inDescription = false;
    for (const [key, field] of Object.entries(maps)) {
      let mechanism = fieldMatch(term, field, key);
      if (!mechanism && (key === 'title' || key === 'description') && typoHit(term, field)) {
        mechanism = 'typo';
      }
      if (!mechanism) continue;
      if (key === 'title') inTitle = true;
      if (key === 'description') inDescription = true;
      const weight = field.weight * matchQuality[mechanism];
      if (!best || weight > best.weight) best = { weight, mechanism };
    }
    return best && { ...best, inTitle, inDescription };
  }

  function phraseScore(phrase, maps) {
    let best = 0;
    let hit = false;
    for (const field of Object.values(maps)) {
      if (!phrase || !field.expanded || !field.expanded.includes(phrase)) continue;
      hit = true;
      const exact = field.words.has(phrase);
      best = Math.max(best, field.weight + (exact ? 8 : 0));
    }
    return hit ? best : -1;
  }

  function suggestTokens(parsed) {
    const tokens = [];
    const weak = [];
    const seen = new Set();
    const laborSafety = LABOR_SAFETY.test(parsed.raw);
    for (const token of parsed.tokens) {
      if (!token || seen.has(token)) continue;
      if (STOP_WORDS.has(token) && !(laborSafety && token === 'от')) continue;
      seen.add(token);
      if (SUGGEST_WEAK_TOKENS.has(token)) weak.push(token);
      else tokens.push(token);
    }
    const terms = tokens.map((t) => queryTerm(t, tokens));
    if (weak.includes('не')) {
      for (const term of terms) {
        if (['работает', 'работают'].includes(term.token)) term.aliases.add(stemRu('неисправный'));
      }
    }
    return { tokens: terms, weak: weak.map((t) => queryTerm(t, tokens)) };
  }

  function suggestRegistry(items, query, { placeCounts } = {}) {
    const parsed = parseQuery(query);
    const { tokens, weak } = suggestTokens(parsed);
    if (!parsed.phrases.length && !tokens.length) {
      return { empty: true, ranked: [] };
    }

    const counts = placeCounts || {};
    const ranked = [];
    const hasSubject = tokens.some((term) => !term.absence);
    const required = parsed.phrases.length + tokens.length;
    for (const item of items || []) {
      const maps = suggestFields(item);
      let matched = 0;
      let weightSum = 0;
      let phraseMiss = false;
      for (const phrase of parsed.phrases) {
        const part = phraseScore(phrase, maps);
        if (part < 0) {
          phraseMiss = true;
          break;
        }
        matched += 1;
        weightSum += part;
      }
      if (phraseMiss) continue;

      let typo = false;
      let synonym = false;
      let allInTitle = tokens.length > 1;
      let allInDescription = tokens.length > 1;
      let subjectMatched = parsed.phrases.length > 0;
      for (const term of tokens) {
        const hit = matchToken(term, maps);
        if (!hit) {
          allInTitle = false;
          allInDescription = false;
          continue;
        }
        matched += 1;
        if (!term.absence) subjectMatched = true;
        weightSum += term.absence ? hit.weight * 0.5 : hit.weight;
        if (!hit.inTitle) allInTitle = false;
        if (!hit.inDescription) allInDescription = false;
        if (hit.mechanism === 'typo') typo = true;
        if (hit.mechanism === 'synonym') synonym = true;
      }
      // Одного «нет» или «без» недостаточно для выдачи по запросу с предметом.
      if (!matched || (hasSubject && !subjectMatched)) continue;
      for (const term of weak) {
        const hit = matchToken(term, maps);
        if (hit) weightSum += hit.weight * 0.2;
      }

      const full = matched === required;
      let score = full
        ? weightSum + (allInTitle ? 25 : 0)
        : weightSum * (matched / required) * 0.55;

      const reasons = [];
      if (typo) reasons.push('исправлена опечатка');
      if (synonym) reasons.push('синоним');
      const titleKey = maps.title.norm;
      const placeCount = Number(counts[titleKey] || 0);
      if (titleKey && placeCount >= 1) {
        // Повторы помогают различить близкие варианты, но не заменяют совпадение текста.
        const bonus = PLACE_BONUS * placeCount / (placeCount + 1);
        score += Math.min(score * 0.5, bonus);
        reasons.push(placeCount > 1 ? 'часто в этом месте' : 'встречалось в этом месте');
      }
      if (allInDescription) {
        score += DESCRIPTION_ALL_TOKENS_BONUS;
        reasons.push('описание в реестре');
      }

      ranked.push({ item, score, matched, required, full, reasons });
    }

    ranked.sort(
      (a, b) =>
        (a.full === b.full ? 0 : a.full ? -1 : 1) ||
        b.matched - a.matched ||
        b.score - a.score ||
        (a.item.number || 0) - (b.item.number || 0)
    );
    return { empty: false, ranked: ranked.slice(0, MAX_RESULTS) };
  }

  function shouldShowLeader(ranked) {
    if (!ranked || !ranked.length) return false;
    const leader = ranked[0];
    if (!leader.full || !(leader.score > 0)) return false;
    if (ranked.length === 1) return true;
    const second = ranked[1];
    return leader.score >= second.score * LEADER_SCORE_RATIO;
  }

  function bindPhotoHint(pred, items) {
    const title = pred?.violationTitle;
    if (title) {
      const exact = items.find((item) => item?.title === title);
      if (exact) return exact;
      const key = normalize(title);
      if (key) {
        const folded = items.find((item) => normalize(item?.title) === key);
        if (folded) return folded;
      }
    }
    if (pred?.registryOrderNumber != null && pred.registryOrderNumber !== '') {
      return items.find((item) => item?.number === pred.registryOrderNumber) || null;
    }
    return null;
  }

  function mapPhotoHints(predictions, registryItems) {
    const items = registryItems || [];
    const kept = [];
    for (const pred of predictions || []) {
      const confidence = Number(pred?.confidence);
      if (!(confidence >= PHOTO_HINT_MIN_ITEM)) continue;
      kept.push({ pred, confidence });
    }
    if (!kept.length) return [];
    let best = kept[0].confidence;
    for (const row of kept) {
      if (row.confidence > best) best = row.confidence;
    }
    if (best < PHOTO_HINT_MIN_TOP) return [];
    kept.sort((a, b) => b.confidence - a.confidence);
    const hints = [];
    for (const row of kept.slice(0, 4)) {
      const item = bindPhotoHint(row.pred, items);
      if (!item) continue;
      hints.push({
        item,
        confidence: row.confidence,
        percent: Math.round(row.confidence * 100),
      });
    }
    return hints;
  }

  return {
    normalize,
    parseQuery,
    filterRegistry,
    filterActViolations,
    placesMatch,
    suggestRegistry,
    shouldShowLeader,
    mapPhotoHints,
    MAX_RESULTS,
    LEADER_SCORE_RATIO,
    PLACE_BONUS,
    PHOTO_HINT_MIN_ITEM,
    PHOTO_HINT_MIN_TOP,
    STOP_WORDS,
    SYNONYM_GROUPS,
  };
})();
