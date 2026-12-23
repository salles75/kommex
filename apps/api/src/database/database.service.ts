import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import { environment } from '../config/environment';
import { thisMachine } from '../tenants/base-computer';
import * as schema from './schema';

export function poolConfig(connectionString: string): ConstructorParameters<typeof Pool>[0] {
  const host = new URL(connectionString).hostname;
  const supabase = host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com');
  // O pooler de sessão do Supabase aceita poucos clientes. Sem teto, o padrão 10
  // da API mais o painel estoura o limite e a criação de empresa falha.
  return supabase
    ? { connectionString, ssl: { rejectUnauthorized: false }, max: 4, idleTimeoutMillis: 10_000 }
    : { connectionString };
}

export async function applySqlMigrations(client: PoolClient, logger: Logger): Promise<void> {
  await client.query("SELECT pg_advisory_lock(hashtext('kommex_api_migrations'))");
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_schema_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const directory = join(__dirname, 'migrations');
    const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
    logger.log(`Scanning ${files.length} migrations`);
    for (const file of files) {
      const sql = await readFile(join(directory, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const applied = await client.query<{ checksum: string }>(
        'SELECT checksum FROM app_schema_migrations WHERE name = $1',
        [file],
      );
      if (applied.rowCount) {
        if (applied.rows[0]?.checksum !== checksum) {
          throw new Error(`Applied migration ${file} was modified`);
        }
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO app_schema_migrations(name, checksum) VALUES ($1, $2)', [
          file,
          checksum,
        ]);
        await client.query('COMMIT');
        logger.log(`Applied migration ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('kommex_api_migrations'))");
  }
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private poolInstance: Pool;
  private dbInstance: NodePgDatabase<typeof schema>;

  constructor() {
    const pool = new Pool(poolConfig(environment().DATABASE_URL));
    this.poolInstance = pool;
    this.dbInstance = drizzle(pool, { schema });
    this.bind(pool);
  }

  get pool(): Pool {
    return this.poolInstance;
  }

  get db(): NodePgDatabase<typeof schema> {
    return this.dbInstance;
  }

  async onModuleInit(): Promise<void> {
    await this.migrate();
  }

  async onModuleDestroy(): Promise<void> {
    await this.poolInstance.end();
  }

  async disconnect(): Promise<void> {
    await this.poolInstance.end();
  }

  async reconnect(): Promise<void> {
    const pool = new Pool(poolConfig(environment().DATABASE_URL));
    this.bind(pool);
    this.poolInstance = pool;
    this.dbInstance = drizzle(pool, { schema });
    await this.migrate();
  }

  private bind(pool: Pool): void {
    pool.on('connect', (client) => {
      void thisMachine()
        .then((machine) => client.query(`SELECT set_config('kommex.device_id', $1, false)`, [machine.machineId]))
        .catch(() => undefined);
    });
  }

  private async migrate(): Promise<void> {
    const client = await this.poolInstance.connect();
    try {
      await applySqlMigrations(client, this.logger);
    } finally {
      client.release();
    }
  }
}
