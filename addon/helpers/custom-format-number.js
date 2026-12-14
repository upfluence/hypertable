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

  if (number === null || number === undefined || isNaN(number)) {
    return '-';
  }

  const format = formats
    .filter((format) => {
      return format.value < number;
    })
    .pop();

  if (format) {
    return (
      (Math.round(number / format.value) < 10
        ? (number / format.value).toFixed(1)
        : Math.round(number / format.value)) + format.sym
    );
  }
  if (typeof number === 'number') {
    return number >= 100 ? number.toFixed() : parseFloat(number.toFixed(2));
  }
  return number;
}

export default helper(customFormatNumber);
