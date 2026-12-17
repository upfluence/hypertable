import { helper } from '@ember/component/helper';

const formats = [
  {
    value: 1e3,
    sym: 'k'
  },
  {
    value: 1e6,
    sym: 'M'
  },
  {
    value: 1e9,
    sym: 'B'
  }
];

export function customFormatNumber(params) {
  const number = params[0];

  if (number === null || number === undefined || isNaN(number)) return '-';

  const format = formats.findLast((format) => format.value < number);

  if (format) {
    const scaled = number / format.value;

    return (Math.round(scaled) < 10 ? scaled.toFixed(1) : Math.round(scaled)) + format.sym;
  }

  if (typeof number === 'number') return number >= 100 ? number.toFixed() : parseFloat(number.toFixed(2));

  return number;
}

export default helper(customFormatNumber);
