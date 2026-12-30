import { Sequelize } from 'sequelize';
import fs from 'fs';
import path from 'path';
import { config } from './config.js';

const isTestEnv =
  process.env.NODE_ENV === 'test' ||
  Boolean(process.env.NODE_TEST_CONTEXT) ||
  (typeof process.argv[1] === 'string' && process.argv[1].endsWith('.test.js'));

if (isTestEnv && !process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}

let storage = config.sqliteStorage;
if (isTestEnv) {
  storage = process.env.TEST_SQLITE_STORAGE || './data/test.sqlite';
}

if (storage !== ':memory:') {
  const dir = path.dirname(path.resolve(storage));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: storage,
  logging: false,
  pool: {
    max: 1, // Single connection for SQLite prevents concurrency locks & memory DB isolation issues
    min: 1,
    idle: 10000,
    acquire: 30000
  },
  transactionType: 'IMMEDIATE',
  retry: {
    max: 3
  }
});

let txQueue = Promise.resolve();

/**
 * Serialize SQLite write transactions inside this process to avoid SQLITE_BUSY
 * deadlocks/dropped connections when multiple requests hit pool.max=1 concurrently.
 */
export function runSerializedTransaction(callback) {
  const result = txQueue.then(() =>
    sequelize.transaction(async (t) => callback(t))
  );
  // Keep the queue alive even if one transaction rejects
  txQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

export async function initDatabase(force = false) {
  await sequelize.query('PRAGMA foreign_keys = ON;');
  await sequelize.query('PRAGMA busy_timeout = 5000;');
  await sequelize.sync({ force });
  return sequelize;
}
