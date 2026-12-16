import * as M from './model.js';
import * as DB from './db.js';
const $ = s => document.querySelector(s), main = $('#main'), save = $('#save');
let db, data, tab = 'Training', sessionId = null, planId = null, selectedDay = M.day(), filters = {}, period = M.range('current'), queue = Promise.resolve(), pending = 0, failed = new Map(), sequence = 0, busy = false, prepared = null, offline = false;
let toastTimer;
function el(tag, props = {}, ...children) { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) {
    if (v == null)
        continue;
    if (k === 'class')
        n.className = v;
    else if (k.startsWith('on'))
        n.addEventListener(k.slice(2), v);
    else if (k === 'value')
        n.value = v;
    else if (k === 'checked')
        n.checked = v;
    else if (k === 'disabled')
        n.disabled = v;
    else
        n.setAttribute(k, v);
} for (const c of children.flat(Infinity))
    if (c != null)
        n.append(c instanceof Node ? c : document.createTextNode(String(c))); return n; }
const div = (cls, ...c) => el('div', { class: cls }, ...c), card = (...c) => div('card', ...c), row = (...c) => div('row', ...c), h = (s) => el('h2', {}, s), p = (s, cls = 'muted') => el('p', { class: cls }, s), button = (s, fn, cls = '', disabled = false) => el('button', { class: cls, onclick: fn, disabled, type: 'button' }, s), title = (s, sub) => [el('h1', {}, s), sub ? p(sub) : null];
function toast(s) { const n = $('#toast'); n.textContent = s; n.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => n.classList.remove('show'), 4000); }
function updateSave() { save.textContent = failed.size ? 'Speicherfehler – antippen zum Wiederholen' : pending ? 'Wird gespeichert …' : 'Gespeichert · lokal'; save.classList.toggle('error', !!failed.size); save.onclick = failed.size ? () => { for (const f of [...failed.values()]) {
    failed.delete(f.key);
    persistMany(f.entries.map(([k, v]) => [k, lookup(k, v.id) || v]));
} } : null; }
function persistMany(entries) { const copies = entries.map(([k, v]) => [k, M.clone(v)]); for (const [k, v] of entries) {
    const a = data[k], i = a.findIndex(r => r.id === v.id);
    if (i < 0)
        a.push(v);
    else
        a[i] = v;
} const key = entries.map(([k, v]) => k + ':' + v.id).sort().join('|'); const seq = ++sequence; pending++; updateSave(); const task = DB.putMany(db, copies).then(() => { if ((failed.get(key)?.seq ?? 0) <= seq)
    failed.delete(key); }).catch(e => { failed.set(key, { key, entries: copies, seq }); toast('Speicherfehler: ' + e.message); }).finally(() => { pending--; updateSave(); }); queue = Promise.all([queue, task]).then(() => { }); return task; }
function persist(k, v) { return persistMany([[k, v]]); }
function del(k, v) { if (!confirm('Diesen Eintrag wirklich löschen?'))
    return; return action(async () => { await DB.remove(db, k, v.id); data[k] = data[k].filter(r => r.id !== v.id); render(); }); }
async function action(fn) { if (busy)
    return; busy = true; try {
    await queue;
    if (failed.size)
        throw Error('Bitte zuerst den Speicherfehler beheben.');
    await fn();
}
catch (e) {
    toast(e.message);
}
finally {
    busy = false;
} }
const lookup = (k, id) => data[k].find(r => r.id === id);
const active = () => data.sessions.find(s => s.state === 'active');
const byName = k => data[k].map(r => [r.id, r.name]);
const optsBasis = () => Object.entries(M.TYPES);
const locName = id => lookup('locations', id)?.name || '';
function input(label, value, onchange, { type = 'text', mode, placeholder = '', numeric = false, integer = false, allowRir = false, positive = false, parser = null, legacyPending = false, errorText = 'Ungültige Zahl' } = {}) { const err = el('span', { class: 'error' }); const n = el('input', { type, value: value ?? '', inputmode: mode, placeholder, autocomplete: 'off', 'aria-label': label, [type === 'date' ? 'onchange' : 'oninput']: e => { const v = e.target.value; if (numeric) {
        const r = parser ? parser(v) : M.parse(v, integer, allowRir);
        if (positive && !(r.value > 0))
            r.valid = false;
        n.setAttribute('aria-invalid', String(!r.valid));
        err.textContent = r.valid ? '' : errorText;
        onchange(v, r);
    }
    else
        onchange(v); } }); if (numeric && (legacyPending || !(parser ? parser(value ?? '') : M.parse(value ?? '', integer, allowRir)).valid)) {
    n.setAttribute('aria-invalid', 'true');
    err.textContent = legacyPending ? 'Alter, nicht gespeicherter Wert – bitte neu eingeben.' : errorText;
} return el('label', {}, label, n, err); }
function select(label, value, options, fn, empty = true) { const n = el('select', { 'aria-label': label, onchange: e => fn(e.target.value || null) }); if (empty)
    n.append(el('option', { value: '' }, 'Nicht angegeben')); for (const [v, t] of options)
    n.append(el('option', { value: v }, t)); n.value = value ?? ''; return el('label', {}, label, n); }
