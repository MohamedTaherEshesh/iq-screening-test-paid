import { randomInt } from 'node:crypto';

const symbols = ['◆A', '●B', '▲C', '■D', '✚E', '◇F', '○G', '△H', '□I'];
const options = (answer, variants) => [answer, ...variants];
const shuffled = (values) => {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
};

const generators = {
  numerical({ a, b, c }) {
    const price = 12 + a;
    const units = 3 + b % 17;
    const rebate = 2 + c;
    const total = price * units - rebate;
    return {
      structure: 'numerical.quantity-and-flat-rebate.v1',
      en: `A supplier sells ${units} units at ${price} credits per unit and deducts ${rebate} credits once from the bill. How many credits are due?`,
      ar: `يبيع مورد ${units} وحدة بسعر ${price} رصيدًا للوحدة ويخصم ${rebate} رصيدًا مرة واحدة من الفاتورة. كم رصيدًا يجب دفعه؟`,
      candidates: options(total, [price * units, price * units + rebate, total + units]),
      correct: value => value + rebate === units * price,
    };
  },
  analytical({ a, b, c }) {
    const [first, second, third] = [10 + a, 11 + b, 12 + c].sort((left, right) => left - right);
    const branches = [
      [first + second, third],
      [first + third, second],
      [second + third, first],
      [first + second + third, 0],
    ];
    const durations = branches.map(parts => Math.max(...parts));
    const answer = Math.min(...durations);
    return {
      structure: 'analytical.parallel-work-assignment.v1',
      en: `Three indivisible jobs take ${first}, ${second}, and ${third} minutes. Two workers can work in parallel, but each worker handles one job at a time. What is the shortest total time?`,
      ar: `تستغرق ثلاث مهام غير قابلة للتجزئة ${first} و${second} و${third} دقيقة. يمكن لعاملين العمل بالتوازي، لكن كل عامل ينفذ مهمة واحدة في كل مرة. ما أقصر مدة إجمالية؟`,
      candidates: options(answer, [answer + 1, answer + 2, answer - 1]),
      correct: value => branches.some(parts => parts.every(time => time <= value)) &&
        branches.every(parts => parts.some(time => time >= value)),
    };
  },
  visual({ a, b, c }) {
    const grid = [a, b, c].flatMap(number => Array.from(String(number).padStart(3, '0'), digit => +digit));
    const cells = grid.map(value => symbols[value % symbols.length]);
    const rows = [cells.slice(0, 3), cells.slice(3, 6), cells.slice(6, 9)];
    const signature = rows.map(row => row.join(' ')).join(' | ');
    const column = 1 + (a + b + c) % 3;
    const columnItems = rows.map(row => row[column - 1]);
    const candidate = columnItems.join(' ');
    const replacements = symbols.filter(symbol => symbol !== columnItems[1]).slice(0, 3);
    return {
      structure: 'visual.symbol-grid-column.v1',
      en: `Read this grid as three left-to-right rows separated by bars: ${signature}. Which sequence appears in column ${column} from top to bottom?`,
      ar: `اقرأ هذه الشبكة على أنها ثلاثة صفوف من اليسار إلى اليمين تفصلها خطوط: ‎${signature}‎. ما تسلسل الرموز في العمود ${column} من الأعلى إلى الأسفل؟`,
      candidates: options(candidate, replacements.map(symbol => [columnItems[0], symbol, columnItems[2]].join(' '))),
      correct: value => value.split(' ').every((symbol, row) => symbol === rows[row][column - 1]),
    };
  },
  spatial({ a, b, c }) {
    const x = a + 1;
    const y = b + 1;
    const east = c + 1;
    const aPoint = [x, y];
    const bPoint = [x + east, y];
    const grid = (p, q) => `(${p}, ${q})`;
    return {
      structure: 'spatial.reflect-coordinate-then-translate.v1',
      en: `A point starts at ${grid(...aPoint)}. Reflect it across the vertical axis x = 0, then shift it ${east} units east. What is its new coordinate?`,
      ar: `تبدأ نقطة عند ‎${grid(...aPoint)}‎. اعكسها حول المحور الرأسي ‎x = 0‎، ثم حرّكها ${east} وحدة نحو الشرق. ما إحداثياتها الجديدة؟`,
      candidates: options(grid(east - x, y), [grid(...bPoint), grid(east + x, -y), grid(-x - east, y)]),
      correct: value => {
        const [p, q] = value.match(/-?\d+/g).map(Number);
        return p - east + x === 0 && q === aPoint[1];
      },
    };
  },
  logical({ a, b, c }) {
    const time = 30 + a;
    const documents = 20 + b;
    const weight = 10 + c;
    const profiles = [
      [time + 1, documents + 1, weight - 1],
      [time, documents, weight - 1],
      [time - 1, documents, weight + 1],
      [time + 1, documents + 1, weight],
    ];
    return {
      structure: 'logical.conjunctive-admission-boundaries.v1',
      en: `A submission qualifies if it arrives by minute ${time}, contains at least ${documents} pages, and weighs less than ${weight} grams. Each option shows minute, pages, and grams. Which submission qualifies?`,
      ar: `يُقبل الملف إذا وصل في موعد لا يتجاوز الدقيقة ${time} واحتوى على ${documents} صفحة على الأقل وكان وزنه أقل من ${weight} غرامًا. يعرض كل خيار الدقيقة وعدد الصفحات والوزن بالغرام. أي ملف يُقبل؟`,
      candidates: profiles.map(profile => profile.join(' / ')),
      correct: value => {
        const [arrival, pages, grams] = value.split(' / ').map(Number);
        return arrival <= time && pages >= documents && grams < weight;
      },
    };
  },
  linguistic({ a, b, c }) {
    const labels = [100 + a, 1000 + b, 2000 + c];
    const first = (a + c) % labels.length;
    const middle = (first + (b % 2 ? 2 : 1)) % labels.length;
    const last = 3 - first - middle;
    const [early, center, late] = [first, middle, last].map(index => labels[index]);
    return {
      structure: 'linguistic.temporal-connectives-and-reference.v1',
      en: `Read the note: “Before opening file ${late}, I opened file ${center}. I opened that file only after reading file ${early}.” Which file does “that file” refer to?`,
      ar: `اقرأ الملاحظة: «قبل فتح الملف ${late}، فتحت الملف ${center}. ولم أفتح ذلك الملف إلا بعد قراءة الملف ${early}». إلى أي ملف تشير عبارة «ذلك الملف»؟`,
      candidates: [...labels, 3000 + (a + b + c)],
      correct: value => labels.indexOf(value) === middle,
    };
  },
  creative({ a, b, c }) {
    const budget = 20 + a;
    const color = 5 + b % 16;
    const modular = 10 + c % 19;
    const designs = [
      [budget - 1, color, modular + 2],
      [budget + 1, color + 1, modular + 4],
      [budget - 2, color - 1, modular + 3],
      [budget - 3, color + 1, modular],
    ];
    const qualifies = ([cost, palette, layouts]) => cost <= budget && palette >= color && layouts >= modular;
    return {
      structure: 'creative.constraint-led-concept-selection.v1',
      en: `Select a modular exhibit concept. It must cost no more than ${budget} credits and offer at least ${color} color combinations and ${modular} layouts. Among feasible concepts, maximize layouts. Each option lists cost, combinations, and layouts. Which concept best fits the brief?`,
      ar: `اختر تصورًا لمعرض قابل لإعادة التركيب. يجب ألا تتجاوز تكلفته ${budget} رصيدًا وأن يتيح ${color} تركيبة لونية و${modular} توزيعًا على الأقل. من التصورات الممكنة، اختر الأكثر تنوعًا في التوزيعات. يعرض كل خيار التكلفة والتركيبات اللونية والتوزيعات. أي تصور يحقق المطلوب؟`,
      candidates: designs.map(design => design.join(' / ')),
      correct: value => {
        const design = value.split(' / ').map(Number);
        return qualifies(design) && designs.filter(qualifies).every(other => design[2] >= other[2]);
      },
    };
  },
  critical({ a, b, c }) {
    const totals = [100 + a, 130 + b, 160 + c, 180 + (a + b + c) % 80];
    const counts = totals.map((total, index) => Math.floor(total * (16 + 13 * ((index + a) % 4)) / 100));
    const samples = totals.map((total, index) => [counts[index], total]);
    return {
      structure: 'critical.compare-counts-with-denominators.v1',
      en: `Four pilot sites report defects / items checked: ${samples.map(sample => sample.join(' / ')).join('; ')}. A colleague ranks the sites by defect counts. Which site actually had the highest observed defect proportion? Choose its defects / items checked pair.`,
      ar: `أبلغت أربعة مواقع تجريبية عن العيوب / العناصر المفحوصة: ‎${samples.map(sample => sample.join(' / ')).join('؛ ')}‎. يرتب زميل المواقع وفق عدد العيوب. أي موقع سجّل أعلى نسبة عيوب فعلية في العينة؟ اختر زوج العيوب / العناصر المفحوصة الخاص به.`,
      candidates: samples.map(sample => sample.join(' / ')),
      correct: value => {
        const [count, total] = value.split(' / ').map(Number);
        return samples.every(([otherCount, otherTotal]) => count * otherTotal >= otherCount * total);
      },
    };
  },
};

