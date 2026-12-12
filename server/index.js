#!/usr/bin/env node
// NEO Library connector for Claude — an MCP server that reads (and, if allowed,
// adds chapters to) the plain-file library of NEO, Hugh Howey's writing app.
// NEO: https://hughhowey.com/neo/ · https://github.com/hughhowey/neo
// This connector: https://github.com/psynd7/neo-claude-connector (MIT, Paul Sinyinda)
//
// Library layout (from NEO's main.js):
//   <library>/library.json              shelves, author name, settings
//   <library>/book-*/book.json          title, author, chapterOrder, chapterTitles, chapterKinds, notes…
//   <library>/book-*/chapters/<id>.html one chapter, <p> paragraphs, <p class="scene-break">***</p>
//   <library>/book-*/notes.html, outline.html, darlings.json, stickies.json

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Server, schema: z } = require('./mcp.js'); // no outside packages: see server/mcp.js

// ---------------------------------------------------------------- config

function expandHome(p) {
  if (!p) return p;
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

// A value the host left unfilled ("${user_config.library_dir}") counts as empty.
function configured(v) {
  const t = String(v || '').trim();
  return t && !/^\$\{.*\}$/.test(t) ? expandHome(t) : '';
}

const isLibrary = (dir) => { try { return fs.existsSync(path.join(dir, 'library.json')); } catch { return false; } };

// Every place a NEO library may be, best first, with where each idea came from.
function libraryCandidates() {
  const home = os.homedir();
  const out = [];
  const add = (dir, why) => { if (dir && !out.some((c) => c.dir === dir)) out.push({ dir, why }); };
  const set = configured(process.env.NEO_LIBRARY_DIR);
  if (set) {
    add(set, 'the connector setting');
    // the folder above the library chosen by mistake (e.g. iCloud's Documents)
    add(path.join(set, 'NEO Library'), 'inside the connector setting');
  }
  // NEO remembers a custom library folder (including NEO Pocket's iCloud one)
  // in its own settings.json: File → Library Folder…
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  for (const s of [
    path.join(home, 'Library', 'Application Support', 'NEO', 'settings.json'),
    path.join(home, 'Library', 'Application Support', 'neo', 'settings.json'),
    path.join(appData, 'NEO', 'settings.json'),
    path.join(appData, 'neo', 'settings.json'),
    path.join(home, '.config', 'NEO', 'settings.json'),
    path.join(home, '.config', 'neo', 'settings.json'),
  ]) {
    try {
      const v = JSON.parse(fs.readFileSync(s, 'utf8'));
      if (v && typeof v.libraryDir === 'string' && v.libraryDir) add(v.libraryDir, "NEO's own settings");
    } catch { /* not there */ }
  }
  // NEO Pocket (iPhone / iPad) shares its books through this iCloud Drive folder
  const pocket = path.join(home, 'Library', 'Mobile Documents', 'iCloud~com~hughhowey~neo~pocket', 'Documents');
  add(path.join(pocket, 'NEO Library'), "NEO Pocket's iCloud Drive folder");
  add(pocket, "NEO Pocket's iCloud Drive folder");
  add(path.join(home, 'Documents', 'NEO Library'), "NEO's default folder");
  add(path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'NEO Library'), 'iCloud Drive');
  add(path.join(home, 'NEO Library'), 'the home folder');
  add(path.join(home, 'OneDrive', 'Documents', 'NEO Library'), 'OneDrive');
  return out;
}

function findLibrary() {
  const list = libraryCandidates();
  const hit = list.find((c) => isLibrary(c.dir));
  return hit ? hit.dir : (configured(process.env.NEO_LIBRARY_DIR) || list.find((c) => c.why === "NEO's default folder").dir);
}

// Looked up again before every tool call, so a library that appears later
// (iCloud still downloading, NEO moved it, the setting changed) is found
// without restarting Claude.
let LIB = findLibrary();
function refreshLibrary() { LIB = findLibrary(); }

const ALLOW_WRITES = /^(1|true|yes)$/i.test(String(process.env.NEO_ALLOW_WRITES || ''));

// ---------------------------------------------------------------- reading helpers

function safeName(name) {
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/\0]/.test(name)) {
    throw new Error('Invalid name: ' + name);
  }
  return name;
}