function note(label, value, fn) { return el('label', {}, label, el('textarea', { 'aria-label': label, placeholder: 'Optional', oninput: e => fn(e.target.value) }, value || '')); }
const displayDate = s => M.dateDE(s);
function changeTab(t) { tab = t; sessionId = null; planId = null; render(); window.scrollTo(0, 0); }
function render() { if (!data)
    return; $('#nav').replaceChildren(...[['Training', '◉'], ['Trainingsplan', '▤'], ['Verlauf', '◷'], ['Bericht', '▧'], ['Einstellungen', '⚙']].map(([t, ico]) => el('button', { 'aria-current': tab === t || (tab === 'Zusatzinformationen' && t === 'Training') ? 'page' : null, onclick: () => changeTab(t) }, el('span', { 'aria-hidden': 'true' }, ico), t))); main.replaceChildren(); let v; if (sessionId) {
    const s = lookup('sessions', sessionId);
    if (s)
        v = sessionView(s);
    else
        sessionId = null;
} if (!v)
    v = ({ Training: home, Trainingsplan: plans, Verlauf: history, Bericht: reports, Einstellungen: settings, Zusatzinformationen: additional }[tab])(); main.append(...v.flat(Infinity).filter(Boolean)); }
function openSession(s) { sessionId = s.id; render(); window.scrollTo(0, 0); }
function home() { const a = active(); return [...title('Training', 'Wähle deine nächste Einheit.'), a ? card(div('pill', 'TRAINING BEGONNEN'), h(a.name), p(displayDate(a.date)), button('Training fortsetzen', () => openSession(a), 'primary full')) : null, div('grid', data.templates.map(t => { const last = data.sessions.filter(s => s.templateId === t.id && s.state === 'done').sort((a, b) => b.date.localeCompare(a.date))[0]; return el('button', { class: 'unit', disabled: !!a, onclick: () => action(async () => { if (!t.items.length) {
            tab = 'Trainingsplan';
            planId = t.id;
            render();
            toast('Bitte zuerst Übungen hinzufügen.');
            return;
        } const s = await DB.start(db, M.snapshot(t, data, data.locations.length === 1 ? data.locations[0].id : (() => { const locs = [...new Set(t.items.map(x => x.locationId ?? lookup('devices', x.deviceId)?.locationId).filter(Boolean))]; return locs.length === 1 ? locs[0] : null; })())); if (!lookup('sessions', s.id))
            data.sessions.push(s); openSession(s); }) }, el('strong', {}, t.name), el('small', {}, `${t.items.length} Übungen · ${t.items.reduce((n, x) => n + x.sets.length, 0)} Sätze`), el('small', {}, last ? 'Letztes: ' + displayDate(last.date) : 'Noch nicht trainiert')); })), card(h('Zusatzinformationen'), p('Tagesnotizen und weitere Anmerkungen zentral erfassen.'), button('Zusatzinformationen öffnen', () => changeTab('Zusatzinformationen'), 'full')), daily()]; }
