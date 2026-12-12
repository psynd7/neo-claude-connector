'use strict';
// End-to-end tests: start the server over stdio, call every tool.
// test/fixtures/library was written by NEO 2.0.2's own file code (main.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { spawn } = require('node:child_process');

let child, lib, nextId = 1;
const pending = new Map();

// A minimal MCP client: JSON-RPC 2.0, one message per line over stdio.
function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

before(async () => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-lib-'));
  fs.cpSync(path.join(__dirname, 'fixtures', 'library'), lib, { recursive: true });
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, NEO_LIBRARY_DIR: lib, NEO_ALLOW_WRITES: 'true' },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      const p = pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
    }
  });
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.serverInfo.name, 'neo-library');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
});

after(() => {
  child.stdin.end();
  fs.rmSync(lib, { recursive: true, force: true });
});

async function call(name, args = {}) {
  const r = await rpc('tools/call', { name, arguments: args });
  return { error: !!r.isError, text: r.content[0].text };
}

test('lists all eight tools', async () => {
  const { tools } = await rpc('tools/list', {});
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'neo_add_chapter', 'neo_create_book', 'neo_get_book', 'neo_list_books', 'neo_read_chapter',
    'neo_read_manuscript', 'neo_read_notes', 'neo_search',
  ]);
});

test('lists shelves and books', async () => {
  const r = JSON.parse((await call('neo_list_books')).text);
  const books = r.shelves[0].books;
  assert.equal(r.shelves[0].shelf, 'Works in Progress');
  assert.deepEqual(books.map((b) => b.title), ['The Long Climb', 'Down Below']);
  assert.equal(books[1].format, 'screenplay');
  assert.equal(books[0].wordGoal, 90000);
});

test('table of contents follows NEO chapter kinds and titles', async () => {
  const r = JSON.parse((await call('neo_get_book', { book: 'long climb' })).text);
  assert.deepEqual(r.chapters.map((c) => c.heading), ['Prologue', 'Chapter 1 — The Stairs', 'Chapter 2']);
});

test('reads footnotes, placeholders, scene breaks and italics', async () => {
  const t = (await call('neo_read_manuscript', { book: 'The Long Climb' })).text;
  assert.match(t, /The silo hummed\.\[\^1\] Nobody slept\./);
  assert.match(t, /\[\^1\] Based on the 1962 plans\./);
  assert.match(t, /stairs\[⚑ check how many stairs\]/);
  assert.match(t, /\*\*\*\nMorning came \*late\*\./);
});

test('lays out a screenplay', async () => {
  const t = (await call('neo_read_chapter', { book: 'Down Below', chapter: '1' })).text;
  assert.match(t, /INT\. SILO - NIGHT/);
  assert.match(t, / {20}JULIETTE/);
  assert.match(t, /CUT TO:/);
});

test('reads notes, chapter notes pages, cards, placeholders and darlings', async () => {
  const t = (await call('neo_read_notes', { book: 'The Long Climb' })).text;
  for (const s of ['Theme: hope under pressure.', 'Research stair counts.', 'Juliette starts climbing',
    'section 1: Counting scene', 'Maybe a flashback here', '[open] Chapter 1 — The Stairs: check how many stairs', 'A cut line about rust.']) {
    assert.ok(t.includes(s), 'missing: ' + s);
  }
});

test('searches the library', async () => {
  const r = JSON.parse((await call('neo_search', { query: 'door' })).text);
  assert.equal(r.matches, 1);
  assert.equal(r.hits[0].where, 'Chapter 2 (position 3)');
});

test('adds a chapter in a form NEO reads, never touching existing ones', async () => {
  const meta = JSON.parse((await call('neo_get_book', { book: 'The Long Climb' })).text);
  const dir = path.join(lib, meta.id, 'chapters');
  const before = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  const r = JSON.parse((await call('neo_add_chapter', { book: 'The Long Climb', title: 'The Top', text: 'Wind.\n***\nShe *finally* looked out.' })).text);
  assert.equal(r.added.heading, 'Chapter 3 — The Top');
  assert.equal(fs.readFileSync(path.join(dir, r.added.id + '.html'), 'utf8'),
    '<p>Wind.</p><p class="scene-break">***</p><p>She <em>finally</em> looked out.</p>');
  for (const [f, html] of Object.entries(before)) assert.equal(fs.readFileSync(path.join(dir, f), 'utf8'), html);
  const book = JSON.parse(fs.readFileSync(path.join(lib, meta.id, 'book.json'), 'utf8'));
  assert.equal(book.chapterOrder.at(-1), r.added.id);
  assert.ok(fs.existsSync(path.join(lib, meta.id, 'book.json.bak')));
});

test('unknown book gives a helpful error', async () => {
  const r = await call('neo_get_book', { book: 'nothing like this' });
  assert.ok(r.error);
  assert.match(r.text, /neo_list_books/);
});