function readJSON(file, fallback) {
  for (const f of [file, file + '.bak']) {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* try next */ }
  }
  return fallback;
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

function libraryExists() {
  return fs.existsSync(LIB) && fs.statSync(LIB).isDirectory();
}

function requireLibrary() {
  if (libraryExists() && isLibrary(LIB)) return;
  const tried = libraryCandidates().map((c) => `  - ${c.dir}  (${c.why})`).join('\n');
  const mac = process.platform === 'darwin'
    ? '\nOn a Mac, if the folder is there but still not found, give Claude access to it: System Settings → Privacy & Security → Files and Folders (or Full Disk Access) → Claude. For NEO Pocket\'s iCloud folder, make sure it has downloaded (Finder → iCloud Drive → NEO Pocket → Download Now).'
    : '';
  throw new Error(`NEO library not found. Looked for library.json in:\n${tried}\n\nIn NEO, File → Library Folder… shows where yours is; put that folder in the connector's "NEO library folder" setting.${mac}`);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in ENTITIES ? ENTITIES[n.toLowerCase()] : m));
}

// Chapter HTML → readable text: one paragraph per line, scene breaks as ***,
// italics as *x* and bold as **x** so emphasis survives.
// opts.stickies: {sid: text} so a ⚑ placeholder shows its note inline.
// opts.script: lay out screenplay lines (sp-* classes) Fountain-style.
// Footnotes (<span class="fn" data-note="…">) become [^n] with the notes listed after.
function htmlToText(html, opts = {}) {
  if (!html) return '';
  let s = String(html).replace(/​/g, '');
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  const notes = [];
  s = s.replace(/<span[^>]*class="[^"]*\bfn\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, (m) => {
    const n = (m.match(/data-note="([^"]*)"/) || [])[1] || '';
    notes.push(decode(n));
    return `[^${notes.length}]`;
  });
  s = s.replace(/<span[^>]*class="[^"]*\bph-mark\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, (m) => {
    const sid = (m.match(/data-sid="([^"]*)"/) || [])[1];
    const note = sid && opts.stickies && opts.stickies[sid];
    return note ? `[⚑ ${note}]` : '[⚑]';
  });
  if (opts.script) {
    s = s.replace(/<p([^>]*)>([\s\S]*?)<\/p>/gi, (m, attrs, inner) => {
      const type = ((attrs.match(/class="[^"]*\bsp-(heading|character|paren|dialogue|transition|shot)\b/) || [])[1]) || 'action';
      const body = inner.replace(/<br\s*\/?>/gi, ' ');
      if (type === 'heading') return `<p>\n${body.toUpperCase()}</p>`;
      if (type === 'character') return `<p>\n                    ${body.toUpperCase()}</p>`;
      if (type === 'paren') return `<p>                ${body}</p>`;
      if (type === 'dialogue') return `<p>          ${body}</p>`;
      if (type === 'transition') return `<p>\n                                        ${body.toUpperCase()}</p>`;
      if (type === 'shot') return `<p>\n${body.toUpperCase()}</p>`;
      return `<p>\n${body}</p>`;
    });
  }
  const out = htmlToTextCore(s, !!opts.script);
  return notes.length ? out + '\n\nFootnotes:\n' + notes.map((n, i) => `[^${i + 1}] ${n}`).join('\n') : out;
}

function htmlToTextCore(s, keepIndent) {
  s = s.replace(/<p[^>]*class="[^"]*\bghost\b[^"]*"[^>]*>[\s\S]*?<\/p>/gi, ''); // outline guides, not prose
  s = s.replace(/<p[^>]*class="[^"]*\bscene-break\b[^"]*"[^>]*>[\s\S]*?<\/p>/gi, '\n***\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/?(em|i)(\s[^>]*)?>/gi, '*');
  s = s.replace(/<\/?(strong|b)(\s[^>]*)?>/gi, '**');
  s = s.replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '• ');
  s = s.replace(/<[^>]+>/g, '');
  s = decode(s);
  const tidy = keepIndent
    ? (l) => { const lead = (l.match(/^ */) || [''])[0]; return lead + l.slice(lead.length).replace(/[ \t ]+/g, ' ').trim(); }
    : (l) => l.replace(/[ \t ]+/g, ' ').trim();
  return s.split('\n').map(tidy).map((l) => (l.trim() ? l : '')).filter((l, i, a) => l || (a[i - 1] && a[i - 1] !== ''))
    .join('\n').replace(/\*\*\s*\*\*/g, '').replace(/(^|\s)\*\s*\*(?=\s|$)/g, '$1').trim();
}

