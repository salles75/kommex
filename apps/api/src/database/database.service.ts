import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { environment } from '../config/environment';
import * as schema from './schema';

function poolConfig(connectionString: string): ConstructorParameters<typeof Pool>[0] {
  const host = new URL(connectionString).hostname;
  const supabase = host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com');
  return supabase ? { connectionString, ssl: { rejectUnauthorized: false } } : { connectionString };
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool = new Pool(poolConfig(environment().DATABASE_URL));
  readonly db: NodePgDatabase<typeof schema> = drizzle(this.pool, { schema });

  async onModuleInit(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock(hashtext('kommex_api_migrations'))");
      await client.query(`
        CREATE TABLE IF NOT EXISTS app_schema_migrations (
          name text PRIMARY KEY,
          checksum text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);

      const directory = join(__dirname, 'migrations');
      const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
      this.logger.log(`Scanning ${files.length} migrations`);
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
          this.logger.log(`Applied migration ${file}`);
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext('kommex_api_migrations'))");
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
