export const VERSION = 1;
export const STORES = ['plans', 'templates', 'exercises', 'locations', 'devices', 'sessions', 'scales', 'weights', 'notes', 'settings'];
export const TYPES = { 'total': 'Gesamtgewicht', 'side': 'Gewicht je Seite', 'dumbbell': 'Gewicht je Kurzhantel', 'machine': 'Gerätegewicht', 'stack': 'Steckgewicht', 'none': 'Nicht zutreffend' };
export const UNITS = ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B'];
export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dateDE = s => s ? s.split('-').reverse().join('.') : 'Nicht angegeben';
export const clone = x => structuredClone(x);
export function range(kind, d = new Date()) { const a = new Date(d), b = new Date(d); if (kind === 'seven') {
    a.setDate(a.getDate() - 6);
}
else {
    a.setDate(a.getDate() - ((a.getDay() + 6) % 7) - (kind === 'last' ? 7 : 0));
    b.setTime(a.getTime());
    b.setDate(b.getDate() + 6);
} return [day(a), day(b)]; }
export function parse(raw, integer = false, allowRir = false) { const original = String(raw ?? '').trim(); const s = allowRir ? original.replace(/\s*RIR$/i, '').trim() : original; if (!s)
    return { value: null, valid: !original }; if (!(integer ? /^\d+$/ : /^\d+(?:[,.]\d+)?$/).test(s))
    return { value: null, valid: false }; const value = Number(s.replace(',', '.')); return { value: Number.isFinite(value) && (!integer || Number.isSafeInteger(value)) ? value : null, valid: Number.isFinite(value) && (!integer || Number.isSafeInteger(value)) }; }