function wordCount(text) {
  const m = String(text).replace(/\*+/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
  return m ? m.length : 0;
}

// Words as NEO counts prose: footnote markers and placeholder flags left out.
function proseWords(html) {
  const bare = String(html || '').replace(/<span[^>]*class="[^"]*\b(fn|ph-mark)\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '');
  return wordCount(htmlToText(bare));
}

// What a book's chapters need to read well: placeholder notes, script layout.
function bookCtx(id, meta) {
  const st = readJSON(path.join(LIB, id, 'stickies.json'), []);
  const stickies = {};
  if (Array.isArray(st)) for (const x of st) if (x && x.id) stickies[x.id] = (x.text || '').trim() + (x.resolved ? ' (resolved)' : '');
  return { stickies, script: meta.format === 'screenplay' };
}

function listBookIds() {
  requireLibrary();
  return fs.readdirSync(LIB).filter((d) => d.startsWith('book-') && fs.existsSync(path.join(LIB, d, 'book.json')));
}

function readMeta(bookId) {
  const meta = readJSON(path.join(LIB, safeName(bookId), 'book.json'), null);
  if (!meta) throw new Error('Could not read book.json for ' + bookId);
  meta.id = bookId;
  return meta;
}

const KINDS = ['chapter', 'part', 'prologue', 'epilogue', 'interlude', 'unnumbered', 'foreword', 'preface', 'introduction', 'afterword', 'acknowledgments'];
function kindOf(meta, chId) {
  const k = meta.chapterKinds && meta.chapterKinds[chId];
  if (k) return k;
  const order = meta.chapterOrder || [];
  if (order.length >= 2) {
    if (meta.prologue === chId && order[0] === chId) return 'prologue';
    if (meta.epilogue === chId && order[order.length - 1] === chId) return 'epilogue';
  }
  return 'chapter';
}

function chapterList(meta) {
  const order = meta.chapterOrder || [];
  let n = 0; let parts = 0;
  return order.map((chId, i) => {
    const kind = kindOf(meta, chId);
    if (kind === 'chapter') n++;
    else if (kind === 'part') { parts++; if (meta.restartNumbering) n = 0; }
    const title = ((meta.chapterTitles || {})[chId] || '').trim();
    let label;
    if (kind === 'chapter') label = meta.format === 'screenplay' ? (order.length > 1 ? `Script, part ${n}` : 'Script') : `Chapter ${n}`;
    else if (kind === 'part') label = `Part ${parts}`;
    else if (kind === 'unnumbered') label = title || 'Untitled';
    else label = kind[0].toUpperCase() + kind.slice(1);
    const heading = kind === 'unnumbered' || !title ? label : `${label} — ${title}`;
    return { position: i + 1, id: chId, kind, title, heading };
  });
}

function chapterHtml(bookId, chId) {
  return readText(path.join(LIB, safeName(bookId), 'chapters', safeName(chId) + '.html'));
}

