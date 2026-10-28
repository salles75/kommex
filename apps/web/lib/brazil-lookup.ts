export interface AddressLookup {
  zipCode: string;
  street: string;
  complement: string;
  district: string;
  city: string;
  cityCode: string;
  state: string;
}

export interface CompanyLookup extends AddressLookup {
  legalName: string;
  tradeName: string;
  email: string;
  phone: string;
  number: string;
  registrationStatus: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function digits(value: unknown): string {
  return text(value).replace(/\D/g, '');
}

function cityCode(value: unknown): string {
  const raw = typeof value === 'number' ? String(value) : digits(value);
  return /^[0-9]{7}$/.test(raw) ? raw : '';
}

export function parseZipPayload(payload: unknown): AddressLookup | null {
  if (!payload || typeof payload !== 'object') return null;
  const row = payload as Record<string, unknown>;
  if (row.erro === true) return null;
  const zipCode = digits(row.cep);
  const city = text(row.localidade);
  const state = text(row.uf).toUpperCase();
  if (zipCode.length !== 8 || !city || state.length !== 2) return null;
  return {
    zipCode,
    street: text(row.logradouro),
    complement: text(row.complemento),
    district: text(row.bairro),
    city,
    cityCode: cityCode(row.ibge),
    state,
  };
}

export function parseCnpjPayload(payload: unknown): CompanyLookup | null {
  if (!payload || typeof payload !== 'object') return null;
  const row = payload as Record<string, unknown>;
  const legalName = text(row.razao_social);
  if (legalName.length < 2) return null;
  const zipCode = digits(row.cep);
  return {
    legalName,
    tradeName: text(row.nome_fantasia),
    email: text(row.email).toLowerCase(),
    phone: digits(row.ddd_telefone_1),
    number: text(row.numero),
    registrationStatus: text(row.descricao_situacao_cadastral),
    zipCode,
    street: text(row.logradouro),
    complement: text(row.complemento),
    district: text(row.bairro),
    city: text(row.municipio),
    cityCode: cityCode(row.codigo_municipio_ibge),
    state: text(row.uf).toUpperCase(),
  };
}

async function readJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('lookup-failed');
  return response.json() as Promise<unknown>;
}

export async function lookupZipCode(zipCode: string, signal?: AbortSignal): Promise<AddressLookup | null> {
  const digitsOnly = zipCode.replace(/\D/g, '');
  if (digitsOnly.length !== 8) return null;
  const payload = await readJson(`https://viacep.com.br/ws/${digitsOnly}/json/`, signal ?? AbortSignal.timeout(8000));
  return parseZipPayload(payload);
}

export async function lookupCnpj(document: string, signal?: AbortSignal): Promise<CompanyLookup | null> {
  const digitsOnly = document.replace(/\D/g, '');
  if (digitsOnly.length !== 14) return null;
  const payload = await readJson(`https://brasilapi.com.br/api/cnpj/v1/${digitsOnly}`, signal ?? AbortSignal.timeout(8000));
  return parseCnpjPayload(payload);
}