export const fmt = v => v == null ? 'Nicht eingetragen' : String(v).replace('.', ',');
export const target = () => ({ id: id(), weight: null, reps: '', rir: '' });
export const set = (t = target(), basis = 'total', origin = 'extra') => ({ id: id(), target: clone(t), basis, origin, weight: null, reps: null, rir: null, raw: {}, skipped: false });
export const status = (s, basis) => s.skipped ? 'Ausgelassen' : Object.values(s.raw || {}).some((v) => v !== '' && v != null) && ['weight', 'reps', 'rir'].some(k => !parse(s.raw?.[k] ?? '', k !== 'weight', k === 'rir').valid) ? 'Unvollständig' : s.reps != null && s.rir != null && (s.weight != null || basis === 'none') ? 'Dokumentiert' : [s.weight, s.reps, s.rir].some(v => v != null) || Object.values(s.raw || {}).some(Boolean) ? 'Unvollständig' : 'Geplant / nicht dokumentiert';
export const seed = () => ({ plans: [{ id: 'main', name: 'Mein Trainingsplan' }], templates: UNITS.map((name, i) => ({ id: 'unit-' + i, planId: 'main', name, items: [] })), exercises: [], locations: [], devices: [], sessions: [], scales: [], weights: [], notes: [], settings: [{ id: 'prefs', lastBackup: null }] });
export function snapshot(t, data, locationId = null) {
    const items = t.items.map(p => { const loc = locationId ?? p.locationId ?? null; const dev = data.devices.find(d => d.id === p.deviceId && d.locationId === loc); return { id: id(), plannedItemId: p.id, exerciseId: p.exerciseId, name: data.exercises.find(e => e.id === p.exerciseId)?.name || 'Übung', deviceId: dev?.id ?? null, deviceName: dev?.name ?? '', locationId: loc, locationName: data.locations.find(l => l.id === loc)?.name || '', basis: p.basis ?? dev?.basis ?? 'total', hint: p.hint || '', note: '', skipped: false, sets: p.sets.map(t => set(t, p.basis ?? dev?.basis ?? 'total', 'planned')) }; });
    return { id: id(), templateId: t.id, name: t.name, date: day(), created: now(), updated: now(), state: 'active', locationId, locationName: data.locations.find(l => l.id === locationId)?.name || '', note: '', cursor: 0, planSnapshot: { templateId: t.id, name: t.name, items: t.items.map(p => ({ ...clone(p), name: data.exercises.find(e => e.id === p.exerciseId)?.name || 'Übung', deviceName: data.devices.find(d => d.id === p.deviceId)?.name || '', locationName: data.locations.find(l => l.id === p.locationId)?.name || '' })) }, items };
}
export function reference(sessions, current, ex, index) { const currentBasis = ex.sets[index]?.basis ?? ex.basis; if (!ex.deviceId || !ex.locationId)
    return null; const matches = sessions.filter(s => s.id !== current.id && s.state === 'done' && (s.date < current.date || (s.date === current.date && s.created < current.created))).sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created)); for (const s of matches) {
    for (const x of s.items) {
        if (x.exerciseId !== ex.exerciseId || x.deviceId !== ex.deviceId || x.locationId !== ex.locationId || x.skipped)
            continue;
        const v = x.sets[index];
        if (v && (v.basis ?? x.basis) === currentBasis && !v.skipped && [v.weight, v.reps, v.rir].some(n => n != null))
            return { date: s.date, ...v };
    }
} return null; }
const text = v => typeof v === 'string';
const nonneg = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const optional = (v, fn) => v === null || fn(v);
const int = v => nonneg(v) && Number.isSafeInteger(v);
const validDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
export function validateBackup(b) {
    const fail = m => { throw new Error('Ungültiges Backup: ' + m); };
    if (!b || b.format !== 'TrainingLog' || b.version !== VERSION || !text(b.exportedAt) || !b.data)
        fail('Format oder Schema-Version');
    const d = b.data;
    const maps = {};
    for (const k of STORES) {
        if (!Array.isArray(d[k]))
            fail('Tabelle ' + k);
        maps[k] = new Map();
        for (const r of d[k]) {
            if (!r || !text(r.id) || !r.id || maps[k].has(r.id))
                fail('ID in ' + k);
            maps[k].set(r.id, r);
        }
    }
    const rel = (k, v, nullable = false) => { if (nullable && v === null)
        return; if (!maps[k].has(v))
        fail('Beziehung ' + k); };
    const check = (v, m) => { if (!v)
        fail(m); };
    const name = r => check(text(r.name) && r.name.trim(), 'Name');
    const fields = (r, ks) => ks.forEach(k => check(text(r[k]), k));
    const basis = v => check(Object.hasOwn(TYPES, v), 'Gewichtsbezugsart');
    const ids = (arr) => { check(Array.isArray(arr), 'Liste'); const seen = new Set(); for (const a of arr) {
        check(a && text(a.id) && a.id && !seen.has(a.id), 'Unter-ID');
        seen.add(a.id);
    } };
    const tar = t => { check(t && text(t.id) && t.id && optional(t.weight, nonneg) && text(t.reps) && text(t.rir), 'Zielwerte'); };
    const planned = p => { rel('exercises', p.exerciseId); rel('locations', p.locationId, true); rel('devices', p.deviceId, true); if (p.deviceId)
        check(maps.devices.get(p.deviceId).locationId === p.locationId, 'Plangerätestandort'); basis(p.basis); fields(p, ['hint']); ids(p.sets); p.sets.forEach(tar); };
    for (const k of ['plans', 'templates', 'exercises', 'locations', 'devices', 'scales'])
        for (const r of d[k])
            name(r);
    for (const r of d.locations)
        fields(r, ['chain']);
    for (const r of d.devices) {
        rel('locations', r.locationId);
        basis(r.basis);
        fields(r, ['manufacturer', 'model', 'note']);
        check(Array.isArray(r.exerciseIds), 'Geräteübungen');
        for (const e of r.exerciseIds)
            rel('exercises', e);
    }
    for (const r of d.templates) {
        rel('plans', r.planId);
        ids(r.items);
        for (const p of r.items)
            planned(p);
    }
    check(d.sessions.filter(s => s.state === 'active').length <= 1, 'Mehrere aktive Trainings');
    for (const r of d.sessions) {
        rel('templates', r.templateId);
        rel('locations', r.locationId, true);
        name(r);
        fields(r, ['locationName', 'note', 'created', 'updated']);
        check(validDate(r.date) && ['active', 'done'].includes(r.state) && int(r.cursor) && Number.isFinite(Date.parse(r.created)) && Number.isFinite(Date.parse(r.updated)), 'Training');
        check(r.planSnapshot && text(r.planSnapshot.name), 'Plan-Snapshot');
        rel('templates', r.planSnapshot.templateId);
        ids(r.planSnapshot.items);
        r.planSnapshot.items.forEach(p => { planned(p); name(p); fields(p, ['deviceName', 'locationName']); });
        ids(r.items);
        check(r.cursor < Math.max(1, r.items.length), 'Übungsposition');
        for (const x of r.items) {
            rel('exercises', x.exerciseId);
            rel('locations', x.locationId, true);
            rel('devices', x.deviceId, true);
            if (x.deviceId)
                check(maps.devices.get(x.deviceId).locationId === x.locationId, 'Gerätestandort');
            check(text(x.plannedItemId) && r.planSnapshot.items.some(p => p.id === x.plannedItemId && p.exerciseId === x.exerciseId), 'Ursprüngliche Planübung');
            name(x);
            fields(x, ['locationName', 'deviceName', 'hint', 'note']);
            basis(x.basis);
            check(typeof x.skipped === 'boolean', 'Übungsstatus');
            ids(x.sets);
            for (const s of x.sets) {
                tar(s.target);
                basis(s.basis);
                check(['planned', 'extra'].includes(s.origin), 'Satzherkunft');
                check(optional(s.weight, nonneg) && optional(s.reps, int) && optional(s.rir, int) && typeof s.skipped === 'boolean' && s.raw && typeof s.raw === 'object' && !Array.isArray(s.raw), 'Satzwerte');
                for (const [k, v] of Object.entries(s.raw)) {
                    check(['weight', 'reps', 'rir'].includes(k) && text(v) && parse(v, k !== 'weight', k === 'rir').value === s[k], 'Rohwert');
                }
            }
        }
    }
    for (const r of d.weights) {
        check(validDate(r.date) && nonneg(r.weight) && r.weight > 0, 'Körpergewicht');
        rel('scales', r.scaleId, true);
        fields(r, ['note', 'scaleName']);
    }
    for (const r of d.notes) {
        check(validDate(r.date), 'Notizdatum');
        fields(r, ['text']);
    }
    check(new Set(d.notes.map(n => n.date)).size === d.notes.length, 'Doppelte Tagesnotiz');
    check(d.settings.length === 1 && maps.settings.has('prefs') && optional(d.settings[0].lastBackup, text), 'Einstellungen');
    return Object.fromEntries(STORES.map(k => [k, d[k]]));
}
export function backup(data) { return { format: 'TrainingLog', version: VERSION, exportedAt: now(), data: clone(data) }; }
export function report(data, from, to) { if (!from || !to || from > to)
    return 'Bitte einen gültigen Zeitraum auswählen.'; const inRange = r => r.date >= from && r.date <= to; const dates = [...new Set([...data.sessions, ...data.weights, ...data.notes].filter(inRange).map(r => r.date))].sort(); let out = ['TRAININGSBERICHT', `Zeitraum: ${dateDE(from)} – ${dateDE(to)}`]; const goals = t => `${fmt(t.weight)}${t.weight != null ? ' kg' : ''} | ${t.reps || 'Nicht eingetragen'} Wdh. | ${t.rir || 'Nicht eingetragen'} RIR`; for (const date of dates) {
    out.push('', dateDE(date));
    for (const w of data.weights.filter(w => w.date === date)) {
        out.push(`Morgengewicht: ${fmt(w.weight)} kg | Waage: ${w.scaleName || 'Nicht angegeben'}${w.note ? ' | Notiz: ' + w.note : ''}`);
    }
    for (const s of data.sessions.filter(s => s.date === date).sort((a, b) => a.created.localeCompare(b.created))) {
        out.push(`\n${s.name.toUpperCase()} | ${s.state === 'done' ? 'Abgeschlossen' : 'Begonnen'}`, `Standort: ${s.locationName || 'Nicht angegeben'}`);
        for (const x of s.items) {
            out.push(`\nÜbung: ${x.name}${x.skipped ? ' (übersprungen)' : ''}`, `Gerät: ${x.deviceName || 'Nicht angegeben'} | Standort: ${x.locationName || 'Nicht angegeben'} | ${TYPES[x.basis]}`);
            if (x.hint)
                out.push('Planhinweis: ' + x.hint);
            x.sets.forEach((v, i) => { out.push(`Satz ${i + 1}${v.origin === 'extra' ? ' (Zusatzsatz)' : ''} – ${x.skipped ? 'Übung übersprungen; ' : ''}${status(v, v.basis)}${v.basis !== x.basis ? ' | ' + TYPES[v.basis] : ''} | Vorgabe: ${goals(v.target)}`, `  Tatsächlich: ${v.weight == null && v.basis === 'none' ? 'Nicht zutreffend' : fmt(v.weight) + (v.weight != null ? ' kg' : '')} | ${fmt(v.reps)} Wdh. | ${fmt(v.rir)} RIR`); });
            if (x.note)
                out.push('Übungsnotiz: ' + x.note);
        }
        if (s.note)
            out.push('Trainingsnotiz: ' + s.note);
    }
    for (const n of data.notes.filter(n => n.date === date))
        if (n.text)
            out.push('Tagesnotiz: ' + n.text);
} if (!dates.length)
    out.push('Keine Einträge im Zeitraum.'); out.push('\nENDE DES TRAININGSBERICHTS'); return out.join('\n'); }
