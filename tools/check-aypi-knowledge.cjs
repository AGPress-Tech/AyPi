// Local operational documentation is private/ignored. This checker reads it;
// it never stages files, changes application data or starts Electron/backend.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const knowledge = 'docs/aypi';
const failures = [];
const relative = file => path.relative(root, file).split(path.sep).join('/');
const absolute = file => path.resolve(root, file);
const read = file => fs.readFileSync(absolute(file), 'utf8').replace(/^\uFEFF/, '');
const fail = message => failures.push(message);
function markdowns(folder) {
    return fs.readdirSync(absolute(folder), { withFileTypes: true }).flatMap(entry => {
        const file = `${folder}/${entry.name}`;
        if (entry.isDirectory()) return file === `${knowledge}/archive` ? [] : markdowns(file);
        return entry.isFile() && entry.name.endsWith('.md') ? [file] : [];
    });
}
function anchors(text) {
    const counts = new Map(), found = new Set();
    for (const match of text.matchAll(/^#{1,6}\s+(.+)$/gm)) {
        const slug = match[1].trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
        const count = counts.get(slug) || 0;
        counts.set(slug, count + 1);
        found.add(slug + (count ? `-${count}` : ''));
    }
    return found;
}

function main() {
    if (!fs.existsSync(absolute(knowledge))) {
        console.error('Knowledge locale assente: ripristinare i documenti privati; un clone pubblico non li include.');
        process.exitCode = 1;
        return;
    }
    const required = [
        'AGENTS.md', 'AYPI_UI_KNOWLEDGE.md', 'STANDARD_UI_ANALISI_AYPI.md',
        ...['INDEX', 'PROJECT_STATE', 'CURRENT_TASK', 'CHANGE_PROCESS', 'ARCHITECTURE',
            'DATA_CONTRACTS', 'RUNTIME', 'MODULE_CATALOG', 'TESTING', 'DELIVERY',
            'MAINTENANCE', 'DECISIONS'].map(name => `${knowledge}/${name}.md`),
        ...['ANALYSES', 'OPERATIONS', 'QUALITY_DOCUMENTS', 'ENGINEERING', 'WAREHOUSE',
            'UTILITIES', 'BUSINESS_SERVICES', 'INTEGRATIONS'].map(name => `${knowledge}/modules/${name}.md`),
        ...['TASK', 'MODULE', 'DECISION'].map(name => `${knowledge}/templates/${name}.md`),
        `${knowledge}/archive/README.md`, `${knowledge}/archive/2026-12-14/manifest.json`,
    ];
    for (const file of required) if (!fs.existsSync(absolute(file))) fail(`Documento richiesto assente: ${file}`);
    if (failures.length) return finish();

    const files = ['AGENTS.md', 'AYPI_UI_KNOWLEDGE.md', 'STANDARD_UI_ANALISI_AYPI.md',
        ...markdowns(knowledge), `${knowledge}/archive/README.md`];
    const edges = new Map();
    let links = 0, sources = 0;
    for (const file of files) {
        const text = read(file), targets = [];
        if (text.includes('\uFFFD')) fail(`Carattere di sostituzione UTF-8: ${file}`);
        for (const match of text.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
            let link = match[1].trim();
            if (/^(?:https?:|mailto:|data:)/i.test(link)) continue;
            link = link.replace(/^<|>$/g, '');
            const hash = link.indexOf('#'), rawFile = hash < 0 ? link : link.slice(0, hash);
            const fragment = hash < 0 ? '' : decodeURIComponent(link.slice(hash + 1));
            const target = rawFile ? path.resolve(path.dirname(absolute(file)), decodeURIComponent(rawFile)) : absolute(file);
            links++;
            if (!fs.existsSync(target)) { fail(`Link locale assente in ${file}: ${link}`); continue; }
            if (fragment && path.extname(target) === '.md' && !anchors(fs.readFileSync(target, 'utf8')).has(fragment))
                fail(`Sezione assente in ${file}: ${link}`);
            targets.push(relative(target));
        }
        edges.set(file, targets);
        // Concrete project-relative source references; ignore globs/placeholders.
        for (const match of text.matchAll(/`((?:src|backend|tools|mobile|modules)\/[A-Za-z0-9_./-]+)`/g)) {
            sources++;
            if (!fs.existsSync(absolute(match[1]))) fail(`Sorgente indicato ma assente in ${file}: ${match[1]}`);
        }
    }
    const reached = new Set(), queue = ['AGENTS.md'];
    while (queue.length) {
        const file = queue.pop();
        if (reached.has(file)) continue;
        reached.add(file);
        queue.push(...(edges.get(file) || []));
    }
    for (const file of files) if (!reached.has(file)) fail(`Documento non raggiungibile da AGENTS/indice: ${file}`);

    const budgets = {
        'AGENTS.md': 8000, 'AYPI_UI_KNOWLEDGE.md': 12000, 'STANDARD_UI_ANALISI_AYPI.md': 16000,
        [`${knowledge}/INDEX.md`]: 7000, [`${knowledge}/PROJECT_STATE.md`]: 5000,
        [`${knowledge}/CURRENT_TASK.md`]: 5000,
    };
    for (const [file, maximum] of Object.entries(budgets)) {
        const bytes = fs.statSync(absolute(file)).size;
        if (bytes > maximum) fail(`Ingresso troppo lungo: ${file} (${bytes} > ${maximum} byte). Spostare dettagli in un dossier.`);
    }
    const manifestFile = `${knowledge}/archive/2026-12-14/manifest.json`;
    const manifest = JSON.parse(read(manifestFile));
    if (!Array.isArray(manifest.files) || manifest.files.length !== 3) fail('Manifest snapshot: attese le tre copie originali.');
    for (const item of manifest.files || []) {
        const file = path.resolve(path.dirname(absolute(manifestFile)), item.file);
        if (path.dirname(file) !== path.dirname(absolute(manifestFile))) { fail('Percorso snapshot fuori archivio.'); continue; }
        if (!fs.existsSync(file)) { fail(`Snapshot assente: ${item.file}`); continue; }
        const bytes = fs.readFileSync(file);
        const digest = crypto.createHash('sha256').update(bytes).digest('hex');
        if (bytes.length !== item.bytes || digest !== item.sha256) fail(`Snapshot alterato: ${item.file}`);
    }
    // Keep the existing privacy policy, including when a file was force-staged.
    const privateFiles = [...files, 'GESTIONE_STAMPI_KNOWLEDGE.md'];
    const ignoreCheck = spawnSync('git', ['check-ignore', '--no-index', '-z', '--stdin'],
        { cwd: root, encoding: 'utf8', input: privateFiles.join('\0') + '\0' });
    if (![0, 1].includes(ignoreCheck.status)) throw new Error(ignoreCheck.stderr || 'Git check-ignore non disponibile.');
    const ignored = new Set(ignoreCheck.stdout.split('\0').filter(Boolean));
    for (const file of privateFiles) if (!ignored.has(file)) fail(`Knowledge non esclusa da Git: ${file}`);
    const tracked = execFileSync('git', ['ls-files', '-z', '--', 'AGENTS.md', '*_KNOWLEDGE.md',
        'STANDARD_UI_*.md', knowledge], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
    for (const file of tracked) fail(`Knowledge privata presente nell'indice Git: ${file}`);

    finish({ files: files.length, links, sources, snapshots: manifest.files.length,
        entryBytes: ['AGENTS.md', `${knowledge}/INDEX.md`, `${knowledge}/PROJECT_STATE.md`, `${knowledge}/CURRENT_TASK.md`]
            .reduce((sum, file) => sum + fs.statSync(absolute(file)).size, 0) });
}
function finish(stats) {
    if (failures.length) {
        console.error(`Knowledge: ${failures.length} problema/i.\n` + failures.map(message => `- ${message}`).join('\n'));
        process.exitCode = 1;
    } else console.log(`OK knowledge: ${stats.files} documenti correnti, ${stats.links} link locali, ${stats.sources} riferimenti sorgente, ${stats.snapshots} snapshot integri. Quattro documenti di orientamento: ${stats.entryBytes} byte complessivi, lettura condizionale secondo AGENTS; archivio escluso dalla lettura ordinaria.`);
}
try { main(); } catch (error) { console.error(`Controllo knowledge: ${error.message}`); process.exitCode = 1; }
