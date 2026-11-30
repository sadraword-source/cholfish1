// Consistent online SQLite backup using Node's built-in node:sqlite.
// Usage: node deploy/backup-db.mjs <source.db> <destination.db>
// Requires Node.js >= 22.16 (sqlite.backup API).
import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const [source, destination] = process.argv.slice(2);

if (!source || !destination) {
  console.error('usage: node deploy/backup-db.mjs <source.db> <destination.db>');
  process.exit(2);
}

if (!fs.existsSync(source)) {
  console.log(`[backup] source database not found, nothing to back up: ${source}`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(destination), { recursive: true });

const db = new DatabaseSync(source, { timeout: 5000 });
try {
  const pages = await backup(db, destination);
  console.log(`[backup] ok: ${destination} (${pages} pages)`);
} finally {
  db.close();
}
