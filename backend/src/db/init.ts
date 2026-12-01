import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import type { Connection } from 'mysql2/promise';
import 'dotenv/config';
import { config } from '../config';
import { seed } from './seed';

/**
 * `CREATE TABLE IF NOT EXISTS` never adds columns to a table that already
 * exists, so additive changes to the schema live here. Re-running `db:init`
 * therefore upgrades an existing database instead of only fresh ones.
 */
async function applyMigrations(connection: Connection): Promise<void> {
  const columns: Array<{ table: string; column: string; definition: string }> = [
    { table: 'users', column: 'avatar_path', definition: 'VARCHAR(255) NULL AFTER bio' },
  ];

  for (const { table, column, definition } of columns) {
    try {
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
      console.log(`[db] added column ${table}.${column}`);
    } catch (error) {
      // ER_DUP_FIELDNAME means the column is already there — nothing to do.
      if ((error as { code?: string }).code !== 'ER_DUP_FIELDNAME') throw error;
    }
  }
}

/**
 * Creates the database (if needed), applies schema.sql, then seeds demo data.
 * Run from the backend folder: `npm run db:init`
 */
async function main(): Promise<void> {
  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
  });

  try {
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } catch (error) {
    const code = (error as { code?: string }).code;
    // Hosted MySQL users often cannot create databases, but the database is
    // usually provisioned already. Continue and let USE surface a real error.
    if (code !== 'ER_DBACCESS_DENIED_ERROR' && code !== 'ER_ACCESS_DENIED_ERROR') throw error;
    console.warn(`[db] cannot create database (${code}); trying the existing one`);
  }
  await connection.query(`USE \`${config.db.database}\``);
  console.log(`[db] using database \`${config.db.database}\``);

    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await connection.query(schema);
    console.log('[db] schema applied');

    await applyMigrations(connection);
  } finally {
    await connection.end();
  }

  await seed();
}

main()
  .then(async () => {
    const { pool } = await import('./pool');
    await pool.end();
    console.log('[db] done — you can start the API now.');
  })
  .catch(async (error) => {
    console.error('[db] initialisation failed:', error);
    process.exitCode = 1;
    try {
      const { pool } = await import('./pool');
      await pool.end();
    } catch {
      /* ignore */
    }
  });