function daily() { const weights = data.weights.filter(w => w.date === selectedDay); let wDraft = '', scaleDraft = null, nDraft = ''; return card(h('Tagesprotokoll'), input('Datum', selectedDay, v => { if (v) {
    selectedDay = v;
    render();
} }, { type: 'date' }), ...weights.map(w => card(div('row between', el('strong', {}, M.fmt(w.weight) + ' kg · ' + (w.scaleName || 'Nicht angegeben')), button('Löschen', () => del('weights', w), 'danger')), input('Körpergewicht (kg)', M.fmt(w.weight), (raw, r) => { if (r.valid && r.value > 0) {
    w.weight = r.value;
    persist('weights', w);
} }, { numeric: true, mode: 'decimal', positive: true }), select('Waage', w.scaleId, byName('scales'), v => { w.scaleId = v; w.scaleName = lookup('scales', v)?.name || ''; persist('weights', w); }), note('Gewichtsnotiz', w.note, v => { w.note = v; persist('weights', w); }))), h('Morgengewicht hinzufügen'), input('Körpergewicht (kg)', '', v => wDraft = v, { mode: 'decimal', numeric: true, positive: true }), select('Waage', null, byName('scales'), v => scaleDraft = v), note('Gewichtsnotiz', '', v => nDraft = v), button('Gewicht speichern', () => { const r = M.parse(wDraft); if (!r.valid || !(r.value > 0)) {
    toast('Bitte gültiges Körpergewicht eingeben.');
    return;
} const w = { id: M.id(), date: selectedDay, weight: r.value, scaleId: scaleDraft, scaleName: lookup('scales', scaleDraft)?.name || '', note: nDraft }; persist('weights', w); render(); }, 'full'), button('Tagesnotizen / Zusatzinformationen', () => changeTab('Zusatzinformationen'), 'full')); }
function additional() {
    const date = selectedDay;
    const dailyNote = data.notes.find(n => n.date === date);
    const sessions = data.sessions.filter(s => s.date === date).sort((a,b) => a.created.localeCompare(b.created));
    const weights = data.weights.filter(w => w.date === date);
    const jump = d => { selectedDay = d; render(); window.scrollTo(0, 0); };
    const dates = M.noteDates(data);
    return [
        button('‹ Training', () => changeTab('Training')),
        ...title('Zusatzinformationen', 'Alle Tagesnotizen an einem Ort – auch an trainingsfreien Tagen.'),
        card(input('Datum', date, v => { if (v) jump(v); }, { type: 'date' }),
            button('Heute', () => jump(M.day()), 'full'),
            note('Tagesnotiz', dailyNote?.text, v => {
                const x = data.notes.find(n => n.date === date) || { id: M.id(), date, text: '' };
                x.text = v; persist('notes', x);
            }), p('Wird automatisch gespeichert und im Wochenbericht ausgegeben.')),
        card(h('Weitere Notizen dieses Tages'),
            ...sessions.map(s => div('line', el('strong', {}, s.name), note('Trainingsnotiz', s.note, v => { s.note = v; s.updated = M.now(); persist('sessions', s); }),
                ...s.items.map(x => note('Übungsnotiz · ' + x.name, x.note, v => { x.note = v; s.updated = M.now(); persist('sessions', s); })))),
            ...weights.map(w => note('Gewichtsnotiz · ' + M.fmt(w.weight) + ' kg · ' + (w.scaleName || 'Nicht angegeben'), w.note, v => { w.note = v; persist('weights', w); })),
            !sessions.length && !weights.length ? p('Keine Trainings- oder Gewichtsnotizen für diesen Tag.') : null),
        card(h('Notizverlauf'),
            ...dates.map(d => div('line', button(displayDate(d), () => jump(d), 'full'), p(data.notes.find(n => n.date === d)?.text || 'Trainings-, Übungs- oder Gewichtsnotizen', 'muted'))),
            !dates.length ? p('Noch keine Notizen erfasst.') : null)
    ];
}
function plans() { if (!planId)
    return [...title('Trainingsplan', 'Deine Vorgaben bleiben von der Trainingshistorie getrennt.'), ...data.templates.map(t => card(div('row between', h(t.name), button('Bearbeiten', () => { planId = t.id; render(); })), p(`${t.items.length} Übungen · ${t.items.reduce((n, x) => n + x.sets.length, 0)} Sätze`)))]; const t = lookup('templates', planId); let newName = '', existing = null; const patch = () => persist('templates', t); const add = () => { let e = lookup('exercises', existing), newExercise = false; if (!e && newName.trim()) {
    e = data.exercises.find(x => x.name.toLowerCase() === newName.trim().toLowerCase());
    if (!e) {
        e = { id: M.id(), name: newName.trim() };
        newExercise = true;
    }
} if (!e) {
    toast('Bitte Übung auswählen oder benennen.');
    return;
} t.items.push({ id: M.id(), exerciseId: e.id, deviceId: null, locationId: null, basis: 'total', hint: '', sets: [M.target()] }); if (newExercise)
    persistMany([['exercises', e], ['templates', t]]);
else
    patch(); render(); }; return [button('‹ Alle Einheiten', () => { planId = null; render(); }), ...title(t.name, 'Zielwerte je Satz bearbeiten. Änderungen gelten nur für zukünftige Trainings.'), ...t.items.map((x, i) => card(div('row between', h(`${i + 1}. ${lookup('exercises', x.exerciseId)?.name || 'Übung'}`), row(button('↑', () => { [t.items[i - 1], t.items[i]] = [t.items[i], t.items[i - 1]]; patch(); render(); }, '', i === 0), button('↓', () => { [t.items[i + 1], t.items[i]] = [t.items[i], t.items[i + 1]]; patch(); render(); }, '', i === t.items.length - 1), button('Entfernen', () => { if (confirm('Übung aus diesem Plan entfernen?')) {
        t.items.splice(i, 1);
        patch();
        render();
    } }, 'danger'))), input('Übungsname', lookup('exercises', x.exerciseId).name, v => { if (v.trim()) {
        const e = lookup('exercises', x.exerciseId);
        e.name = v;
        persist('exercises', e);
    } }), select('Geplanter Standort', x.locationId, byName('locations'), v => { x.locationId = v; if (lookup('devices', x.deviceId)?.locationId !== v)
        x.deviceId = null; patch(); render(); }), select('Bevorzugtes Gerät', x.deviceId, data.devices.filter(d => !x.locationId || d.locationId === x.locationId).map(d => [d.id, d.name + ' · ' + locName(d.locationId)]), v => { x.deviceId = v; const d = lookup('devices', v); if (d) {
        x.basis = d.basis;
        x.locationId = d.locationId;
        if (!d.exerciseIds.includes(x.exerciseId)) {
            d.exerciseIds.push(x.exerciseId);
            persistMany([['devices', d], ['templates', t]]);
            render();
            return;
        }
    } patch(); render(); }), select('Gewichtsbezugsart', x.basis, optsBasis(), v => { x.basis = v; patch(); }, false), note('Planhinweis', x.hint, v => { x.hint = v; patch(); }), ...x.sets.map((s, j) => div('line', div('row between', el('strong', {}, `Satz ${j + 1}`), button('Entfernen', () => { x.sets.splice(j, 1); patch(); render(); }, 'danger')), div('triple', input('Ziel kg', s.weight == null ? '' : M.fmt(s.weight), (raw, r) => { if (r.valid) {
        s.weight = r.value;
        patch();
    } }, { numeric: true, mode: 'text', parser: M.parseTargetWeight, placeholder: '40–45', errorText: 'Zahl oder aufsteigender Bereich' }), input('Ziel Wdh.', s.reps, v => { s.reps = v; patch(); }, { placeholder: '8–12' }), input('Ziel RIR', s.rir, v => { s.rir = v; patch(); }, { placeholder: '0–2 / 3+' })))), button('+ Plansatz', () => { x.sets.push({ ...M.clone(x.sets.at(-1) || M.target()), id: M.id() }); patch(); render(); }, 'full'))), card(h('Übung hinzufügen'), select('Vorhandene Übung', null, byName('exercises'), v => existing = v), input('Oder neue Übung', '', v => newName = v), button('Übung hinzufügen', add, 'primary full'))]; }