function norm(s) {
  return String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Accept a folder id ("book-…") or a title (exact, then partial match).
function resolveBook(ref) {
  const ids = listBookIds();
  if (ids.includes(ref)) return ref;
  const metas = ids.map((id) => { try { return readMeta(id); } catch { return null; } }).filter(Boolean);
  const q = norm(ref);
  const exact = metas.filter((m) => norm(m.title) === q);
  if (exact.length === 1) return exact[0].id;
  const partial = metas.filter((m) => norm(m.title).includes(q) || norm(m.id).includes(q));
  if (partial.length === 1) return partial[0].id;
  const pool = exact.length ? exact : partial;
  if (pool.length > 1) throw new Error(`"${ref}" matches several books: ${pool.map((m) => `${m.title} (${m.id})`).join('; ')}. Use the book id.`);
  throw new Error(`No book matches "${ref}". Call neo_list_books to see the library.`);
}

// Accept a chapter id, a 1-based position, or a heading/title.
function resolveChapter(meta, ref) {
  const list = chapterList(meta);
  const s = String(ref).trim();
  const byId = list.find((c) => c.id === s);
  if (byId) return byId;
  if (/^\d+$/.test(s)) {
    const pos = list[+s - 1];
    if (pos) return pos;
    throw new Error(`This book has ${list.length} chapters; there is no position ${s}.`);
  }
  const q = norm(s);
  const hit = list.filter((c) => norm(c.heading) === q || norm(c.title) === q);
  if (hit.length === 1) return hit[0];
  const loose = list.filter((c) => norm(c.heading).includes(q));
  if (loose.length === 1) return loose[0];
  throw new Error(`No single chapter matches "${ref}". Use a position number or id from neo_get_book.`);
}

function json(obj) {
  return { content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] };
}
function text(t) {
  return { content: [{ type: 'text', text: t }] };
}
function fail(err) {
  return { isError: true, content: [{ type: 'text', text: String(err && err.message ? err.message : err) }] };
}
const safe = (fn) => async (args) => { try { refreshLibrary(); return await fn(args || {}); } catch (e) { return fail(e); } };

// ---------------------------------------------------------------- server

const VERSION = '1.3.0';
const server = new Server({ name: 'neo-library', title: 'NEO Library', version: VERSION });

server.registerTool('neo_list_books', {
  title: 'List NEO books',
  description: 'List every book and script in the NEO library, grouped by shelf, with title, author, chapter count, word count, word goal and last-modified date. Start here to find a book.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, safe(async () => {
  const lib = readJSON(path.join(LIB, 'library.json'), {}) || {};
  const ids = listBookIds();
  const books = {};
  for (const id of ids) {
    let meta; try { meta = readMeta(id); } catch { continue; }
    let words = 0;
    for (const ch of meta.chapterOrder || []) words += proseWords(chapterHtml(id, ch));
    books[id] = {
      id, title: meta.title || 'Untitled', subtitle: meta.subtitle || undefined, series: meta.series || undefined,
      author: meta.author || '', format: meta.format === 'screenplay' ? 'screenplay' : (meta.kind || 'book'),
      chapters: (meta.chapterOrder || []).length, words, wordGoal: meta.wordGoal || undefined, modified: meta.modified || '',
    };
  }
  const shelved = new Set();
  const shelves = (lib.shelves || []).map((s) => ({
    shelf: s.name || 'Shelf',
    books: (s.bookIds || []).filter((b) => books[b]).map((b) => { shelved.add(b); return books[b]; }),
  }));
  const loose = ids.filter((b) => !shelved.has(b) && books[b]).map((b) => books[b]);
  if (loose.length) shelves.push({ shelf: '(not on a shelf)', books: loose });
  return json({ library: LIB, author: lib.authorName || undefined, writesEnabled: ALLOW_WRITES, shelves });
}));

server.registerTool('neo_get_book', {
  title: 'Get NEO book details',
  description: 'Show one book\'s details and table of contents: each chapter\'s position, id, kind (chapter, part, prologue…), title and word count, plus the book\'s word goal and whether it has notes, an outline, darlings or chapter notes.',
  inputSchema: { book: z.string().describe('Book id (book-…) or title') },
  annotations: { readOnlyHint: true },
}, safe(async ({ book }) => {
  const id = resolveBook(book);
  const meta = readMeta(id);
  const dir = path.join(LIB, id);
  let total = 0;
  const chapters = chapterList(meta).map((c) => {
    const w = proseWords(chapterHtml(id, c.id));
    total += w;
    return { ...c, words: w, hasNote: !!(meta.chapterNotes && meta.chapterNotes[c.id]) };
  });
  const darlings = readJSON(path.join(dir, 'darlings.json'), []);
  return json({
    id, title: meta.title, subtitle: meta.subtitle, series: meta.series, author: meta.author,
    format: meta.format === 'screenplay' ? 'screenplay' : 'book', language: meta.language,
    created: meta.created, modified: meta.modified, words: total, wordGoal: meta.wordGoal || 0,
    notesWords: wordCount(htmlToText(readText(path.join(dir, 'notes.html')))),
    outlineWords: wordCount(htmlToText(readText(path.join(dir, 'outline.html')))),
    darlings: Array.isArray(darlings) ? darlings.length : 0,
    looseCards: Array.isArray(meta.looseCards) ? meta.looseCards.length : 0,
    chapters,
  });
}));

