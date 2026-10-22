import fs from 'node:fs';
import postgres from 'postgres';

const file = process.argv[2];
if (!file) throw new Error('Specify migration file');
const sqlText = fs.readFileSync(file, 'utf-8');
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
console.log('Running migration:', file);
await sql.unsafe(sqlText);
console.log('Migration OK');
await sql.end();