function sessionView(s) { const patch = () => { s.updated = M.now(); persist('sessions', s); }; const jump = i => { s.cursor = i; patch(); render(); window.scrollTo(0, 0); }; const setLocation = v => { if (s.locationId === v)
    return; if (s.items.some(x => x.deviceId || x.sets.some(y => [y.weight, y.reps, y.rir].some(z => z != null))) && !confirm('Standort ändern? Gerätezuordnungen werden für alle Übungen zurückgesetzt; vorhandene Satzwerte bleiben erhalten.')) {
    render();
    return;
} s.locationId = v; s.locationName = locName(v); for (const x of s.items) {
    x.locationId = v;
    x.locationName = s.locationName;
    x.deviceId = null;
    x.deviceName = '';
} patch(); render(); }; const i = Math.min(s.cursor, Math.max(0, s.items.length - 1)), x = s.items[i]; const total = s.items.reduce((n, x) => n + x.sets.length, 0), logged = s.items.reduce((n, x) => n + x.sets.filter(v => x.skipped || M.status(v, v.basis) !== 'Geplant / nicht dokumentiert').length, 0); const worked = s.items.filter(x => x.skipped || x.sets.some(v => M.status(v, v.basis) !== 'Geplant / nicht dokumentiert')).length; return [button('‹ Übersicht', () => { sessionId = null; render(); }), ...title(s.name, s.state === 'done' ? 'Abgeschlossen · Korrekturmodus' : 'Aktives Training'), div('row between', el('span', { class: 'pill', id: 'exercise-progress' }, `${worked}/${s.items.length} Übungen bearbeitet`), el('small', { id: 'set-progress' }, `${logged}/${total} Sätze bearbeitet`)), div('bar', el('progress', { value: logged, max: Math.max(1, total) })), card(el('details', {}, el('summary', {}, `${displayDate(s.date)} · ${s.locationName || 'Standort wählen'} · Details`), input('Trainingsdatum', s.date, v => { if (v) {
        s.date = v;
        patch();
        render();
    } }, { type: 'date' }), select('Trainingseinheit', s.templateId, byName('templates'), v => { s.templateId = v; s.name = lookup('templates', v).name; patch(); render(); }, false), select('Trainingsstandort', s.locationId, byName('locations'), setLocation))), x ? card(div('row between', el('span', { class: 'pill' }, `ÜBUNG ${i + 1} / ${s.items.length}`), button(x.skipped ? 'Übung wieder aufnehmen' : 'Übung überspringen', () => { if (!x.skipped && x.sets.some(v => [v.weight, v.reps, v.rir].some(n => n != null)) && !confirm('Übung als übersprungen kennzeichnen? Eingaben bleiben erhalten.'))
        return; x.skipped = !x.skipped; patch(); render(); })), h(x.name), x.hint ? p(x.hint, 'hint') : null, select('Übung auswählen', String(i), s.items.map((e, j) => [String(j), `${j + 1}. ${e.name}${e.skipped ? ' (übersprungen)' : ''}`]), v => jump(Number(v)), false), p(`${x.deviceName || 'Gerät nicht angegeben'} · ${x.locationName || 'Standort nicht angegeben'} · ${M.TYPES[x.basis]}`, 'history'), el('details', { open: !x.deviceId || !x.locationId ? '' : null }, el('summary', {}, 'Gerät und Standort ändern'), select('Standort dieser Übung', x.locationId, byName('locations'), v => { if (x.deviceId && !confirm('Gerätezuordnung zurücksetzen?')) {
        render();
        return;
    } x.locationId = v; x.locationName = locName(v); x.deviceId = null; x.deviceName = ''; patch(); render(); }), select('Gerät', x.deviceId, data.devices.filter(d => d.locationId === x.locationId).map(d => [d.id, d.name]), v => { if (v !== x.deviceId && x.sets.some(y => [y.weight, y.reps, y.rir].some(z => z != null)) && !confirm('Gerät für diese gesamte Übung ändern? Vorhandene Sätze werden dem neuen Gerät zugeordnet.')) {
        render();
        return;
    } const d = lookup('devices', v); x.deviceId = v; x.deviceName = d?.name || ''; if (d) {
        x.basis = d.basis;
        for (const y of x.sets)
            y.basis = d.basis;
    } patch(); render(); }), select('Gewichtsbezugsart', x.basis, optsBasis(), v => { if (x.sets.some(y => y.weight != null) && !confirm('Gewichtsbezugsart aller Sätze ändern? Keine Umrechnung.')) {
        render();
        return;
    } x.basis = v; for (const y of x.sets)
        y.basis = v; patch(); render(); }, false), p(`${x.sets.length} Sätze${x.skipped ? ' · Übung übersprungen' : ''}`), button('An anderem Gerät fortsetzen', () => { if (!confirm('Neue Übungsposition für ein anderes Gerät anlegen? Bereits dokumentierte Sätze bleiben unverändert.'))
        return; const remaining = x.sets.filter(y => M.status(y, y.basis) === 'Geplant / nicht dokumentiert'); if (remaining.length)
        x.sets = x.sets.filter(y => !remaining.includes(y)); const next = { ...M.clone(x), id: M.id(), deviceId: null, deviceName: '', note: '', skipped: false, sets: remaining.length ? remaining : [M.set(M.target(), x.basis)] }; s.items.splice(i + 1, 0, next); jump(i + 1); }, 'full'))) : null, x ? x.sets.map((v, j) => { const ref = M.reference(data.sessions, s, x, j), stat = el('span', { class: 'tag' }, M.status(v, v.basis)); const change = (key, raw, r) => { v.raw[key] = raw; v[key] = r.value; v.skipped = false; x.skipped = false; stat.textContent = M.status(v, v.basis); const n = s.items.reduce((a, b) => a + b.sets.filter(y => b.skipped || M.status(y, y.basis) !== 'Geplant / nicht dokumentiert').length, 0); $('#set-progress').textContent = `${n}/${total} Sätze bearbeitet`; $('#exercise-progress').textContent = `${s.items.filter(b => b.skipped || b.sets.some(y => M.status(y, y.basis) !== 'Geplant / nicht dokumentiert')).length}/${s.items.length} Übungen bearbeitet`; $('.bar progress').value = n; patch(); }; return card(div('row between', h(`Satz ${j + 1}${v.origin === 'extra' ? ' · Zusatz' : ''}`), stat), p(`Vorgabe: ${M.fmt(v.target.weight)}${v.target.weight != null ? ' kg' : ''} | ${v.target.reps || '–'} Wdh. | ${v.target.rir || '–'} RIR`, 'hint'), p(ref ? `Letztes Training (${displayDate(ref.date)}): ${M.fmt(ref.weight)}${ref.weight != null ? ' kg' : ''} | ${M.fmt(ref.reps)} Wdh. | ${M.fmt(ref.rir)} RIR` : 'Noch keine Trainingsdaten für dieses Gerät.', 'history'), div('triple numeric', ...['weight', 'reps', 'rir'].map((k, index) => input(['kg', 'Wdh.', 'RIR'][index], v.raw[k] ?? (v[k] == null ? '' : M.fmt(v[k])), (raw, r) => change(k, raw, r), { numeric: true, parser: raw => M.parseActual(k, raw), legacyPending: M.legacyUnrecorded(k, v.raw[k] ?? '', v[k]), mode: k === 'rir' ? 'text' : 'decimal', placeholder: k === 'rir' ? '0 / 3+' : '–', errorText: k === 'reps' ? 'Ganze oder halbe Wdh.' : k === 'rir' ? 'Zahl, Bereich oder 3+' : 'Ungültiges Gewicht' }))), el('details', {}, el('summary', {}, 'Satzoptionen · ' + M.TYPES[v.basis]), select('Gewichtsbezugsart Satz ' + (j + 1), v.basis, optsBasis(), b => { if (v.weight != null && !confirm('Bezugsart ändern? Keine Umrechnung.')) {
        render();
        return;
    } v.basis = b; patch(); render(); }, false), row(button(v.skipped ? 'Satz wieder aufnehmen' : 'Satz auslassen', () => { if (!v.skipped && [v.weight, v.reps, v.rir].some(n => n != null) && !confirm('Satz als ausgelassen kennzeichnen? Eingaben bleiben erhalten.'))
        return; v.skipped = !v.skipped; patch(); render(); }), ref ? button('Letzten übernehmen', () => { if ([v.weight, v.reps, v.rir].some(n => n != null) && !confirm('Vorhandene Eingaben überschreiben?'))
        return; for (const k of ['weight', 'reps', 'rir']) {
        v[k] = ref[k];
        v.raw[k] = ref[k] == null ? '' : M.fmt(ref[k]);
    } v.skipped = false; x.skipped = false; patch(); render(); }) : null, button('Entfernen', () => { if (confirm('Satz vollständig entfernen?')) {
        x.sets.splice(j, 1);
        patch();
        render();
    } }, 'danger')))); }) : null, x ? card(button('+ Zusätzlicher Satz', () => { x.sets.push(M.set(M.target(), x.basis)); patch(); render(); }, 'full'), note('Übungsnotiz', x.note, v => { x.note = v; patch(); }), div('grid', button('‹ Vorherige', () => jump(i - 1), '', i === 0), button('Nächste ›', () => jump(i + 1), 'primary', i >= s.items.length - 1))) : null, card(note('Trainingsnotiz', s.note, v => { s.note = v; patch(); }), s.state === 'active' ? button('Training abschließen', () => { if (!confirm('Training abschließen? Fehlende Werte bleiben undokumentiert.'))
        return; action(async () => { s.state = 'done'; patch(); await queue; if (failed.size)
        throw Error('Abschluss nicht gespeichert.'); sessionId = null; render(); toast('Training abgeschlossen.'); }); }, 'primary full') : button('Korrektur beenden', () => { sessionId = null; render(); }, 'primary full'), button('Training löschen', () => action(async () => { if (!confirm('Training endgültig löschen?'))
        return; await DB.remove(db, 'sessions', s.id); data.sessions = data.sessions.filter(v => v.id !== s.id); sessionId = null; render(); }), 'danger full'))]; }
