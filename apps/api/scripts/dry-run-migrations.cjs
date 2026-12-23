// Roda migrations novas dentro de uma transação e desfaz no fim. Nada fica gravado.
// Uso: node --env-file=../../env scripts/dry-run-migrations.cjs DATABASE_URL 0042 0043 0044
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');

async function main() {
  const [variable, ...prefixes] = process.argv.slice(2);
  const url = process.env[variable];
  if (!url) throw new Error(`${variable} não definida`);
  const host = new URL(url).hostname;
  const supabase = host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com');
  const client = new Client(supabase ? { connectionString: url, ssl: { rejectUnauthorized: false } } : { connectionString: url });
  await client.connect();
  const directory = join(__dirname, '../src/database/migrations');
  const files = readdirSync(directory).filter((file) => prefixes.some((prefix) => file.startsWith(prefix))).sort();
  try {
    await client.query('BEGIN');
    for (const file of files) {
      const applied = await client.query('SELECT 1 FROM app_schema_migrations WHERE name = $1', [file]);
      if (applied.rowCount) {
        console.log(`${file}: já aplicada`);
        continue;
      }
      await client.query(readFileSync(join(directory, file), 'utf8'));
      console.log(`${file}: ok`);
    }
    const anon = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'anon'`);
    if (anon.rowCount) {
      const check = await client.query(`
        SELECT
          has_table_privilege('anon', 'public.platform_operators', 'SELECT') AS anon_reads_operators,
          has_table_privilege('anon', 'public.platform_operators', 'UPDATE') AS anon_updates_operators,
          has_table_privilege('authenticated', 'public.users', 'SELECT') AS auth_reads_users,
          has_table_privilege('anon', 'public.platform_plans', 'SELECT') AS anon_reads_plans,
          has_function_privilege('anon', 'public.kommex_upsert_row(text, jsonb, text)', 'EXECUTE') AS anon_runs_upsert,
          (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity) AS tables_without_rls
      `);
      console.log(JSON.stringify(check.rows[0]));
    }
    const owner = await client.query(`
      SELECT count(*)::int AS plans,
             (SELECT count(*)::int FROM organizations) AS organizations
      FROM platform_plans`);
    console.log(JSON.stringify(owner.rows[0]));
    for (const [label, sql] of [
      ['preço negativo', `UPDATE platform_plans SET monthly_price = -1 WHERE tier = 'prata'`],
      ['desconto maior que o preço', `UPDATE platform_plans SET monthly_price = 10, monthly_discount_kind = 'amount', monthly_discount_value = 11 WHERE tier = 'prata'`],
      ['percentual acima de 100', `UPDATE platform_plans SET annual_price = 10, annual_discount_kind = 'percent', annual_discount_value = 101 WHERE tier = 'prata'`],
      ['quarto plano', `INSERT INTO platform_plans (tier) VALUES ('bronze')`],
      ['ativo sem preço', `UPDATE platform_plans SET active = true WHERE tier = 'ouro'`],
      ['dois em destaque', `UPDATE platform_plans SET featured = true`],
    ]) {
      await client.query('SAVEPOINT probe');
      try {
        await client.query(sql);
        console.log(`${label}: ACEITO (errado)`);
      } catch (error) {
        console.log(`${label}: recusado (${error.code})`);
      }
      await client.query('ROLLBACK TO SAVEPOINT probe');
    }
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