server.registerTool('neo_read_chapter', {
  title: 'Read a NEO chapter',
  description: 'Read one chapter of a book. Returns plain text by default (one paragraph per line, *** for scene breaks, *italics*), or the raw HTML NEO saves.',
  inputSchema: {
    book: z.string().describe('Book id or title'),
    chapter: z.string().describe('Chapter position (1 = first), chapter id (ch-…), or heading such as "Chapter 3" or "Prologue"'),
    format: z.enum(['text', 'html']).optional().describe('text (default) or html'),
  },
  annotations: { readOnlyHint: true },
}, safe(async ({ book, chapter, format }) => {
  const id = resolveBook(book);
  const meta = readMeta(id);
  const ch = resolveChapter(meta, chapter);
  const html = chapterHtml(id, ch.id);
  const body = format === 'html' ? html : htmlToText(html, bookCtx(id, meta));
  const note = meta.chapterNotes && meta.chapterNotes[ch.id];
  const noteText = note ? '\n\n[Chapter card note: ' + htmlToText(typeof note === 'string' ? note : (note.html || note.text || JSON.stringify(note))) + ']' : '';
  return text(`# ${ch.heading}  (position ${ch.position} of ${(meta.chapterOrder || []).length}, ${proseWords(html)} words)\n\n${body}${noteText}`);
}));

server.registerTool('neo_read_manuscript', {
  title: 'Read a NEO manuscript',
  description: 'Read a whole book (or a range of chapters) as continuous plain text with chapter headings. Long books are cut at max_chars; read the rest with from_chapter.',
  inputSchema: {
    book: z.string().describe('Book id or title'),
    from_chapter: z.number().int().min(1).optional().describe('First chapter position (default 1)'),
    to_chapter: z.number().int().min(1).optional().describe('Last chapter position (default: the end)'),
    max_chars: z.number().int().min(1000).max(2000000).optional().describe('Stop after about this many characters (default 200000)'),
  },
  annotations: { readOnlyHint: true },
}, safe(async ({ book, from_chapter, to_chapter, max_chars }) => {
  const id = resolveBook(book);
  const meta = readMeta(id);
  const list = chapterList(meta);
  const from = from_chapter || 1;
  const to = Math.min(to_chapter || list.length, list.length);
  const cap = max_chars || 200000;
  let out = `# ${meta.title || 'Untitled'}${meta.author ? ' — ' + meta.author : ''}\n`;
  let last = from - 1;
  const ctx = bookCtx(id, meta);
  for (const c of list.slice(from - 1, to)) {
    const piece = `\n\n## ${c.heading}\n\n${htmlToText(chapterHtml(id, c.id), ctx)}`;
    if (out.length + piece.length > cap && last >= from) {
      out += `\n\n[Stopped after chapter position ${last} of ${list.length} to stay under ${cap} characters. Continue with from_chapter: ${last + 1}.]`;
      return text(out);
    }
    out += piece;
    last = c.position;
  }
  return text(out);
}));