function history() { const sessions = data.sessions.filter(s => (!filters.unit || s.templateId === filters.unit) && ((!filters.exercise && !filters.device && !filters.location) || s.items.some(x => (!filters.exercise || x.exerciseId === filters.exercise) && (!filters.device || x.deviceId === filters.device) && (!filters.location || x.locationId === filters.location)) || (!filters.exercise && !filters.device && s.locationId === filters.location))).sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created)); const f = (label, k, options) => select(label, filters[k], options, v => { filters[k] = v; render(); }); return [...title('Verlauf', 'Historische Sätze und Korrekturen.'), card(f('Trainingseinheit', 'unit', byName('templates')), f('Übung', 'exercise', byName('exercises')), f('Standort', 'location', byName('locations')), f('Gerät', 'device', data.devices.map(d => [d.id, d.name + ' · ' + locName(d.locationId)]))), ...sessions.map(s => card(div('row between', h(s.name), el('span', { class: 'tag' }, s.state === 'done' ? 'Abgeschlossen' : 'Begonnen')), p(`${displayDate(s.date)} · ${s.locationName || 'Standort nicht angegeben'}`), ...s.items.filter(x => (!filters.exercise || x.exerciseId === filters.exercise) && (!filters.device || x.deviceId === filters.device) && (!filters.location || x.locationId === filters.location)).map(x => div('line', el('strong', {}, x.name + (x.skipped ? ' (übersprungen)' : '')), p(`${x.deviceName || 'Gerät nicht angegeben'} · ${x.locationName || 'Standort nicht angegeben'} · ${M.TYPES[x.basis]}`), ...x.sets.map((v, i) => p(`Satz ${i + 1}: ${v.weight == null && v.basis === 'none' ? 'Nicht zutreffend' : M.fmt(v.weight) + (v.weight != null ? ' kg' : '')} | ${M.fmt(v.reps)} Wdh. | ${M.fmt(v.rir)} RIR · ${M.status(v, v.basis)} · ${M.TYPES[v.basis]}`)), x.note ? p('Notiz: ' + x.note) : null)), s.note ? p('Trainingsnotiz: ' + s.note) : null, button('Training bearbeiten', () => openSession(s), 'full'))), !sessions.length ? p('Keine passenden Trainingseinheiten.') : null, card(h('Morgengewichte und Tagesnotizen'), ...([...new Set([...data.weights, ...data.notes].map(x => x.date))].sort().reverse().map(d => div('line', el('strong', {}, displayDate(d)), ...data.weights.filter(w => w.date === d).map(w => p(`${M.fmt(w.weight)} kg · ${w.scaleName || 'Nicht angegeben'}${w.note ? ' · ' + w.note : ''}`)), p(data.notes.find(n => n.date === d)?.text || ''), row(button('Tag bearbeiten', () => { selectedDay = d; changeTab('Training'); }), button('Notizen öffnen', () => { selectedDay = d; changeTab('Zusatzinformationen'); }))))))]; }
function reports() { const result = M.report(data, ...period); const preview = el('textarea', { class: 'report', readonly: '', 'aria-label': 'Berichtsvorschau' }, result); return [...title('Bericht', 'Dein Trainingsprotokoll für den Coach.'), card(div('grid', ...['current', 'last', 'seven'].map((k, i) => button(['Aktuelle Woche', 'Letzte Woche', 'Letzte 7 Tage'][i], () => { period = M.range(k); render(); })), button('Individueller Zeitraum', () => $('#report-from').focus())), div('grid', el('label', {}, 'Von', el('input', { id: 'report-from', type: 'date', value: period[0], onchange: e => { period[0] = e.target.value; render(); } })), el('label', {}, 'Bis', el('input', { type: 'date', value: period[1], onchange: e => { period[1] = e.target.value; render(); } })))), card(h('Vollständige Vorschau'), failed.size ? p('Achtung: Es gibt nicht erfolgreich gespeicherte Änderungen.', 'error') : null, preview, button('Wochenbericht kopieren', async () => { try {
        await navigator.clipboard.writeText(result);
        toast('Wochenbericht kopiert.');
    }
    catch {
        preview.focus();
        preview.select();
        toast('Bitte markierten Text manuell kopieren.');
    } }, 'primary full', !period[0] || !period[1] || period[0] > period[1]), button('Text markieren', () => { preview.focus(); preview.select(); }, 'full'))]; }
