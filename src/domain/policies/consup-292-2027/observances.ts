import { civilDate } from '../../civil-date.ts';
import type { ObservanceRule } from '../contract.ts';

export const observances: readonly ObservanceRule[] = [
  {
    key: 'teacher-day',
    eventCode: 'ifpr2027-16',
    label: 'Dia do Professor',
    allowed: { kind: 'range', start: civilDate('2027-07-01'), end: civilDate('2027-12-31') },
    guidance:
      'O feriado escolar referente ao Dia do Professor poderá ser ajustado de acordo com a organização do campus.',
    basis:
      'Art. 3º, § 1º, da Resolução 292: o Dia do Professor poderá ser ajustado de acordo com a organização do campus.',
  },
  {
    key: 'public-servant-day',
    eventCode: 'ifpr2027-17',
    label: 'Dia do Servidor Público',
    allowed: { kind: 'list', dates: [civilDate('2027-10-28'), civilDate('2027-10-29')] },
    basis:
      'Art. 2º da Resolução 292: Dia do Servidor Público em 28 de outubro e recesso em 29 de outubro de 2027.',
  },
];
