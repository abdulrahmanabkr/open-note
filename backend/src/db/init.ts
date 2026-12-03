import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import 'dotenv/config';
import { config } from '../config';
import { seed } from './seed';

/**
 * `CREATE TABLE IF NOT EXISTS` never adds columns to a table that already
 * exists, so additive changes to the schema live here. Re-running `db:init`
 * therefore upgrades an existing database instead of only fresh ones.
 */
async function addColumn(
  connection: Connection,
  table: string,
  column: string,
  definition: string,
): Promise<boolean> {
  try {
    await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    console.log(`[db] added column ${table}.${column}`);
    return true;
  } catch (error) {
    // ER_DUP_FIELDNAME means the column is already there — nothing to do.
    if ((error as { code?: string }).code !== 'ER_DUP_FIELDNAME') throw error;
    return false;
  }
}

async function columnDataType(connection: Connection, table: string, column: string): Promise<string | null> {
  const [rows] = await connection.query<Array<RowDataPacket & { DATA_TYPE: string }>>(
    `SELECT DATA_TYPE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [table, column],
  );
  return rows[0]?.DATA_TYPE?.toLowerCase() ?? null;
}

async function addUniqueIndex(
  connection: Connection,
  table: string,
  index: string,
  definition: string,
): Promise<void> {
  try {
    await connection.query(`ALTER TABLE \`${table}\` ADD UNIQUE INDEX \`${index}\` (${definition})`);
    console.log(`[db] added unique index ${table}.${index}`);
  } catch (error) {
    // ER_DUP_KEYNAME means the index is already there — nothing to do.
    if ((error as { code?: string }).code !== 'ER_DUP_KEYNAME') throw error;
  }
}

async function applyMigrations(connection: Connection): Promise<void> {
  await addColumn(connection, 'users', 'avatar_path', 'VARCHAR(255) NULL AFTER bio');

  const addedEmailVerified = await addColumn(
    connection,
    'users',
    'email_verified',
    'TINYINT(1) NOT NULL DEFAULT 0 AFTER avatar_path',
  );
  await addColumn(connection, 'users', 'email_verification_token', 'VARCHAR(64) NULL AFTER email_verified');
  await addColumn(
    connection,
    'users',
    'email_verification_expires',
    'BIGINT UNSIGNED NULL AFTER email_verification_token',
  );
  await addColumn(
    connection,
    'users',
    'email_verification_sent_at',
    'BIGINT UNSIGNED NULL AFTER email_verification_expires',
  );

  await addColumn(connection, 'users', 'notify_email', 'TINYINT(1) NOT NULL DEFAULT 1 AFTER email_verification_sent_at');
  await addColumn(connection, 'users', 'notify_telegram', 'TINYINT(1) NOT NULL DEFAULT 1 AFTER notify_email');
  await addColumn(connection, 'users', 'telegram_chat_id', 'BIGINT NULL AFTER notify_telegram');
  await addColumn(connection, 'users', 'telegram_username', 'VARCHAR(64) NULL AFTER telegram_chat_id');
  await addColumn(connection, 'users', 'telegram_link_token', 'VARCHAR(64) NULL AFTER telegram_username');
  await addColumn(connection, 'users', 'telegram_link_expires', 'BIGINT UNSIGNED NULL AFTER telegram_link_token');
  await addColumn(connection, 'users', 'telegram_link_sent_at', 'BIGINT UNSIGNED NULL AFTER telegram_link_expires');
  await addColumn(connection, 'users', 'telegram_linked_at', 'BIGINT UNSIGNED NULL AFTER telegram_link_sent_at');
  await addUniqueIndex(connection, 'users', 'uq_users_telegram_chat', '`telegram_chat_id`');

  // Verification timestamps are stored as Unix seconds so expiry and resend
  // cooldowns are immune to MySQL/Node timezone differences. Early development
  // builds used TIMESTAMP columns; convert them if they are still present.
  for (const column of ['email_verification_expires', 'email_verification_sent_at']) {
    const dataType = await columnDataType(connection, 'users', column);
    if (dataType && dataType !== 'bigint') {
      await connection.query(`ALTER TABLE \`users\` MODIFY COLUMN \`${column}\` BIGINT UNSIGNED NULL`);
      await connection.query(`UPDATE \`users\` SET \`${column}\` = NULL`);
      console.log(`[db] converted users.${column} to Unix seconds`);
    }
  }

  if (addedEmailVerified) {
    // Accounts that existed before email verification was introduced must keep
    // working, so treat them as already verified.
    await connection.query('UPDATE users SET email_verified = 1');
    console.log('[db] marked existing accounts as email-verified');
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
