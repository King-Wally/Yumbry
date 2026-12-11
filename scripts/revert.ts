// Undoes the newest migration applied to DATABASE_URL (`bun run db:revert`), for development:
// Drizzle has no down migrations, so the undo SQL is written by hand in drizzle/down/<tag>.sql.
// The undo and the removal from Drizzle's history commit together. Pass --force when the recorded
// migration isn't the local file of the same position (it was edited or regenerated since).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { readMigrationFiles } from 'drizzle-orm/migrator';

// The same lock as migrate.ts, so a revert never runs alongside a start.
const LOCK_KEY = 7_291_684_201;

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (process.env.NODE_ENV === 'production')
	throw new Error('db:revert refuses to run in production');
const force = process.argv.includes('--force');

const folder = fileURLToPath(new URL('../drizzle', import.meta.url));
const journal: { entries: { idx: number; tag: string }[] } = JSON.parse(
	readFileSync(`${folder}/meta/_journal.json`, 'utf8')
);
const migrations = readMigrationFiles({ migrationsFolder: folder });

const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
	await sql`select pg_advisory_lock(${LOCK_KEY})`;
	const recorded = await sql<{ id: number; hash: string }[]>`
		select id, hash from drizzle.__drizzle_migrations order by created_at`.catch(() => []);
	if (recorded.length === 0) throw new Error('No migration has been applied.');

	// Migrations are applied in journal order, so the newest row is the journal entry at its position.
	const last = recorded[recorded.length - 1];
	const position = recorded.length - 1;
	const entry = journal.entries[position];
	if (!entry)
		throw new Error(`The database has ${recorded.length} migrations; drizzle/ has fewer.`);
	if (migrations[position].hash !== last.hash && !force) {
		throw new Error(
			`The applied ${entry.tag} differs from drizzle/${entry.tag}.sql (edited or regenerated). ` +
				'Run again with --force to undo it with the local undo SQL anyway.'
		);
	}

	const downFile = `${folder}/down/${entry.tag}.sql`;
	if (!existsSync(downFile)) throw new Error(`No undo SQL for ${entry.tag}: write ${downFile}.`);

	await sql.begin(async (tx) => {
		await tx.unsafe(readFileSync(downFile, 'utf8'));
		await tx`delete from drizzle.__drizzle_migrations where id = ${last.id}`;
	});
	console.log(`Reverted ${entry.tag}.`);
} finally {
	await sql`select pg_advisory_unlock(${LOCK_KEY})`.catch(() => {});
	await sql.end();
}
