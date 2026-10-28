const UF_CODE: Record<string, string> = {
  RO: '11',
  AC: '12',
  AM: '13',
  RR: '14',
  PA: '15',
  AP: '16',
  TO: '17',
  MA: '21',
  PI: '22',
  CE: '23',
  RN: '24',
  PB: '25',
  PE: '26',
  AL: '27',
  SE: '28',
  BA: '29',
  MG: '31',
  ES: '32',
  RJ: '33',
  SP: '35',
  PR: '41',
  SC: '42',
  RS: '43',
  MS: '50',
  MT: '51',
  GO: '52',
  DF: '53',
};

export function ufCode(state: string): string | null {
  return UF_CODE[state.trim().toUpperCase()] ?? null;
}

export function accessKeyCheckDigit(base: string): string {
  let weight = 2;
  let total = 0;
  for (let index = base.length - 1; index >= 0; index -= 1) {
    total += Number(base[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = total % 11;
  return String(rest < 2 ? 0 : 11 - rest);
}

export function buildAccessKey(input: {
  state: string;
  yearMonth: string;
  cnpj: string;
  model: '55' | '65';
  series: string;
  number: number;
  numericCode: string;
}): string {
  const code = ufCode(input.state);
  if (!code) throw new Error(`UF sem código IBGE: ${input.state}`);
  if (!/^\d{4}$/.test(input.yearMonth)) throw new Error('Ano e mês da chave inválidos');
  const base = [
    code,
    input.yearMonth,
    input.cnpj.padStart(14, '0'),
    input.model,
    input.series.padStart(3, '0'),
    String(input.number).padStart(9, '0'),
    '1',
    input.numericCode.padStart(8, '0'),
  ].join('');
  if (!/^\d{43}$/.test(base)) throw new Error('Chave de acesso incompleta');
  return `${base}${accessKeyCheckDigit(base)}`;
}

export function emissionStamp(state: string, date = new Date()): { emittedAt: string; yearMonth: string } {
  const hours = state === 'AC' ? 5 : ['AM', 'RR', 'RO', 'MT', 'MS'].includes(state) ? 4 : 3;
  const local = new Date(date.getTime() - hours * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const year = local.getUTCFullYear();
  const month = pad(local.getUTCMonth() + 1);
  const day = pad(local.getUTCDate());
  const clock = `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`;
  return {
    emittedAt: `${year}-${month}-${day}T${clock}-${pad(hours)}:00`,
    yearMonth: `${String(year).slice(2)}${month}`,
  };
}

export function numericCode(): string {
  const value = Math.floor(Math.random() * 90_000_000 + 10_000_000);
  const text = String(value);
  return /^(\d)\1{7}$/.test(text) ? '12345678' : text;
}