server.registerTool('neo_read_notes', {
  title: 'Read NEO notes, outline and darlings',
  description: 'Read a book\'s side material: the Notes page, the Outline page, chapter and section card notes, loose cards, sticky placeholders, and Darlings (passages the writer cut but kept).',
  inputSchema: {
    book: z.string().describe('Book id or title'),
    which: z.enum(['all', 'notes', 'outline', 'cards', 'darlings', 'stickies']).optional().describe('Which part to read (default all)'),
  },
  annotations: { readOnlyHint: true },
}, safe(async ({ book, which }) => {
  const id = resolveBook(book);
  const meta = readMeta(id);
  const dir = path.join(LIB, id);
  const w = which || 'all';
  const tabs = meta.tabNames || {};
  const parts = [];
  const asText = (v) => (typeof v === 'string' ? htmlToText(v) : v && (v.html || v.text) ? htmlToText(v.html || v.text) : JSON.stringify(v));
  if (w === 'all' || w === 'notes') parts.push(`## ${tabs.notes || 'Notes'}\n\n${htmlToText(readText(path.join(dir, 'notes.html'))) || '(empty)'}`);
  if (w === 'all' || w === 'outline') parts.push(`## ${tabs.outline || 'Outline'}\n\n${htmlToText(readText(path.join(dir, 'outline.html'))) || '(empty)'}`);
  const list = chapterList(meta);
  const headingOf = (chId) => { const c = list.find((x) => x.id === chId); return c ? c.heading : 'a chapter no longer in the book'; };
  if (w === 'all' || w === 'notes') {
    const pages = [];
    for (const c of list) {
      const t = htmlToText(readText(path.join(dir, 'notes-' + c.id + '.html')));
      if (t) pages.push(`### ${c.heading}\n\n${t}`);
    }
    if (pages.length) parts.push(`## Chapter notes pages\n\n${pages.join('\n\n')}`);
  }
  if (w === 'all' || w === 'cards') {
    const lines = [];
    for (const c of list) {
      const n = meta.chapterNotes && meta.chapterNotes[c.id];
      if (n) lines.push(`- ${c.heading}: ${asText(n)}`);
      const secs = meta.sectionNotes && meta.sectionNotes[c.id];
      if (Array.isArray(secs)) secs.forEach((x, i) => { const t = asText(x && x.text != null ? x.text : x); if (t) lines.push(`  - ${c.heading}, section ${i + 1}: ${t}`); });
    }
    for (const [k, v] of Object.entries(meta.sceneNotes || {})) lines.push(`- Scene ${k}: ${asText(v)}`);
    for (const card of meta.looseCards || []) {
      const t = asText(card.text || card.note || '') || (card.html ? htmlToText(card.html).slice(0, 300) : '');
      lines.push(`- Loose card${card.held ? ` (holding a ${card.held})` : ''}: ${t}`);
    }
    parts.push(`## Outline cards\n\n${lines.join('\n') || '(none)'}`);
  }
  if (w === 'all' || w === 'stickies') {
    const st = readJSON(path.join(dir, 'stickies.json'), []);
    const lines = (Array.isArray(st) ? st : []).map((x) => `- [${x.resolved ? 'resolved' : 'open'}] ${headingOf(x.chapterId)}: ${(x.text || '').trim() || '(no note yet)'}`);
    parts.push(`## Placeholders\n\n${lines.join('\n') || '(none)'}`);
  }
  if (w === 'all' || w === 'darlings') {
    const d = readJSON(path.join(dir, 'darlings.json'), []);
    const lines = (Array.isArray(d) ? d : []).map((x) => `- [${x.chapterLabel || ''}${x.date ? ', ' + String(x.date).slice(0, 10) : ''}] ${x.text || htmlToText(x.html || '')}`);
    parts.push(`## Darlings\n\n${lines.join('\n\n') || '(none)'}`);
  }
  return text(`# ${meta.title}\n\n` + parts.join('\n\n'));
}));

server.registerTool('neo_search', {
  title: 'Search the NEO library',
  description: 'Find a word, phrase or regular expression across one book or the whole library (chapters, and optionally notes and darlings). Returns each hit with its book, chapter and surrounding text.',
  inputSchema: {
    query: z.string().min(1).describe('Text to find (case-insensitive), or a regular expression if regex is true'),
    book: z.string().optional().describe('Limit to one book (id or title); default: every book'),
    regex: z.boolean().optional(),
    include_notes: z.boolean().optional().describe('Also search Notes, Outline and Darlings (default false)'),
    max_results: z.number().int().min(1).max(500).optional().describe('Default 50'),
  },
  annotations: { readOnlyHint: true },
}, safe(async ({ query, book, regex, include_notes, max_results }) => {
  const ids = book ? [resolveBook(book)] : listBookIds();
  const re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const max = max_results || 50;
  const hits = [];
  let total = 0;
  const scan = (bookTitle, where, body) => {
    for (const line of body.split('\n')) {
      re.lastIndex = 0;
      const found = [...line.matchAll(re)];
      if (!found.length) continue;
      total += found.length;
      if (hits.length < max) {
        const m = found[0];
        const a = Math.max(0, m.index - 120); const b = Math.min(line.length, m.index + m[0].length + 120);
        hits.push({ book: bookTitle, where, ...(found.length > 1 ? { timesInParagraph: found.length } : {}), snippet: (a ? '…' : '') + line.slice(a, b) + (b < line.length ? '…' : '') });
      }
    }
  };
  for (const id of ids) {
    let meta; try { meta = readMeta(id); } catch { continue; }
    const title = meta.title || id;
    const ctx = bookCtx(id, meta);
    for (const c of chapterList(meta)) scan(title, `${c.heading} (position ${c.position})`, htmlToText(chapterHtml(id, c.id), ctx));
    if (include_notes) {
      const dir = path.join(LIB, id);
      scan(title, 'Notes', htmlToText(readText(path.join(dir, 'notes.html'))));
      scan(title, 'Outline', htmlToText(readText(path.join(dir, 'outline.html'))));
      const d = readJSON(path.join(dir, 'darlings.json'), []);
      if (Array.isArray(d)) scan(title, 'Darlings', d.map((x) => x.text || htmlToText(x.html || '')).join('\n'));
    }
  }
  return json({ query, matches: total, shown: hits.length, hits });
}));