test('rejects bad arguments clearly', async () => {
  const r = await call('neo_read_manuscript', { book: 'The Long Climb', from_chapter: 'two' });
  assert.ok(r.error);
  assert.match(r.text, /from_chapter.*number/);
});

test('refuses to add chapters when writing is off', async () => {
  const off = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, NEO_LIBRARY_DIR: lib, NEO_ALLOW_WRITES: 'false' }, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const out = await new Promise((resolve) => {
    let b = '';
    off.stdout.on('data', (d) => { b += d; if (b.includes('"id":2')) resolve(b); });
    off.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
    off.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'neo_add_chapter', arguments: { book: 'The Long Climb', text: 'x' } } }) + '\n');
  });
  off.stdin.end();
  assert.match(out, /Writing is turned off/);
});

test('creates a book on a shelf, then adds chapters to it', async () => {
  const r = JSON.parse((await call('neo_create_book', { title: 'Claude Sync Test' })).text);
  assert.match(r.created.id, /^book-claude-sync-test-[a-z0-9]+-[a-z0-9]+$/);
  assert.equal(r.created.author, 'Paul Sinyinda');
  assert.equal(r.created.shelf, 'Works in Progress');
  const dir = path.join(lib, r.created.id);
  for (const f of ['book.json', 'notes.html', 'outline.html', 'darlings.json', 'stickies.json']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.ok(fs.statSync(path.join(dir, 'chapters')).isDirectory());
  const library = JSON.parse(fs.readFileSync(path.join(lib, 'library.json'), 'utf8'));
  assert.equal(library.shelves[0].bookIds[0], r.created.id);
  assert.ok(fs.existsSync(path.join(lib, 'library.json.bak')));
  assert.match(fs.readFileSync(path.join(lib, '_catalog.txt'), 'utf8'), /Claude Sync Test {2}— {2}book-claude-sync-test-/);
  const ch = JSON.parse((await call('neo_add_chapter', { book: 'Claude Sync Test', title: 'Hello', text: 'First line.' })).text);
  assert.equal(ch.added.heading, 'Chapter 1 — Hello');
  const list = JSON.parse((await call('neo_list_books')).text);
  assert.equal(list.shelves[0].books[0].title, 'Claude Sync Test');
});

test('creating a book on a new shelf makes the shelf', async () => {
  const r = JSON.parse((await call('neo_create_book', { title: 'Shelf Test', shelf: 'Experiments', author: 'Someone' })).text);
  assert.equal(r.created.shelf, 'Experiments');
  const library = JSON.parse(fs.readFileSync(path.join(lib, 'library.json'), 'utf8'));
  assert.deepEqual(library.shelves.find((s) => s.name === 'Experiments').bookIds, [r.created.id]);
});

// One tools/call against a fresh server with its own environment.
function oneCall(env, name, args) {
  const c = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  return new Promise((resolve) => {
    let b = '';
    c.stdout.on('data', (d) => {
      b += d;
      const line = b.split('\n').find((l) => l.includes('"id":2'));
      if (line) { c.stdin.end(); resolve(JSON.parse(line).result); }
    });
    c.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
    c.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args || {} } }) + '\n');
  });
}

test("finds NEO Pocket's iCloud library when the setting is left unfilled", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-home-'));
  const pocket = path.join(home, 'Library', 'Mobile Documents', 'iCloud~com~hughhowey~neo~pocket', 'Documents', 'NEO Library');
  fs.cpSync(path.join(__dirname, 'fixtures', 'library'), pocket, { recursive: true });
  const r = await oneCall({ HOME: home, USERPROFILE: home, NEO_LIBRARY_DIR: '${user_config.library_dir}' }, 'neo_list_books');
  fs.rmSync(home, { recursive: true, force: true });
  assert.ok(!r.isError, r.content[0].text);
  assert.equal(JSON.parse(r.content[0].text).library, pocket);
});

test('accepts the folder above the library in the setting', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-parent-'));
  fs.cpSync(path.join(__dirname, 'fixtures', 'library'), path.join(parent, 'NEO Library'), { recursive: true });
  const r = await oneCall({ NEO_LIBRARY_DIR: parent }, 'neo_list_books');
  fs.rmSync(parent, { recursive: true, force: true });
  assert.equal(JSON.parse(r.content[0].text).library, path.join(parent, 'NEO Library'));
});

test('a missing library says where it looked', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-empty-'));
  const r = await oneCall({ HOME: home, USERPROFILE: home, NEO_LIBRARY_DIR: '' }, 'neo_list_books');
  fs.rmSync(home, { recursive: true, force: true });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /Looked for library\.json in/);
  assert.match(r.content[0].text, /iCloud~com~hughhowey~neo~pocket/);
});
