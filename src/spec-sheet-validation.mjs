const decimal = '(?:[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+)';
const exactPower = new RegExp('^(' + decimal + ')\\s*(?:W|watts?)?$', 'i');
const linearPower = new RegExp('^(' + decimal + ')\\s*W\\s*/\\s*m$', 'i');
const powerRange = new RegExp('^(' + decimal + ')\\s*(W(?:\\s*/\\s*m)?)?\\s*[-–—]\\s*(' + decimal + ')\\s*(W(?:\\s*/\\s*m)?)?$', 'i');
const criValue = new RegExp('^([<>]=?|[≤≥])?\\s*(' + decimal + ')$');
const number = value => Number(value.replace(',', '.'));

const numericFields = {
  flux: ['Luminaire output', 'e.g. 750 lm', /\s*(?:lm|lumens?)$/i],
  size: ['Diameter / size', 'e.g. 113 mm', /\s*mm$/i],
  recess: ['Recessing depth', 'e.g. 124 mm', /\s*mm$/i],
  height: ['Height', 'e.g. 124 mm', /\s*mm$/i],
  life: ['Rated life in hours', 'e.g. 50,000 h', /\s*(?:h|hrs?|hours?)$/i],
  warranty: ['Warranty in years', 'e.g. 5 years', /\s*(?:y|yrs?|years?)$/i],
  mrp: ['MRP', 'e.g. 2500.00'],
  price: ['Project price', 'e.g. 2500.00'],
  maintenance: ['Maintenance factor', 'e.g. 0.8 or 80%'],
};

export const specNumericKeys = Object.keys(numericFields);
export const specFormatExamples = {
  ...Object.fromEntries(Object.entries(numericFields).map(([key, [, example]]) => [key, example])),
  energy: 'e.g. 20 W or 20 W/m',
  minimumCri: 'e.g. 90 or >90',
  brightness: 'e.g. 750 lm or 300 lx',
  dimensions: 'e.g. Diameter: 80mm | Opening: 75mm | Height: 75mm',
  shape: 'e.g. Round',
  trimColor: 'e.g. White (RAL 9002)',
  bodyColor: 'e.g. Matte black (RAL 9005)',
  reflectorColor: 'e.g. Chrome Reflector',
  mounting: 'e.g. Ceiling Recessed',
  aiming: 'e.g. 0–30° tilt',
  weight: 'e.g. 0.55 kg',
  colour: 'e.g. 3000 K',
  ip: 'e.g. IP20',
  ik: 'e.g. IK08',
  r9: 'e.g. 50',
  optics: 'e.g. 15°',
  ugr: 'e.g. <19',
  sdcm: 'e.g. 3 SDCM',
  driverType: 'e.g. Remote Driver | Constant Current',
  control: 'e.g. DALI',
  voltage: 'e.g. 220–240 V AC',
  electricalClass: 'e.g. Class II',
  ambient: 'e.g. 25 °C',
  maximum: 'e.g. 40 °C',
  thd: 'e.g. <10%',
  powerFactor: 'e.g. >0.9',
  lifeRating: 'e.g. L90/B10',
  lifeYears: 'e.g. 23 years',
};

export function specMeasurement(key, input) {
  const text = String(input ?? '').trim();
  if (!text) return {value: ''};
  if (key === 'energy') {
    const exact = text.match(exactPower);
    if (exact && Number.isFinite(number(exact[1]))) return {value: String(number(exact[1]))};
    const linear = text.match(linearPower);
    if (linear && Number.isFinite(number(linear[1]))) return {value: '', detail: text};
    const range = text.match(powerRange);
    if (range) {
      const [, start, startUnit, end, endUnit] = range;
      const unit = value => value?.replace(/\s/g, '').toLowerCase();
      if (Number.isFinite(number(end)) && number(start) <= number(end)
        && (!startUnit || !endUnit || unit(startUnit) === unit(endUnit))) {
        return {value: '', detail: endUnit ? text : text + ' ' + (startUnit || 'W')};
      }
    }
    return {error: 'Enter power in W or W/m, such as 20 W, 20 W/m, or 15–20 W.'};
  }
  if (key === 'minimumCri') {
    const match = text.match(criValue);
    if (match && number(match[2]) <= 100 && !(match[1] === '>' && number(match[2]) === 100)
      && !(match[1] === '<' && number(match[2]) === 0)) {
      return match[1] ? {value: '', detail: text} : {value: String(number(match[2]))};
    }
    return {error: 'Enter a CRI from 0 to 100, such as 90 or >90.'};
  }
  const [label, example, unit] = numericFields[key];
  let digits = (unit ? text.replace(unit, '') : text).trim();
  if (key === 'size') digits = digits.replace(/^[Øø⌀]\s*/, '');
  const percent = key === 'maintenance' && digits.endsWith('%');
  if (percent) digits = digits.slice(0, -1).trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(digits)) digits = digits.replaceAll(',', '');
  const valid = new RegExp('^' + decimal + '$').test(digits);
  const value = number(digits) / (percent ? 100 : 1);
  if (valid && Number.isFinite(value) && (key !== 'maintenance' || value <= 1)) return {value: String(value)};
  return {error: 'Enter ' + label.toLowerCase() + ' as a number (' + example + ').'};
}

export function normalizeSpecMeasurements(specs) {
  const detail = {...specs.specSheet};
  const next = {...specs};
  for (const [key, detailKey] of [['power', 'energy'], ['cri', 'minimumCri']]) {
    const result = specMeasurement(detailKey, detail[detailKey] || specs[key]);
    if (result.error) continue;
    next[key] = result.value;
    if (result.detail) detail[detailKey] = result.detail;
    else if (key === 'cri') delete detail[detailKey];
  }
  for (const key of specNumericKeys) {
    const result = specMeasurement(key, specs[key]);
    if (!result.error) next[key] = result.value;
  }
  if (specs.specSheet || Object.keys(detail).length) next.specSheet = detail;
  return next;
}

export function specTextError(value, max) {
  const text = String(value ?? '').trim();
  if (text.length > max) return 'Use ' + max + ' characters or fewer.';
  if (/^[=+@]/.test(text)) return 'Enter plain text without an opening =, + or @.';
  return '';
}

export function specUrlError(value, allowApplicationLibrary = true) {
  const url = String(value ?? '').trim();
  const local = allowApplicationLibrary
    ? /^\/(?:technical-library|application-library)\/[\w.-]+$/
    : /^\/technical-library\/[\w.-]+$/;
  if (url.length > 2000) return 'Use a link with 2,000 characters or fewer.';
  if (url && !/^https:\/\/[^\s]+$/.test(url) && !local.test(url)) return 'Enter an HTTPS link, such as https://example.com/spec.pdf.';
  return '';
}
