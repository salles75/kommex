import { poolConfig } from './database.service';

describe('poolConfig', () => {
  it('limita o pool quando o banco é o pooler do Supabase', () => {
    const config = poolConfig('postgresql://postgres.projeto:senha@aws-1-us-west-2.pooler.supabase.com:5432/postgres');
    expect(config).toMatchObject({ max: 4, idleTimeoutMillis: 10_000, ssl: { rejectUnauthorized: false } });
  });

  it('não limita o pool do Postgres local da loja', () => {
    const config = poolConfig('postgresql://kommex:senha@127.0.0.1:5432/kommex');
    expect(config).toEqual({ connectionString: 'postgresql://kommex:senha@127.0.0.1:5432/kommex' });
  });
});