export const normalizeDraftText = value => value.normalize('NFKC').toLowerCase().replace(/[\p{Z}\p{C}]/gu, '');
const render = (value, language) => language === 'ar'
  ? String(value).replace(/\d/g, digit => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])
  : String(value);
const decode = value => value.replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

export function generateDraft(domain) {
  const parameters = { a: randomInt(1, 99), b: randomInt(1, 99), c: randomInt(1, 99) };
  const question = generators[domain](parameters);
  const choices = shuffled(question.candidates);
  const optionsEn = choices.map(value => render(value, 'en'));
  const optionsAr = choices.map(value => render(value, 'ar'));
  if ([optionsEn, optionsAr].some(values => new Set(values.map(normalizeDraftText)).size !== 4)) return { rejected: 'options_not_distinct' };
  const correctKey = (values, decodeValue) => values.flatMap((value, index) => {
    const typed = typeof choices[index] === 'number' ? Number(decodeValue(value)) : decodeValue(value);
    return question.correct(typed) ? [index] : [];
  });
  const en = correctKey(optionsEn, value => value);
  const ar = correctKey(optionsAr, decode);
  if (en.length !== 1 || ar.length !== 1) return { rejected: 'correct_option_count' };
  if (en[0] !== ar[0]) return { rejected: 'bilingual_key_mismatch' };
  return { structure: question.structure, promptEn: question.en, promptAr: question.ar,
    optionsEn, optionsAr, correctIndex: en[0] };
}