function settings() { const master = (k, label, fields) => { const entry = (r, isNew = false) => { const nodes = fields(r, isNew); return div('line', isNew ? el('strong', {}, 'Neu anlegen') : el('strong', { class: 'wrap' }, r.name), ...nodes, button(isNew ? 'Anlegen' : 'Änderungen speichern', () => { if (!r.name.trim()) {
    toast('Bitte einen Namen eingeben.');
    return;
} if (k === 'devices' && !r.locationId) {
    toast('Bitte Standort auswählen.');
    return;
} persist(k, r); render(); toast('Eintrag übernommen.'); }, 'full')); }; const fresh = { id: M.id(), name: '', ...(k === 'locations' ? { chain: '' } : k === 'devices' ? { locationId: null, basis: 'machine', manufacturer: '', model: '', note: '', exerciseIds: [] } : {}) }; return card(h(label), ...data[k].map(r => { const edit = M.clone(r); return el('details', {}, el('summary', {}, r.name), entry(edit)); }), entry(fresh, true)); }; const named = r => input('Name', r.name, v => r.name = v); const prefs = data.settings[0]; return [...title('Einstellungen', 'Stammdaten, Datensicherung und Offline-Betrieb.'), card(h('Datenspeicherung'), p(offline ? 'Offline-Paket eingerichtet.' : 'Offline-Paket noch nicht bestätigt.'), p('Alle Trainingsdaten bleiben lokal. Das Löschen von Website-Daten, eine Neuinstallation, ein Gerätewechsel oder eine andere Web-App-Adresse können zum Verlust führen. Safari und die Home-Bildschirm-App können getrennte Datenbestände haben.'), !navigator.locks ? p('Dieser Browser unterstützt keine Schreibsperre zwischen Tabs. Nur eine Instanz gleichzeitig verwenden.') : null, p('Regelmäßig JSON-Backups sichern. Diese enthalten persönliche Daten und sind nicht verschlüsselt.'), button('Dauerhafte Speicherung anfragen', async () => { try {
        const ok = await navigator.storage?.persist?.();
        toast(ok ? 'Browser meldet dauerhaften Speichermodus. Backup weiterhin empfohlen.' : 'Speicherschutz nicht gewährt oder nicht unterstützt.');
    }
    catch {
        toast('Speicherschutz nicht verfügbar.');
    } }, 'full'), p('Letzter erzeugter Export: ' + (prefs.lastBackup ? new Date(prefs.lastBackup).toLocaleString('de-DE') : 'Noch keiner'))), card(h('Backup'), p('Export erstellt eine vollständige JSON-Datei. Prüfe, dass sie in der Dateien-App gespeichert wurde.'), button('Vollständiges Backup exportieren', () => action(async () => { const t = M.now(); const d = await DB.readAll(db); d.settings[0].lastBackup = t; prepared = new File([JSON.stringify(M.backup(d), null, 2)], `TrainingLog_Backup_${M.day()}.json`, { type: 'application/json' }); prefs.lastBackup = t; await persist('settings', prefs); render(); toast('Backup vorbereitet. Jetzt teilen oder herunterladen.'); }), 'primary full'), prepared ? row(button('Backup teilen / Dateien', async () => { try {
        if (navigator.canShare?.({ files: [prepared] })) {
            await navigator.share({ files: [prepared], title: 'TrainingLog Backup' });
        }
        else
            toast('Teilen nicht verfügbar. Bitte herunterladen.');
    }
    catch (e) {
        if (e.name !== 'AbortError')
            toast('Teilen nicht möglich. Bitte herunterladen.');
    } }), button('JSON herunterladen', () => { const a = el('a', { href: URL.createObjectURL(prepared), download: prepared.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); })) : null, h('Backup wiederherstellen'), p('Vorher ein aktuelles Backup exportieren. Die Wiederherstellung ersetzt alle lokalen Daten.'), el('label', {}, 'JSON-Datei auswählen', el('input', { type: 'file', accept: '.json,application/json', onchange: async (e) => { const f = e.target.files[0]; if (!f)
            return; try {
            if (f.size > 100 * 1024 * 1024)
                throw Error('Datei zu groß (maximal 100 MB).');
            const b = JSON.parse(await f.text()), d = M.validateBackup(b);
            const preview = `Backup vom ${b.exportedAt}\n${d.sessions.length} Trainings, ${d.exercises.length} Übungen, ${d.devices.length} Geräte, ${d.locations.length} Standorte, ${d.weights.length} Gewichte, ${d.notes.length} Tagesnotizen.\n\nAlle aktuellen Daten überschreiben? Vorher Backup sichern.`;
            if (!confirm(preview))
                return;
            await action(async () => { await DB.restore(db, b); data = await DB.readAll(db); prepared = null; render(); toast('Backup vollständig wiederhergestellt.'); });
        }
        catch (err) {
            toast('Import fehlgeschlagen: ' + err.message);
        }
        finally {
            e.target.value = '';
        } } }))), master('locations', 'Fitnessstudio-Standorte', r => [named(r), input('Fitnessstudiokette (optional)', r.chain, v => r.chain = v)]), master('devices', 'Geräte', (r, isNew) => [named(r), isNew ? select('Standort', r.locationId, byName('locations'), v => r.locationId = v) : p('Standort: ' + locName(r.locationId) + ' (fest; für anderes Gerät neuen Eintrag anlegen)'), input('Hersteller', r.manufacturer, v => r.manufacturer = v), input('Modell', r.model, v => r.model = v), select('Standard-Gewichtsbezugsart', r.basis, optsBasis(), v => r.basis = v, false), note('Gerätenotizen', r.note, v => r.note = v), p('Zugeordnete Übungen'), ...data.exercises.map(x => el('label', {}, div('row', el('input', { type: 'checkbox', checked: r.exerciseIds.includes(x.id), onchange: e => { if (e.target.checked)
                r.exerciseIds.push(x.id);
            else
                r.exerciseIds = r.exerciseIds.filter(v => v !== x.id); } }), x.name)))]), master('scales', 'Waagen', r => [named(r)]), card(h('Installation auf dem iPhone'), p('In Safari die HTTPS-Adresse öffnen, Teilen → Zum Home-Bildschirm → Als Web-App öffnen (falls angezeigt). Anschließend die App über das neue Symbol starten und warten, bis das Offline-Paket eingerichtet ist.'), p('Bei Wechsel von Safari zur Home-Bildschirm-App: Backup in Safari exportieren, in der installierten App importieren. Danach ausschließlich diese App verwenden.')), p('TrainingLog · Version 1.1 · Ohne Konto, Tracking oder Cloud.')]; }
async function acquireWriter() { if (!navigator.locks)
    return true; return new Promise((resolve, reject) => { navigator.locks.request('traininglog-writer', { ifAvailable: true }, lock => { resolve(!!lock); return lock ? new Promise(() => { }) : undefined; }).catch(reject); }); }
async function init() { try {
    if (!await acquireWriter()) {
        save.textContent = 'Bereits geöffnet';
        main.replaceChildren(...title('TrainingLog ist bereits geöffnet', 'Bitte schließe die andere Instanz dieses Datenspeichers, damit keine Daten überschrieben werden.'), button('Erneut versuchen', () => location.reload(), 'primary full'));
        return;
    }
    db = await DB.openDB();
    data = await DB.readAll(db);
    updateSave();
    render();
    if ('serviceWorker' in navigator) {
        try {
            await navigator.serviceWorker.register('./sw.js');
            await navigator.serviceWorker.ready;
            offline = true;
            if (tab === 'Einstellungen' && !document.activeElement?.matches('input,textarea,select'))
                render();
        }
        catch (e) {
            toast('Offline-Einrichtung fehlgeschlagen: ' + e.message);
        }
    }
    else
        toast('Offline-Modus benötigt HTTPS oder localhost.');
}
catch (e) {
    save.textContent = 'Datenbankfehler';
    main.replaceChildren(...title('Datenbank nicht verfügbar', e.message), p('Keine Daten wurden absichtlich gelöscht. Öffne die Anwendung erneut oder überprüfe die Browser-Einstellungen.'));
} }
init();