// ---------------------------------------------------------------- the write tools

function textToHtml(t) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const paras = String(t).replace(/\r\n?/g, '\n').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
  if (!paras.length) return '<p><br></p>';
  return paras.map((p) => {
    if (/^(\*\s*\*\s*\*|#|~{3,}|-{3,})$/.test(p)) return '<p class="scene-break">***</p>';
    let h = esc(p);
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>');
    return `<p>${h}</p>`;
  }).join('');
}

function writeAtomic(file, data) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

function requireWrites() {
  if (!ALLOW_WRITES) throw new Error('Writing is turned off. The writer can turn on "Allow adding books and chapters" in this connector\'s settings.');
}

function writeJSONSafe(file, obj) {
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  writeAtomic(file, JSON.stringify(obj, null, 2));
}

// _catalog.txt, as NEO writes it: which folder is which book.
function writeCatalog(lib) {
  const file = path.join(LIB, '_catalog.txt');
  if (fs.existsSync(path.join(LIB, '._catalog.txt.icloud'))) return; // still in iCloud: NEO redoes it on its next save
  const onShelf = {};
  for (const s of lib.shelves || []) for (const b of s.bookIds || []) onShelf[b] = s.name;
  const lines = [];
  for (const d of fs.readdirSync(LIB)) {
    if (!d.startsWith('book-')) continue;
    const m = readJSON(path.join(LIB, d, 'book.json'), null);
    if (m) lines.push(`${m.title || 'Untitled'}  —  ${d}  —  shelf: ${onShelf[m.id || d] || '(none — removed from shelves)'}`);
  }
  lines.sort((a, b) => a.localeCompare(b));
  const out = 'NEO LIBRARY CATALOG — which folder is which book\n(regenerated automatically; edits here do nothing)\n\n' + lines.join('\n') + '\n';
  let old = null;
  try { old = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
  if (old !== out) fs.writeFileSync(file, out);
}

server.registerTool('neo_create_book', {
  title: 'Create a NEO book',
  description: 'Create a NEW, empty book in the NEO library and put it on a shelf, laid out exactly as NEO makes one. Then add chapters with neo_add_chapter. Only available when writing is turned on in the connector settings. Ask the writer before using it.',
  inputSchema: {
    title: z.string().min(1).describe('Book title'),
    author: z.string().optional().describe("Author name (default: the library's author name)"),
    subtitle: z.string().optional(),
    shelf: z.string().optional().describe('Shelf name (default: the first shelf; a new shelf is made if no shelf has this name)'),
    word_goal: z.number().int().min(0).optional().describe('Word goal (default none)'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
}, safe(async ({ title, author, subtitle, shelf, word_goal }) => {
  requireWrites();
  requireLibrary();
  const libFile = path.join(LIB, 'library.json');
  const lib = readJSON(libFile, null);
  if (!lib) throw new Error('Could not read library.json. If the library is in iCloud, let it finish downloading and try again.');
  const slug = String(title).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  const id = 'book-' + (slug ? slug + '-' : '') + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  const dir = path.join(LIB, id);
  const now = new Date().toISOString();
  const book = {
    id, title: title.trim(), subtitle: subtitle || '', series: '',
    author: (author || lib.authorName || 'Anonymous').trim(),
    wordGoal: word_goal || 0, created: now, modified: now,
    chapterOrder: [], tabNames: { notes: 'Notes', outline: 'Outline' },
  };
  try {
    fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true });
    writeAtomic(path.join(dir, 'book.json'), JSON.stringify(book, null, 2));
    fs.writeFileSync(path.join(dir, 'notes.html'), '');
    fs.writeFileSync(path.join(dir, 'outline.html'), '');
    fs.writeFileSync(path.join(dir, 'darlings.json'), '[]');
    fs.writeFileSync(path.join(dir, 'stickies.json'), '[]');
  } catch (e) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left as is */ }
    throw e;
  }
  // a book on no shelf is hidden in NEO, so it always goes on one
  lib.shelves = Array.isArray(lib.shelves) ? lib.shelves : [];
  let target = shelf ? lib.shelves.find((s) => norm(s.name) === norm(shelf)) : lib.shelves[0];
  if (!target) {
    target = { id: 'shelf-' + Date.now().toString(36), name: shelf || 'Works in Progress', bookIds: [] };
    lib.shelves.push(target);
  }
  target.bookIds = Array.isArray(target.bookIds) ? target.bookIds : [];
  target.bookIds.unshift(id);
  writeJSONSafe(libFile, lib);
  try { writeCatalog(lib); } catch { /* NEO rewrites it on its next save */ }
  return json({
    created: { id, title: book.title, author: book.author, shelf: target.name },
    library: LIB,
    note: 'Add chapters with neo_add_chapter. NEO shows the new book when it next reads the library (reopen the library or restart NEO if it is open). In NEO Pocket\'s iCloud folder, iPhone and iPad get it once iCloud syncs.',
  });
}));

