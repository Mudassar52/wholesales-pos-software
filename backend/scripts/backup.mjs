// Operator-only utility. Restores only into an empty database with identical migrations.
import 'dotenv/config';
import pg from 'pg';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createGzip, createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
const [command, file, confirmation] = process.argv.slice(2);
const dir = resolve(process.env.BACKUP_DIR || 'backups');
const quote = (s) => '"' + s.replaceAll('"', '""') + '"';
async function hash(path) {
  const h = createHash('sha256');
  for await (const chunk of fs.createReadStream(path)) h.update(chunk);
  return h.digest('hex');
}
async function manifest(db) {
  const tables = (
    await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('TrackingSession','TrackingLocation') AND tablename NOT LIKE '\\_prisma%' ORDER BY CASE tablename WHEN 'User' THEN 0 WHEN 'Shop' THEN 1 WHEN 'Order' THEN 2 ELSE 3 END,tablename",
    )
  ).rows.map((x) => x.tablename);
  const migrations = (
    await db.query(
      'SELECT migration_name,checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
  assert(
    tables.includes('StockMove') && tables.includes('User') && migrations.length,
    'Migrate the database to v17 or later first',
  );
  return { format: 1, tables, migrations };
}
async function* snapshot(db) {
  const info = await manifest(db);
  yield JSON.stringify(info) + '\n';
  for (const table of info.tables) {
    const source = quote(table);
    const order = table === 'User' ? ' ORDER BY "tenantId" NULLS FIRST' : '';
    await db.query(
      'DECLARE copyrows NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS body FROM ' +
        source +
        ' t' +
        order,
    );
    let n = 0;
    for (;;) {
      const { rows } = await db.query('FETCH 250 FROM copyrows');
      if (!rows.length) break;
      for (const r of rows) {
        yield JSON.stringify({ table, row: r.body }) + '\n';
        n++;
      }
    }
    await db.query('CLOSE copyrows');
    yield JSON.stringify({ table, count: n }) + '\n';
  }
  yield '{"end":true}\n';
}
async function readBackup(path, db) {
  const expected = fs.readFileSync(path + '.sha256', 'utf8').trim();
  assert.equal(await hash(path), expected, 'Backup checksum failed');
  const stream = fs.createReadStream(path).pipe(createGunzip());
  let info,
    index = 0,
    done = false,
    n = 0,
    records = 0,
    rows = [];
  async function flush(table) {
    if (db && rows.length) {
      const name = quote(table);
      await db.query(
        'INSERT INTO ' + name + ' SELECT * FROM json_populate_recordset(NULL::' + name + ', $1::json)',
        ['[' + rows.join(',') + ']'],
      );
    }
    rows = [];
  }
  for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
    const item = JSON.parse(line);
    if (!info) {
      info = item;
      assert.equal(info.format, 1);
      if (db) {
        assert.deepEqual(info, await manifest(db), 'Schema does not match the backup');
        for (const table of ['TrackingSession','TrackingLocation']) {
          const name=quote(table);
          await db.query('LOCK TABLE '+name+' IN ACCESS EXCLUSIVE MODE NOWAIT');
          assert.equal((await db.query('SELECT 1 FROM '+name+' LIMIT 1')).rowCount,0,'Target contains tracking data');
        }
        for (const table of info.tables) {
          const name = quote(table);
          await db.query('LOCK TABLE ' + name + ' IN ACCESS EXCLUSIVE MODE NOWAIT');
          assert.equal(
            (await db.query('SELECT 1 FROM ' + name + ' LIMIT 1')).rowCount,
            0,
            'Restore refused. Nonempty table ' + table,
          );
          await db.query('ALTER TABLE ' + name + ' DISABLE TRIGGER USER');
        }
      }
      continue;
    }
    assert(!done, 'Unexpected data at end');
    if (item.end) {
      assert.equal(index, info.tables.length);
      done = true;
      continue;
    }
    assert.equal(item.table, info.tables[index]);
    if (item.row) {
      JSON.parse(item.row);
      rows.push(item.row);
      records++;
      n++;
      if (rows.length === 250) await flush(item.table);
    } else {
      assert.equal(item.count, n);
      await flush(item.table);
      if (db) {
        const name = quote(item.table);
        assert.equal(Number((await db.query('SELECT count(*) n FROM ' + name)).rows[0].n), n);
        await db.query('ALTER TABLE ' + name + ' ENABLE TRIGGER USER');
        const seq =
          ['Payment', 'Audit', 'ChangeLog', 'StockMove'].includes(item.table) &&
          (
            await db.query("SELECT pg_get_serial_sequence($1,'id') s", [name]).catch((e) => {
              throw e;
            })
          ).rows[0]?.s;
        if (seq)
          await db.query('SELECT setval($1,coalesce(max(id),1),max(id) IS NOT NULL) FROM ' + name, [seq]);
      }
      n = 0;
      index++;
    }
  }
  assert(done, 'Backup is incomplete');
  assert.equal(await hash(path), expected, 'Backup changed during verification');
  return records;
}
async function main() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (command === 'history') {
    for (const name of fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.pos.gz'))
      .sort()
      .reverse())
      console.log(
        name,
        fs.statSync(join(dir, name)).size,
        fs.existsSync(join(dir, name + '.sha256')) ? 'checksum available' : 'incomplete',
      );
    return;
  }
  if (command === 'verify') {
    console.log('Verified records', await readBackup(file));
    return;
  }
  assert(
    ['create', 'restore'].includes(command),
    'Use create, history, verify FILE or restore FILE TARGET_DATABASE',
  );
  const target = command === 'restore';
  const connectionString = target ? process.env.RESTORE_DATABASE_URL : process.env.DATABASE_URL;
  assert(connectionString, 'Set the database URL');
  const db = new pg.Client({ connectionString });
  await db.connect();
  try {
    await db.query(target ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query('SET LOCAL search_path TO public');
    if (target) {
      const actual = (await db.query('SELECT current_database() name')).rows[0].name;
      assert(
        confirmation === actual && actual !== 'postgres' && connectionString !== process.env.DATABASE_URL,
        'Confirm the exact name of a separate empty target',
      );
      await readBackup(file);
      await db.query('SET CONSTRAINTS ALL IMMEDIATE');
      const count = await readBackup(file, db);
      await db.query('COMMIT');
      console.log('Restored and verified records', count);
    } else {
      const filename = join(
        dir,
        new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID().slice(0, 8) + '.pos.gz',
      );
      const tmp = filename + '.part';
      await pipeline(snapshot(db), createGzip(), fs.createWriteStream(tmp, { flags: 'wx', mode: 0o600 }));
      await db.query('COMMIT');
      fs.writeFileSync(tmp + '.sha256', await hash(tmp), { mode: 0o600, flag: 'wx' });
      const count = await readBackup(tmp);
      fs.renameSync(tmp + '.sha256', filename + '.sha256');
      fs.renameSync(tmp, filename);
      console.log('Created and verified', filename, count);
    }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
}
main().catch((e) => {
  console.error('Backup operation failed.', e.message);
  process.exitCode = 1;
});
