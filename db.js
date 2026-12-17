import { VERSION, STORES, seed, validateBackup } from './model.js';
const req = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = t => new Promise((resolve, reject) => { t.oncomplete = resolve; t.onabort = () => reject(t.error || new Error('Transaktion abgebrochen')); t.onerror = () => { }; });
export async function openDB(name = 'TrainingLog') { const r = indexedDB.open(name, VERSION); r.onupgradeneeded = e => { const db = r.result; if (e.oldVersion < 1) {
    const data = seed();
    for (const k of STORES) {
        const s = db.createObjectStore(k, { keyPath: 'id' });
        if (['sessions', 'weights', 'notes'].includes(k))
            s.createIndex('date', 'date', { unique: k === 'notes' });
        if (k === 'sessions') {
            s.createIndex('state', 'state');
            s.createIndex('templateId', 'templateId');
            s.createIndex('locationId', 'locationId');
        }
        if (k === 'devices')
            s.createIndex('locationId', 'locationId');
        if (k === 'weights')
            s.createIndex('scaleId', 'scaleId');
        for (const v of data[k])
            s.put(v);
    }
} // V1 → V2 → V3 → V4 → V5: same stores and indexes; new optional fields, old records unchanged.
}; const db = await req(r); db.onversionchange = () => db.close(); return db; }
export async function readAll(db) { const t = db.transaction(STORES, 'readonly'), end = done(t); const [data] = await Promise.all([Promise.all(STORES.map(k => req(t.objectStore(k).getAll()))), end]); return Object.fromEntries(STORES.map((k, i) => [k, data[i]])); }
export async function putMany(db, entries) { const t = db.transaction([...new Set(entries.map(([k]) => k))], 'readwrite'), end = done(t); try {
    for (const [k, v] of entries)
        t.objectStore(k).put(v);
}
catch (e) {
    t.abort();
    await end.catch(() => { });
    throw e;
} await end; }
export async function put(db, k, v) { return putMany(db, [[k, v]]); }
export async function remove(db, k, id) { const t = db.transaction(k, 'readwrite'), end = done(t); t.objectStore(k).delete(id); await end; }
export async function start(db, v) { const t = db.transaction('sessions', 'readwrite'), end = done(t), s = t.objectStore('sessions'); let selected = v; const r = s.index('state').get('active'); r.onsuccess = () => { if (r.result)
    selected = r.result;
else
    s.add(v); }; await end; return selected; }
export async function restore(db, b) { const d = validateBackup(b); const t = db.transaction(STORES, 'readwrite'), end = done(t); try {
    for (const k of STORES) {
        const s = t.objectStore(k);
        s.clear();
        for (const r of d[k])
            s.add(r);
    }
}
catch (e) {
    t.abort();
    await end.catch(() => { });
    throw e;
} await end; return d; }

// Skip a planned unit without creating a duplicate or replacing existing performance.
export async function skipUnit(db,v) {
    const t=db.transaction('sessions','readwrite'),end=done(t),store=t.objectStore('sessions');
    let conflict=false;
    const r=store.getAll();
    r.onsuccess=()=>{if(r.result.some(s=>s.templateId===v.templateId&&s.date===v.date)){conflict=true;return;}store.add(v);};
    await end;
    if(conflict)throw Error('Für diese Einheit existiert an diesem Datum bereits ein Training.');
    return v;
}
export async function resumeSkipped(db,v) {
    const t=db.transaction('sessions','readwrite'),end=done(t),store=t.objectStore('sessions');let conflict=false;
    const r=store.getAll();
    r.onsuccess=()=>{if(r.result.some(s=>s.state==='active')||!r.result.some(s=>s.id===v.id&&s.state==='skipped')){conflict=true;return;}store.put(v);};
    await end;
    if(conflict)throw Error('Bitte das aktive Training zuerst abschließen.');
    return v;
}

// Keep the compact references and remove only the explicitly planned old records atomically.
export async function retain(db, plan) {
    const next=validateBackup({format:'TrainingLog',version:VERSION,exportedAt:new Date().toISOString(),data:plan.next});
    const t=db.transaction([...new Set(['settings',...plan.deletes.map(([k])=>k)])],'readwrite'),end=done(t);
    try {
        t.objectStore('settings').put(next.settings[0]);
        for(const [k,id] of plan.deletes)t.objectStore(k).delete(id);
    }catch(e){t.abort();await end.catch(()=>{});throw e;}
    await end;
}