server.registerTool('neo_add_chapter', {
  title: 'Add a chapter to a NEO book',
  description: 'Add a NEW chapter to a book (never changes existing chapters). Text is plain: one paragraph per line, *** on its own line for a scene break, *italics*. Placed at the end unless after_chapter is given. Only available when writing is turned on in the connector settings. Ask the writer before using it.',
  inputSchema: {
    book: z.string().describe('Book id or title'),
    text: z.string().describe('The chapter\'s words'),
    title: z.string().optional().describe('Chapter title (optional)'),
    kind: z.enum(['chapter', 'part', 'prologue', 'epilogue', 'interlude', 'unnumbered']).optional().describe('Default chapter'),
    after_chapter: z.string().optional().describe('Put it after this chapter (position, id or heading); default: at the end'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
}, safe(async ({ book, text: words, title, kind, after_chapter }) => {
  requireWrites();
  const id = resolveBook(book);
  const metaFile = path.join(LIB, id, 'book.json');
  const meta = readJSON(metaFile, null);
  if (!meta) throw new Error('Could not read book.json');
  const order = Array.isArray(meta.chapterOrder) ? meta.chapterOrder : (meta.chapterOrder = []);
  const chId = 'ch-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  let at = order.length;
  if (after_chapter) at = resolveChapter({ ...meta, id }, after_chapter).position;
  const dir = path.join(LIB, id, 'chapters');
  fs.mkdirSync(dir, { recursive: true });
  writeAtomic(path.join(dir, chId + '.html'), textToHtml(words));
  fs.copyFileSync(metaFile, metaFile + '.bak');
  order.splice(at, 0, chId);
  if (title) { meta.chapterTitles = meta.chapterTitles || {}; meta.chapterTitles[chId] = title; }
  if (kind && kind !== 'chapter') { meta.chapterKinds = meta.chapterKinds || {}; meta.chapterKinds[chId] = kind; }
  meta.modified = new Date().toISOString();
  writeAtomic(metaFile, JSON.stringify(meta, null, 2));
  const placed = chapterList({ ...meta, id }).find((c) => c.id === chId);
  return json({ added: placed, words: wordCount(words), note: 'If NEO has this book open, it picks up the new chapter on its next look at the disk (or reopen the book).' });
}));

// ---------------------------------------------------------------- start

(() => {
  server.connectStdio();
  process.stderr.write(`NEO Library ${VERSION} ready — library: ${LIB}${libraryExists() ? '' : ' (not found)'}; writes ${ALLOW_WRITES ? 'on' : 'off'}\n`);
})();
