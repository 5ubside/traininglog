export const VERSION = 6;
export const STORES = ['plans', 'templates', 'exercises', 'locations', 'devices', 'sessions', 'scales', 'weights', 'notes', 'settings'];
export const TYPES = { 'total': 'Gesamtgewicht', 'side': 'Gewicht je Seite', 'dumbbell': 'Gewicht je Kurzhantel', 'machine': 'Gerätegewicht', 'stack': 'Steckgewicht', 'none': 'Nicht zutreffend', 'unknown': 'Nicht angegeben' };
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
// V2: retain numeric single values; use canonical strings only for ranges and open RIR values.
const invalid = () => ({ value: null, valid: false });
export function parseReps(raw) {
    const r = parse(raw);
    return r.valid && r.value !== null && !(Number.isSafeInteger(r.value) || Number.isSafeInteger(r.value * 2)) ? invalid() : r;
}
export function parseRir(raw) {
    const original = String(raw ?? '').trim();
    if (!original) return { value: null, valid: true };
    const s = original.replace(/\s*RIR$/i, '').trim();
    const single = parse(s, true);
    if (single.valid && single.value !== null) return single;
    const plus = s.match(/^(\d+)\s*\+$/);
    if (plus) {
        const r = parse(plus[1], true);
        return r.valid ? { value: String(r.value) + '+', valid: true } : invalid();
    }
    const pair = s.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (!pair) return invalid();
    const a = parse(pair[1], true), b = parse(pair[2], true);
    return a.valid && b.valid && a.value <= b.value
        ? { value: a.value === b.value ? a.value : a.value + '–' + b.value, valid: true } : invalid();
}
export function parseTargetWeight(raw) {
    const original = String(raw ?? '').trim();
    if (!original) return { value: null, valid: true };
    const s = original.replace(/\s*kg$/i, '').trim();
    const single = parse(s);
    if (single.valid && single.value !== null) return single;
    const pair = s.match(/^(\d+(?:[,.]\d+)?)\s*[-–—]\s*(\d+(?:[,.]\d+)?)$/);
    if (!pair) return invalid();
    const a = parse(pair[1]), b = parse(pair[2]);
    return a.valid && b.valid && a.value <= b.value
        ? { value: a.value === b.value ? a.value : String(a.value).replace('.', ',') + '–' + String(b.value).replace('.', ','), valid: true } : invalid();
}
export function parseActual(k, raw) {
    return k === 'rir' ? parseRir(raw) : k === 'reps' ? parseReps(raw) : parse(raw);
}
// Old invalid text must remain unrecorded, even if it would now be valid.
export function legacyUnrecorded(k, raw, value) {
    return value === null && (k === 'reps' || k === 'rir') &&
        !parse(raw, true, k === 'rir').valid && parseActual(k, raw).valid && parseActual(k, raw).value !== null;
}
export const fmt = v => v == null ? 'Nicht eingetragen' : String(v).replace('.', ',');
export const target = () => ({ id: id(), weight: null, reps: '', rir: '' });
export const set = (t = target(), basis = 'total', origin = 'extra') => ({ id: id(), target: clone(t), basis, origin, weight: null, reps: null, rir: null, raw: {}, skipped: false });
export const status = (s, basis) => s.skipped ? 'Ausgelassen' : Object.values(s.raw || {}).some((v) => v !== '' && v != null) && ['weight', 'reps', 'rir'].some(k => !parseActual(k, s.raw?.[k] ?? '').valid || legacyUnrecorded(k, s.raw?.[k] ?? '', s[k])) ? 'Unvollständig' : s.reps != null && s.rir != null && (s.weight != null || basis === 'none') ? 'Dokumentiert' : [s.weight, s.reps, s.rir].some(v => v != null) || Object.values(s.raw || {}).some(Boolean) ? 'Unvollständig' : 'Geplant / nicht dokumentiert';
export const seed = () => ({ plans: [{ id: 'main', name: 'Mein Trainingsplan' }], templates: UNITS.map((name, i) => ({ id: 'unit-' + i, planId: 'main', name, items: [] })), exercises: [], locations: [], devices: [], sessions: [], scales: [], weights: [], notes: [], settings: [{ id: 'prefs', lastBackup: null }] });
// A known device is reused only at the identical location and for the identical exercise.
// Retired placeholders stay resolvable in history but never become a fresh default.
export const selectableDevice=d=>!!d&&!d.archived;
function recentDevice(data,exerciseId,locationId,candidates){
    const allowed=new Map(candidates.map(d=>[d.id,d]));
    for(const s of [...data.sessions].filter(s=>s.state==='done').sort((a,b)=>b.date.localeCompare(a.date)||b.created.localeCompare(a.created))){
        for(const x of s.items){
            if(x.exerciseId!==exerciseId||x.locationId!==locationId||x.skipped||!x.sets.some(v=>!v.skipped&&[v.weight,v.reps,v.rir].some(n=>n!=null)))continue;
            if(allowed.has(x.deviceId))return allowed.get(x.deviceId);
        }
    }
    const recent=(data.settings[0]?.references??[]).filter(r=>r.exerciseId===exerciseId&&r.locationId===locationId&&allowed.has(r.deviceId)).sort(newestFirst)[0];
    return recent?allowed.get(recent.deviceId):null;
}
export function preferredDevice(data,exerciseId,locationId,plannedDeviceId=null){
    if(!locationId)return null;
    const candidates=data.devices.filter(d=>selectableDevice(d)&&d.locationId===locationId&&d.exerciseIds.includes(exerciseId));
    return candidates.find(d=>d.id===plannedDeviceId)||recentDevice(data,exerciseId,locationId,candidates)||(candidates.length===1?candidates[0]:null);
}
// Selection aliases describe a plausible choice, not equivalent weight targets.
const equipmentKey=v=>String(v??'').normalize('NFC').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const matchesLabel=(d,label)=>!!label&&[d.name,...(d.planLabels||[])].some(n=>equipmentKey(n)===equipmentKey(label));
const matchesSelection=(d,p,source)=>!!(source?.targetGroup&&(d.selectionGroups||[]).includes(source.targetGroup))||
    [p?.deviceLabel,source?.name,...(source?.planLabels||[])].filter(Boolean).some(label=>(d.selectionLabels||[]).some(n=>equipmentKey(n)===equipmentKey(label)));
export function plannedDevice(p,data,locationId,reuse=true){
    if(!p||!locationId)return null;
    const valid=d=>selectableDevice(d)&&d.locationId===locationId&&d.exerciseIds.includes(p.exerciseId);
    const exact=data.devices.find(d=>d.id===p.deviceId&&valid(d));
    if(exact)return exact;
    if(!reuse)return null;
    const candidates=data.devices.filter(valid);
    const source=data.devices.find(d=>d.id===p.deviceId),group=source?.targetGroup;
    const choose=list=>list.length===1?list[0]:recentDevice(data,p.exerciseId,locationId,list);
    const exactType=candidates.filter(d=>group?d.targetGroup===group:!p.deviceId&&p.deviceLabel?matchesLabel(d,p.deviceLabel):false);
    if(exactType.length)return choose(exactType);
    if(p.deviceId||p.deviceLabel){
        const alternatives=candidates.filter(d=>matchesSelection(d,p,source));
        return choose(alternatives);
    }
    if(!p.deviceId&&!p.deviceLabel){
        const matching=candidates.filter(d=>d.basis===p.basis);
        if(matching.length===1)return matching[0];
        if(matching.length>1)return choose(matching);
        if(p.basis==='none')return null;
        return preferredDevice(data,p.exerciseId,locationId);
    }
    return null;
}
export function snapshot(t, data, locationId = null, reuse = true) {
    const items = t.items.map(p => {
        const loc = locationId ?? p.locationId ?? null;
        const dev = plannedDevice(p,data,loc,reuse);
        const basis = dev?.basis ?? p.basis ?? 'unknown';
        return { id: id(), plannedItemId: p.id, exerciseId: p.exerciseId, name: p.label || data.exercises.find(e => e.id === p.exerciseId)?.name || 'Übung',
            deviceId: dev?.id ?? null, deviceName: dev?.name ?? '', locationId: loc, locationName: data.locations.find(l => l.id === loc)?.name || '',
            basis, hint: p.hint || '', rest: p.rest || '', plannedDevice: p.deviceLabel || data.devices.find(d => d.id === p.deviceId)?.name || '', plannedBasis: p.basis, note: '', skipped: false,
            mode:p.mode||'normal',sideMode:p.sideMode,pause:p.pause, sets: expand(p.sets,p.mode,basis) };
    });
    return { ...(t.occurrence?{occurrenceKey:t.lineage||t.id}:{}),id: id(), templateId: t.id, name: t.name, date: day(), created: now(), updated: now(), state: 'active', locationId, locationName: data.locations.find(l => l.id === locationId)?.name || '', note: '', cursor: 0,
        planSnapshot: { templateId: t.id, name: t.name, weekId: t.weekId || null, hint: t.hint || '', items: t.items.map(p => ({ ...clone(p), name: p.label || data.exercises.find(e => e.id === p.exerciseId)?.name || 'Übung', deviceName: data.devices.find(d => d.id === p.deviceId)?.name || '', locationName: data.locations.find(l => l.id === p.locationId)?.name || '' })) }, items };
}
// Session-local deviations are append-only audit entries. The imported template and snapshot never change.
export const REASONS = { busy:'Gerät besetzt', unavailable:'Gerät / Übung nicht verfügbar', test:'Alternative ausprobieren', discomfort:'Unangenehme Ausführung / Beschwerden', preference:'Persönliche Präferenz', flow:'Trainingsablauf angepasst', correction:'Zuordnung korrigiert', other:'Sonstiger Grund' };
export const planItem = (session,x) => session.planSnapshot.items.find(p=>p.id===x.plannedItemId);
export const hasWork = x => x.sets.some(v=>v.skipped || status(v,v.basis)!=='Geplant / nicht dokumentiert');
export const pendingSets = x => x.sets.filter(v=>!v.skipped && status(v,v.basis)==='Geplant / nicht dokumentiert');
// A location is selected once per new session. Existing historical assignments are never guessed.
const actualPlan=(s,x)=>{
    const p=planItem(s,x);
    return p?.exerciseId===x.exerciseId?p:{exerciseId:x.exerciseId,basis:x.basis,deviceId:null,deviceLabel:''};
};
function setOpenDevice(x,d){
    if(x.deviceId!==d?.id)unlink(x);
    x.deviceId=d?.id??null;x.deviceName=d?.name??'';
    if(d){x.basis=d.basis;x.sets.forEach(v=>v.basis=d.basis);}
}
export function autoAssignOpenDevices(s,data){
    if(s.state!=='active'||!s.locationId)return 0;
    const loc=data.locations.find(l=>l.id===s.locationId);if(!loc)return 0;
    let changed=0;
    for(const x of s.items){
        if(x.skipped||hasWork(x))continue;
        let change=false;
        if(x.locationId!==loc.id){x.locationId=loc.id;x.locationName=loc.name;setOpenDevice(x,null);x.deviceOptOut=false;change=true;}
        const current=data.devices.find(d=>d.id===x.deviceId);
        if(current&&(!selectableDevice(current)||current.locationId!==loc.id||!current.exerciseIds.includes(x.exerciseId))){setOpenDevice(x,null);x.deviceOptOut=false;change=true;}
        else if(current&&current.name!==x.deviceName){setOpenDevice(x,current);change=true;}
        if(!x.deviceId&&!x.deviceOptOut){
            const d=plannedDevice(actualPlan(s,x),data,loc.id);
            if(d){setOpenDevice(x,d);change=true;}
        }
        if(change)changed++;
    }
    if(changed)s.updated=now();
    return changed;
}
// The user can confirm missing equipment for already entered sets in one dialog.
// These proposals do not change any records until confirmed.
export function missingDeviceSuggestions(s,data){
    if(s.state==='skipped'||!s.locationId||!data.locations.some(l=>l.id===s.locationId))return [];
    return s.items.flatMap(x=>{
        if(x.skipped||x.deviceId||!hasWork(x)||x.basis==='none'||x.locationId&&x.locationId!==s.locationId)return [];
        const d=plannedDevice(actualPlan(s,x),data,s.locationId);
        return d?[{itemId:x.id,deviceId:d.id,exerciseName:x.name,deviceName:d.name}]:[];
    });
}
export function confirmMissingDevice(s,itemId,d,data){
    const x=s.items.find(x=>x.id===itemId);
    if(!x||x.deviceId||!s.locationId||!d||d.locationId!==s.locationId||x.locationId&&x.locationId!==s.locationId||!data.locations.some(l=>l.id===s.locationId)||!d.exerciseIds.includes(x.exerciseId))throw Error('Gerätezuordnung ist nicht mehr eindeutig.');
    x.locationId=s.locationId;x.locationName=data.locations.find(l=>l.id===s.locationId).name;
    x.deviceId=d.id;x.deviceName=d.name;x.deviceOptOut=false;
    // Do not change any actual value, raw text, status, target or weight basis.
    appendDeviation(s,x,'correction','Gerät nicht angegeben',d.name,'correction','Tatsächlich verwendetes Gerät nachträglich bestätigt.');
    s.updated=now();
}
export function correctSessionLocation(s,locationId,data,{confirmed=false}={}){
    const loc=data.locations.find(l=>l.id===locationId);if(!loc)throw Error('Bitte einen Trainingsstandort auswählen.');
    if(s.locationId===locationId&&s.items.every(x=>x.locationId===locationId))return 0;
    if(hasSessionInput(s)&&!confirmed)throw Error('Standortkorrektur für bereits dokumentierte Sätze bestätigen.');
    s.locationId=loc.id;s.locationName=loc.name;
    for(const x of s.items){
        const d=data.devices.find(d=>d.id===x.deviceId&&d.locationId===loc.id);
        x.locationId=loc.id;x.locationName=loc.name;
        if(!d){unlink(x);x.deviceId=null;x.deviceName='';x.deviceOptOut=false;}
        // Preserve recorded and skipped sets, including their original weight basis.
    }
    s.updated=now();
    return autoAssignOpenDevices(s,data);
}
export function targetScope(session,x,basis=x.basis,devices=[]) {
    const p=planItem(session,x);
    if(!p||p.exerciseId!==x.exerciseId)return 'replacement';
    if(basis!==p.basis||basis==='unknown')return 'original';
    if(p.basis==='none'&&!p.deviceId&&!x.deviceId)return 'exact';
    if(p.deviceId&&p.locationId&&p.deviceId===x.deviceId&&p.locationId===x.locationId)return 'exact';
    const current=devices.find(d=>d.id===x.deviceId&&d.locationId===x.locationId&&d.exerciseIds.includes(x.exerciseId));
    const source=devices.find(d=>d.id===p.deviceId);
    if(current&&source?.targetGroup&&source.targetGroup===current.targetGroup&&current.basis===basis)return 'equivalent';
    if(current&&!p.deviceId&&matchesLabel(current,p.deviceLabel)&&current.basis===basis)return 'equivalent';
    if(!p.deviceId&&!p.deviceLabel)return 'general';
    return 'original';
}
export const targetApplies=(s,x,basis=x.basis,devices=[])=>['exact','equivalent','general'].includes(targetScope(s,x,basis,devices));
export const targetLabel=scope=>({exact:'Vorgabe des Coaches',equivalent:'Coach-Vorgabe · vergleichbarer Gerätetyp',general:'Coach-Vorgabe · Übungsziel',original:'Ursprüngliche Vorgabe · nur Orientierung',replacement:'Ursprüngliche Vorgabe (nicht übertragen)'}[scope]);
export function deviceReasonRequired(session,x,d,devices=[]) {
    if((d?.id??null)===x.deviceId)return false;
    if(x.deviceId)return true;
    const p=planItem(session,x);
    if(!p||p.exerciseId!==x.exerciseId)return false;
    if(d&&targetApplies(session,{...x,deviceId:d.id,locationId:d.locationId,basis:d.basis},d.basis,[...devices,d]))return false;
    // Exact proposed label can be selected even when its weight basis is still unknown.
    if(d&&(!p.deviceId&&matchesLabel(d,p.deviceLabel)||p.deviceId===d.id))return false;
    const source=devices.find(v=>v.id===p.deviceId);
    if(d&&source?.targetGroup&&source.targetGroup===d.targetGroup)return false;
    if(d&&d.exerciseIds.includes(x.exerciseId)&&matchesSelection(d,p,source))return false;
    return !!p.deviceId||!!p.deviceLabel;
}
function validateReason(reason,note) {
    if(!Object.hasOwn(REASONS,reason))throw Error('Bitte einen Grund auswählen.');
    if(typeof note!=='string'||note.length>5000)throw Error('Die Begründung ist zu lang.');
}
function appendDeviation(s,x,kind,from,to,reason,note) {
    validateReason(reason,note);
    const v={id:id(),at:now(),kind,itemId:x.id,plannedItemId:x.plannedItemId,exerciseId:x.exerciseId,from,to,reason,note:note.trim()};
    (s.deviations??=[]).push(v);
    return v;
}
const equipmentLabel=x=>x.deviceName||'Nicht angegeben';
function splitPending(s,i) {
    const old=s.items[i],remaining=pendingSets(old);
    if(!remaining.length)throw Error('Keine offenen Sätze mehr. Bei Bedarf einen Zusatzsatz hinzufügen.');
    old.sets=old.sets.filter(v=>!remaining.includes(v));
    const next={...clone(old),id:id(),sets:remaining,note:'',skipped:false};
    s.items.splice(i+1,0,next);
    return i+1;
}
// Correction is explicit: never silently reassign completed performance to another machine.
export function changeDevice(s,i,d,{reason=null,note='',correction=false,discard=false,devices=[]}={}) {
    let x=s.items[i];
    if(!x)throw Error('Übung fehlt.');
    if(d&&d.locationId!==x.locationId)throw Error('Gerät gehört zu einem anderen Standort.');
    if((d?.id??null)===x.deviceId)return i;
    const before=equipmentLabel(x),required=deviceReasonRequired(s,x,d,devices)||hasWork(x);
    if(required)validateReason(reason,note);
    if(discard){
        if(!x.sets.some(draftWeight))throw Error('Keine reinen Gewichtseingaben.');
        for(const v of x.sets.filter(draftWeight))clearEntry(s,x,v);
    }
    if(hasWork(x)&&!correction)i=splitPending(s,i);
    x=s.items[i];
    unlink(x);x.deviceId=d?.id??null;x.deviceName=d?.name??'';x.deviceOptOut=!d;
    if(d){x.basis=d.basis;x.sets.forEach(v=>{if(!correction||(!v.skipped&&status(v,v.basis)==='Geplant / nicht dokumentiert'))v.basis=d.basis;});}
    if(required)appendDeviation(s,x,correction?'correction':'device',before,equipmentLabel(x),reason,note);
    return i;
}
export function substituteExercise(s,i,e,{reason,note=''}={}) {
    let x=s.items[i];if(!x||!e?.id||!e.name?.trim())throw Error('Bitte eine Ersatzübung wählen.');
    if(x.exerciseId===e.id)throw Error('Bitte eine andere Übung auswählen.');
    validateReason(reason,note);
    const before=x.name+(x.deviceName?' ('+x.deviceName+')':'');
    if(hasWork(x))i=splitPending(s,i);
    x=s.items[i];const p=planItem(s,x);
    unlink(x);x.exerciseId=e.id;x.name=e.name;x.deviceId=null;x.deviceName='';x.deviceOptOut=false;x.basis='unknown';x.skipped=false;
    x.hint=p?.exerciseId===e.id?p.hint||'':'';x.rest=p?.exerciseId===e.id?p.rest||'':'';
    x.sets.forEach(v=>v.basis='unknown');
    appendDeviation(s,x,'exercise',before,e.name,reason,note);
    return i;
}
export function moveExercise(s,from,to,{reason,note=''}={}) {
    if(!Number.isInteger(from)||!Number.isInteger(to)||!s.items[from]||!s.items[to])throw Error('Ungültige Position.');
    if(from===to)return from;
    validateReason(reason,note);
    const [x]=s.items.splice(from,1);s.items.splice(to,0,x);
    appendDeviation(s,x,'order',x.name+' · Position '+(from+1),x.name+' · Position '+(to+1),reason,note);
    return to;
}
// A planned range is a navigation aid, never an actual logged value.
export function wheelSuggestion(session,x,index,kind,reference=null,devices=[]) {
    const v=x.sets[index];if(!v)return null;
    const prev=x.sets[index-1],k=kind==='weight'?'weight':'reps';
    if(k==='weight'&&prev&&!prev.skipped&&!x.skipped&&prev.basis===v.basis&&prev.weight!=null)return prev.weight;
    if(reference?.[k]!=null)return reference[k];
    if(!targetApplies(session,x,v.basis,devices))return null;
    if(k==='weight'){
        const parsed=parseTargetWeight(v.target?.weight);
        if(!parsed.valid||parsed.value==null)return null;
        return typeof parsed.value==='number'?parsed.value:parse(parsed.value.split('–')[0]).value;
    }
    const raw=String(v.target?.reps??'').trim();
    const match=raw.match(/^(\d+(?:[,.]5)?)(?:\s*[-–—]\s*(\d+(?:[,.]5)?))?$/);
    if(!match)return null;
    const lower=parseReps(match[1]),upper=match[2]?parseReps(match[2]):lower;
    return lower.valid&&upper.valid&&lower.value<=upper.value?lower.value:null;
}
export function wheelParts(kind,actual,suggestion=null) {
    const valid=v=>Number.isFinite(v)&&v>=0&&v<=100000;
    const start=valid(actual)?actual:valid(suggestion)?Math.floor(suggestion):0;
    const scale=kind==='reps'?2:10;
    const rounded=Math.round(start*scale),whole=Math.floor(rounded/scale),fraction=rounded%scale;
    const defaultMax=kind==='reps'?50:300,step=kind==='reps'?10:20;
    const max=Math.min(whole+300,Math.max(defaultMax,Math.ceil((whole+Math.max(step,whole*.25))/step)*step));
    const min=Math.max(0,whole-200,max-500);
    return {whole, fraction, scale, min:Math.min(whole,min),max:Math.max(whole,max),exact:actual==null||rounded/scale===actual};
}
export function exerciseState(x) {
    if (x.skipped || (x.sets.length && x.sets.every(v => v.skipped))) return 'skipped';
    if(x.sets.some(v=>v.side)&&groups(x).some(g=>g.length!==2))return 'started';
    if (x.sets.length && x.sets.every(v => v.skipped || status(v,v.basis) === 'Dokumentiert')) return x.sets.some(v => v.skipped) ? 'partial' : 'complete';
    return x.sets.some(v => v.skipped || status(v,v.basis) !== 'Geplant / nicht dokumentiert') ? 'started' : 'open';
}
export const resolvedExercise = x => ['complete','partial','skipped'].includes(exerciseState(x));
export const sessionLabel=s=>({active:'Begonnen',done:'Abgeschlossen',skipped:'Ausgelassen'}[s.state]||'Nicht angegeben');
export const hasSessionInput=s=>s.items.some(x=>x.sets.some(v=>[v.weight,v.reps,v.rir].some(n=>n!=null)||Object.values(v.raw||{}).some(v=>String(v??'').trim())));
export function skipSession(s,note=''){
    if(s.state!=='active'||hasSessionInput(s))throw Error('Dieses Training enthält bereits Eingaben. Bitte normal abschließen.');
    if(typeof note!=='string'||note.length>10000)throw Error('Bemerkung ist zu lang.');
    s.state='skipped';s.skipNote=note.trim();s.updated=now();return s;
}
export function reportIssues(data, from, to) {
    const issues = [];
    const add = (s,x,index,message,field) => issues.push({sessionId:s.id, exerciseIndex:x, setIndex:index, message,field,date:s.date,unit:s.name});
    for (const s of data.sessions.filter(s => s.state !== 'skipped' && s.date >= from && s.date <= to).sort((a,b) => a.date.localeCompare(b.date))) {
        if (s.state === 'active') add(s,null,null,'Training noch nicht abgeschlossen','finish');
        if (!s.locationId) add(s,null,null,'Trainingsstandort fehlt','location');
        s.items.forEach((x,i) => {
            if (x.skipped) return;
            const relevant = x.sets.some(v => !v.skipped);
            if (!x.sets.length) add(s,i,null,x.name + ': keine Sätze','exercise');
            if (relevant && !x.deviceId && x.sets.some(v=>!v.skipped && v.basis!=='none')) add(s,i,null,x.name + ': Gerät nicht angegeben','device');
            if (relevant && !x.locationId && s.locationId) add(s,i,null,x.name + ': Standort fehlt','location');
            if (relevant && x.locationId && s.locationId && x.locationId!==s.locationId) add(s,i,null,x.name + ': Standort weicht von der Trainingseinheit ab','location');
            const groupUnknown=x.basis==='unknown'&&x.sets.some(v=>!v.skipped)&&x.sets.filter(v=>!v.skipped).every(v=>v.basis==='unknown');
            if(groupUnknown)add(s,i,null,x.name + ': Gewichtsbezugsart fehlt','device');
            x.sets.forEach((v,j) => {
                if (v.skipped) return;
                const missing = ['weight','reps','rir'].filter(k => !(k === 'weight' && v.basis === 'none') && (v[k] == null || legacyUnrecorded(k,v.raw?.[k] ?? '',v[k]) || !parseActual(k,v.raw?.[k] ?? fmt(v[k])).valid));
                if (v.basis === 'unknown' && !groupUnknown) missing.push('basis');
                if (missing.length) {
                    const labels = {weight:'kg',reps:'Wdh.',rir:'RIR',basis:'Gewichtsbezugsart'};
                    add(s,i,j,x.name + ' · Satz ' + setName(v,j) + ': ' + missing.map(k => labels[k]).join(', ') + ' fehlt / prüfen',missing[0]);
                }
            });
        });
    }
    return issues;
}
export function reportIssueGroups(data,from,to) {
    const groups=new Map();
    for(const issue of reportIssues(data,from,to)){
        if(!groups.has(issue.sessionId))groups.set(issue.sessionId,{sessionId:issue.sessionId,date:issue.date,unit:issue.unit,issues:[],exerciseCount:0});
        groups.get(issue.sessionId).issues.push(issue);
    }
    return [...groups.values()].map(g=>({...g,exerciseCount:new Set(g.issues.filter(v=>v.exerciseIndex!=null).map(v=>v.exerciseIndex)).size}));
}
// Compact historical references retain only actual values, never plan or report records.
const refKey=r=>JSON.stringify([r.exerciseId,r.deviceId,r.locationId,r.basis,r.setIndex]);
const newestFirst=(a,b)=>b.date.localeCompare(a.date)||b.created.localeCompare(a.created);
function* sessionReferences(s){
    if(s.state!=='done')return;
    for(const x of s.items){
        if(x.skipped||!x.deviceId||!x.locationId||x.locationId!==s.locationId)continue;
        for(const [setIndex,v] of x.sets.entries()){
            const basis=v.basis??x.basis;
            if(v.skipped||basis==='unknown'||![v.weight,v.reps,v.rir].some(n=>n!=null))continue;
            yield {exerciseId:x.exerciseId,deviceId:x.deviceId,locationId:x.locationId,basis,setIndex,sessionId:s.id,date:s.date,created:s.created,weight:v.weight,reps:v.reps,rir:v.rir};
        }
    }
}
export function referenceIndex(sessions){
 const map=new Map();
 for(const s of sessions.filter(s=>s.state==='done').sort(newestFirst)){
  if(!map.has(s.locationId))map.set(s.locationId,[]);
  map.get(s.locationId).push(s);
 }
 return map;
}
export function reference(sessions,current,ex,index,compact=[]){
    const basis=ex.sets[index]?.basis??ex.basis;
    if(!ex.deviceId||!ex.locationId||basis==='unknown')return null;
    const key=refKey({...ex,basis,setIndex:index});
    const before=r=>r.date<current.date||r.date===current.date&&r.created<current.created;
    const cached=ex.sets[index]?.side?null:compact.find(r=>r.sessionId!==current.id&&before(r)&&refKey(r)===key)??null;
    const ordered=sessions instanceof Map?sessions.get(ex.locationId)||[]:sessions.filter(s=>s.state==='done'&&s.locationId===ex.locationId).sort(newestFirst);
    for(const s of ordered){
        if(s.id===current.id||!before(s))continue;
        for(const x of s.items){
            if(x.skipped||x.exerciseId!==ex.exerciseId||x.deviceId!==ex.deviceId||x.locationId!==ex.locationId)continue;
            if((x.mode||'normal')!==(ex.mode||'normal'))continue;
            const y=ex.sets[index],v=y?.side?x.sets.find(z=>z.side===y.side&&z.pair===y.pair):x.sets[index];
            if(v?.side!==y?.side)continue;
            if(v&&!v.skipped&&(v.basis??x.basis)===basis&&[v.weight,v.reps,v.rir].some(n=>n!=null)){
                const found={date:s.date,created:s.created,sessionId:s.id,...v};
                return cached&&newestFirst(cached,found)<0?cached:found;
            }
        }
    }
    return cached;
}
// V1.8: health data remains local. Optional settings fields keep schema 5 compatible.
export const HEALTH_FIELDS=['sys','dia','pulse'];
export const healthReading=()=>({sys:null,dia:null,pulse:null});
export const healthSession=(date,slot)=>({date,slot,readings:[healthReading(),healthReading()],timerUntil:null});
export const completeReading=r=>HEALTH_FIELDS.every(k=>Number.isSafeInteger(r?.[k])&&r[k]>0);
export const hasHealthReading=r=>HEALTH_FIELDS.some(k=>r?.[k]!=null);
export const completeHealthSession=s=>!!s&&s.readings.every(completeReading);
export const weekStart=date=>range('current',new Date(date+'T12:00:00'))[0];
export const weekEnd=date=>range('current',new Date(date+'T12:00:00'))[1];
export const healthSeconds=(until,at=Date.now())=>Math.max(0,Math.ceil(((until??0)-at)/1000));
export function parseHealth(raw,integer=true){
    const r=parse(raw,integer);
    return {value:r.valid&&r.value!=null&&r.value>0?r.value:null,valid:r.valid&&(r.value==null||r.value>0)};
}
const newVitals=()=>({count:0,sys:0,dia:0,pulse:0,partial:0});
function addVitals(v,readings){
    for(const r of readings){
        if(completeReading(r)){v.count++;for(const k of HEALTH_FIELDS)v[k]+=r[k];}
        else if(hasHealthReading(r))v.partial++;
    }
}
export function healthAverage(readings){const v=newVitals();addVitals(v,readings);return v;}
export const meanText=(sum,n,digits=1)=>n?new Intl.NumberFormat('de-DE',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(sum/n):'Nicht eingetragen';
export function vitalsText(v){
    return v.count?meanText(v.sys,v.count)+' / '+meanText(v.dia,v.count)+' mmHg | Puls '+meanText(v.pulse,v.count)+' bpm (n='+v.count+')':'Noch kein vollständiger Messwert';
}
export const readingText=r=>fmt(r.sys)+' / '+fmt(r.dia)+' mmHg | Puls '+fmt(r.pulse)+' bpm';
export function healthProgress(data,date=day()){
    const from=weekStart(date),to=weekEnd(date),p=data.settings[0];
    const rows=(p.healthMeasurements??[]).filter(s=>s.date>=from&&s.date<=to);
    const completeDays=new Set(rows.filter(s=>completeHealthSession(s)&&rows.some(t=>t.date===s.date&&t.slot!==s.slot&&completeHealthSession(t))).map(s=>s.date));
    return {days:completeDays.size,slots:rows.filter(completeHealthSession).length,readings:rows.flatMap(s=>s.readings).filter(completeReading).length,waist:(p.waistMeasurements??[]).find(w=>weekStart(w.date)===from)??null};
}
const newWeek=week=>({week,weights:[],vitals:newVitals()});
function weekMap(archive=[]){return new Map(archive.map(w=>[w.week,clone(w)]));}
function weekRow(map,date){const week=weekStart(date);if(!map.has(week))map.set(week,newWeek(week));return map.get(week);}
function addWeight(row,w){
    let g=row.weights.find(g=>g.scaleId===w.scaleId);
    if(!g){g={scaleId:w.scaleId,scaleName:w.scaleName||'',sum:0,count:0};row.weights.push(g);}
    g.sum+=w.weight;g.count++;
}
function populated(rows){return rows.filter(w=>w.weights.length||w.vitals.count||w.vitals.partial);}
export function healthWeeklySummaries(data,from='0001-01-01',to='9999-12-31'){
    const prefs=data.settings[0],archive=prefs.healthWeekArchive??[];
    // Only include archived week totals when the entire week is in the report interval.
    const map=weekMap(archive.filter(w=>w.week>=from&&weekEnd(w.week)<=to));
    for(const w of data.weights.filter(w=>w.date>=from&&w.date<=to))addWeight(weekRow(map,w.date),w);
    for(const s of (prefs.healthMeasurements??[]).filter(s=>s.date>=from&&s.date<=to))addVitals(weekRow(map,s.date).vitals,s.readings);
    return populated([...map.values()]).sort((a,b)=>a.week.localeCompare(b.week));
}
export function healthArchiveOverlap(data,from,to){
    return (data.settings[0].healthWeekArchive??[]).some(w=>w.week<=to&&weekEnd(w.week)>=from&&(w.week<from||weekEnd(w.week)>to));
}
function archiveOldMeasurements(next,cutoff){
    const p=next.settings[0],old=(p.healthMeasurements??[]).filter(s=>s.date<cutoff),weights=next.weights.filter(w=>w.date<cutoff);
    if(!old.length&&!weights.length)return 0;
    const map=weekMap(p.healthWeekArchive??[]);
    for(const w of weights)addWeight(weekRow(map,w.date),w);
    for(const s of old)addVitals(weekRow(map,s.date).vitals,s.readings);
    p.healthWeekArchive=populated([...map.values()]).sort((a,b)=>a.week.localeCompare(b.week));
    if(old.length)p.healthMeasurements=p.healthMeasurements.filter(s=>s.date>=cutoff);
    return old.length;
}
export function summaryLines(data,row){
    const lines=[];
    for(const g of row.weights){
        const scale=data.scales.find(s=>s.id===g.scaleId)?.name||g.scaleName||'Nicht angegeben';
        lines.push('Ø Körpergewicht · '+scale+': '+meanText(g.sum,g.count,2)+' kg (n='+g.count+')');
    }
    if(row.vitals.count||row.vitals.partial)lines.push('Ø Blutdruck und Puls: '+vitalsText(row.vitals)+(row.vitals.partial?' | '+row.vitals.partial+' unvollständige Messung(en) nicht einbezogen':''));
    return lines;
}

export function retentionPlan(data,date=new Date()){
    const cutoff=range('last',date)[0],next=clone(data),prefs=next.settings[0];
    const removed=next.sessions.filter(s=>s.state!=='active'&&s.date<cutoff);
    const refs=new Map();
    for(const r of [...(prefs.references??[]),...removed.flatMap(s=>[...sessionReferences(s)])].sort(newestFirst)){
        if(!refs.has(refKey(r)))refs.set(refKey(r),r);
    }
    const keep=new Set([prefs.activePlanId,...next.templates.map(t=>t.weekId)]);
    next.sessions=next.sessions.filter(s=>s.state==='active'||s.date>=cutoff);
    for(const s of next.sessions)keep.add(s.planSnapshot.weekId);
    next.plans=next.plans.filter(p=>!p.id.startsWith('week:')||keep.has(p.id)||p.to>=cutoff);
    const healthPruned=archiveOldMeasurements(next,cutoff);
    next.weights=next.weights.filter(w=>w.date>=cutoff);
    next.notes=next.notes.filter(n=>n.date>=cutoff);
    prefs.retention=true;
    // Keep only old plan IDs to reject accidental reimport of pruned plans.
    const retainedPlanIds=new Set(next.plans.map(p=>p.id));
    prefs.prunedPlanIds=[...new Set([...(prefs.prunedPlanIds??[]),...data.plans.filter(p=>!retainedPlanIds.has(p.id)).map(p=>p.id)])];
    prefs.references=[...refs.values()];
    const deletes=['sessions','plans','weights','notes'].flatMap(k=>{
        const remaining=new Set(next[k].map(r=>r.id));
        return data[k].filter(r=>!remaining.has(r.id)).map(r=>[k,r.id]);
    });
    validateBackup(backup(next));
    return {next,cutoff,deletes,healthPruned,referenceCount:refs.size};
}
const text = v => typeof v === 'string';
const nonneg = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const optional = (v, fn) => v === null || fn(v);
const int = v => nonneg(v) && Number.isSafeInteger(v);
const half = v => nonneg(v) && (Number.isSafeInteger(v) || Number.isSafeInteger(v * 2));
const canonical = (v, parser) => typeof v === 'string' && parser(v).valid && parser(v).value === v;
const rirValue = v => int(v) || canonical(v, parseRir);
const targetWeight = v => nonneg(v) || canonical(v, parseTargetWeight);
const validDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
export function validateBackup(b) {
    const fail = m => { throw new Error('Ungültiges Backup: ' + m); };
    if (!b || b.format !== 'TrainingLog' || ![1, 2, 3, 4, 5, VERSION].includes(b.version) || !text(b.exportedAt) || !b.data)
        fail('Format oder Schema-Version');
    const d = b.data;
    const legacy = b.version === 1;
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
    const archiveText = (r,k) => {if(r[k]!=null) check(text(r[k]),k);};
    const tar = t => { check(t && text(t.id) && t.id && optional(t.weight, legacy ? nonneg : targetWeight) && text(t.reps) && text(t.rir), 'Zielwerte'); };
    const planned = p => {
        check(Object.hasOwn(modes,p.mode??'normal')&&(p.pause==null||int(p.pause)&&p.pause>0&&p.pause<=3600),'Ausführung und Pause');
        for(const t of p.sets||[])for(const side of ['left','right'])if(t[side])tar(t[side]);
        rel('exercises', p.exerciseId); rel('locations', p.locationId, true); rel('devices', p.deviceId, true); if (p.deviceId)
        check(maps.devices.get(p.deviceId).locationId === p.locationId, 'Plangerätestandort'); basis(p.basis); fields(p, ['hint']); for(const k of ['label','deviceLabel','rest'])archiveText(p,k); ids(p.sets); p.sets.forEach(tar); };
    for (const k of ['plans', 'templates', 'exercises', 'locations', 'devices', 'scales'])
        for (const r of d[k])
            name(r);
    for (const r of d.locations)
        fields(r, ['chain']);
    for (const r of d.devices) {
        rel('locations', r.locationId);
        basis(r.basis);
        fields(r, ['manufacturer', 'model', 'note']);
        if(r.targetGroup!=null)check(text(r.targetGroup)&&r.targetGroup.length<=160,'Coach-Gerätegruppe');
        if(r.planLabels!=null)check(Array.isArray(r.planLabels)&&r.planLabels.every(v=>text(v)&&v.length<=160),'Geräte-Planbezeichnungen');
        for(const k of ['selectionLabels','selectionGroups'])if(r[k]!=null)check(Array.isArray(r[k])&&r[k].every(v=>text(v)&&v.length<=160),'Geräte-Auswahlbezeichnungen');
        if(r.archived!=null)check(typeof r.archived==='boolean','Gerätestatus');
        if(r.archiveReason!=null)check(text(r.archiveReason)&&r.archiveReason.length<=1000,'Gerätearchiv');
        if(r.catalogNote!=null)check(text(r.catalogNote)&&r.catalogNote.length<=10000,'Inventarnotiz');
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
    for(const r of d.plans.filter(p=>p.id.startsWith('week:'))) {
        check(validDate(r.from)&&validDate(r.to)&&r.from<=r.to&&text(r.importedAt)&&Array.isArray(r.templates)&&r.source?.format==='TrainingLogPlan','Planarchiv');
        ids(r.templates);
        for(const t of r.templates){rel('templates',t.id);name(t);ids(t.items);t.items.forEach(planned);}
    }
    check(d.sessions.filter(s => s.state === 'active').length <= 1, 'Mehrere aktive Trainings');
    for (const r of d.sessions) {
        rel('templates', r.templateId);
        rel('locations', r.locationId, true);
        name(r);
        fields(r, ['locationName', 'note', 'created', 'updated']);
        check(validDate(r.date) && ['active', 'done', 'skipped'].includes(r.state) && int(r.cursor) && Number.isFinite(Date.parse(r.created)) && Number.isFinite(Date.parse(r.updated)), 'Training');
        check(r.planSnapshot && text(r.planSnapshot.name), 'Plan-Snapshot');
        rel('templates', r.planSnapshot.templateId);
        ids(r.planSnapshot.items);
        r.planSnapshot.items.forEach(p => { planned(p); name(p); fields(p, ['deviceName', 'locationName']); });
        if(r.deviations!=null){
            ids(r.deviations);
            for(const v of r.deviations){fields(v,['at','kind','itemId','plannedItemId','exerciseId','from','to','reason','note']);check(Number.isFinite(Date.parse(v.at))&&['device','exercise','order','correction'].includes(v.kind)&&Object.hasOwn(REASONS,v.reason)&&v.note.length<=5000,'Planabweichung');rel('exercises',v.exerciseId);check(r.planSnapshot.items.some(p=>p.id===v.plannedItemId),'Abweichungsplan');}
        }
        ids(r.items);
        if(r.state==='skipped')check(b.version>=5&&text(r.skipNote)&&r.skipNote.length<=10000&&!hasSessionInput(r),'Ausgelassenes Training');
        check(r.cursor < Math.max(1, r.items.length), 'Übungsposition');
        for (const x of r.items) {
            rel('exercises', x.exerciseId);
            rel('locations', x.locationId, true);
            rel('devices', x.deviceId, true);
            if (x.deviceId)
                check(maps.devices.get(x.deviceId).locationId === x.locationId, 'Gerätestandort');
            check(text(x.plannedItemId) && r.planSnapshot.items.some(p => p.id === x.plannedItemId && (p.exerciseId === x.exerciseId || (r.deviations||[]).some(v=>v.kind==='exercise'&&v.plannedItemId===p.id&&v.exerciseId===x.exerciseId))), 'Ursprüngliche Planübung');
            name(x);
            fields(x, ['locationName', 'deviceName', 'hint', 'note']); for(const k of ['rest','plannedDevice'])archiveText(x,k); if(x.plannedBasis!=null)basis(x.plannedBasis);
            basis(x.basis);
            check(typeof x.skipped === 'boolean', 'Übungsstatus');
            if(x.deviceOptOut!=null)check(typeof x.deviceOptOut==='boolean','Geräteauswahl');
            ids(x.sets);
            for (const s of x.sets) {
                tar(s.target);
                basis(s.basis);
                check(['planned', 'extra'].includes(s.origin), 'Satzherkunft');
                check(optional(s.weight, nonneg) && optional(s.reps, legacy ? int : half) && optional(s.rir, legacy ? int : rirValue) && typeof s.skipped === 'boolean' && s.raw && typeof s.raw === 'object' && !Array.isArray(s.raw), 'Satzwerte');
                for (const [k, v] of Object.entries(s.raw)) {
                    check(['weight', 'reps', 'rir'].includes(k) && text(v) && (legacy ? parse(v, k !== 'weight', k === 'rir').value === s[k] : (parseActual(k, v).value === s[k] || legacyUnrecorded(k, v, s[k]))), 'Rohwert');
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
    const prefs=d.settings[0];
    if(prefs.healthMeasurements!=null){
        check(Array.isArray(prefs.healthMeasurements),'Gesundheitsmessungen');
        const keys=new Set();
        for(const m of prefs.healthMeasurements){
            check(m&&validDate(m.date)&&['am','pm'].includes(m.slot)&&Array.isArray(m.readings)&&m.readings.length===2&&optional(m.timerUntil,v=>Number.isSafeInteger(v)&&v>0),'Messzeitpunkt');
            const key=m.date+':'+m.slot;check(!keys.has(key),'Doppelte Gesundheitsmessung');keys.add(key);
            for(const r of m.readings)check(r&&HEALTH_FIELDS.every(k=>optional(r[k],v=>Number.isSafeInteger(v)&&v>0)),'Blutdruck-/Pulswerte');
        }
    }
    if(prefs.waistMeasurements!=null){
        check(Array.isArray(prefs.waistMeasurements),'Bauchumfänge');const keys=new Set();
        for(const w of prefs.waistMeasurements){
            check(w&&validDate(w.date)&&nonneg(w.cm)&&w.cm>0,'Bauchumfang');
            const key=weekStart(w.date);check(!keys.has(key),'Doppelter Bauchumfang in Kalenderwoche');keys.add(key);
        }
    }
    if(prefs.healthWeekArchive!=null){
        check(Array.isArray(prefs.healthWeekArchive),'Wochendurchschnitte');const weeks=new Set();
        for(const w of prefs.healthWeekArchive){
            check(w&&validDate(w.week)&&weekStart(w.week)===w.week&&Array.isArray(w.weights)&&!weeks.has(w.week),'Archivwoche');weeks.add(w.week);
            const scales=new Set();
            for(const g of w.weights){
                check(g&&text(g.scaleName)&&Number.isSafeInteger(g.count)&&g.count>0&&nonneg(g.sum)&&g.sum>0&&!scales.has(g.scaleId),'Gewichtsdurchschnitt');
                rel('scales',g.scaleId,true);scales.add(g.scaleId);
            }
            const v=w.vitals;
            check(v&&int(v.count)&&int(v.partial)&&HEALTH_FIELDS.every(k=>int(v[k])&&(v.count?v[k]>=v.count:v[k]===0)),'Blutdruck-/Pulsdurchschnitt');
        }
    }
    if(prefs.retention!=null)check(typeof prefs.retention==='boolean','Aufbewahrung');
    if(prefs.prunedPlanIds!=null)check(Array.isArray(prefs.prunedPlanIds)&&prefs.prunedPlanIds.every(v=>text(v)&&v.startsWith('week:'))&&new Set(prefs.prunedPlanIds).size===prefs.prunedPlanIds.length,'Alte Plan-IDs');
    if(prefs.references!=null){
        check(Array.isArray(prefs.references),'Vergleichswerte');
        const keys=new Set();
        for(const r of prefs.references){
            check(r&&text(r.sessionId)&&r.sessionId&&validDate(r.date)&&text(r.created)&&Number.isFinite(Date.parse(r.created))&&int(r.setIndex),'Vergleichsdatensatz');
            rel('exercises',r.exerciseId);rel('devices',r.deviceId);rel('locations',r.locationId);
            check(maps.devices.get(r.deviceId).locationId===r.locationId,'Vergleichsstandort');
            basis(r.basis);check(r.basis!=='unknown'&&optional(r.weight,nonneg)&&optional(r.reps,half)&&optional(r.rir,rirValue)&&[r.weight,r.reps,r.rir].some(n=>n!=null),'Vergleichswerte');
            const key=refKey(r);check(!keys.has(key),'Doppelter Vergleichswert');keys.add(key);
        }
    }
    if(prefs.activePlanId)rel('plans',prefs.activePlanId);
    for(const k of ['timer','feedback','perSide'])if(prefs[k]!=null)check(typeof prefs[k]==='boolean','Einstellungen');
    if(prefs.pause!=null)check(int(prefs.pause)&&prefs.pause>0&&prefs.pause<=3600,'Pausenlänge');
    for(const x of d.plans.filter(v=>v.id.startsWith('split:'))){
        check(Array.isArray(x.order)&&Array.isArray(x.templates)&&text(x.importedAt)&&text(x.hint),'Planversion');
        ids(x.templates);
        for(const t of x.templates){name(t);ids(t.items);t.items.forEach(planned)}
    }
    for(const device of d.devices)if(device.adjustments){
        check(typeof device.adjustments==='object'&&!Array.isArray(device.adjustments),'Geräteregister');
        for(const settings of Object.values(device.adjustments))check(settings&&typeof settings==='object'&&Object.entries(settings).every(([k,v])=>['Sitzhöhe','Lehne','Griff','Bewegungsbegrenzung','Gerätenotiz'].includes(k)&&text(v)),'Geräteeinstellungen');
    }
    validateSplit(d,maps,check,validDate,tar);
    return {...d,settings:[prefs.retention?{...prefs,retention:false}:prefs]};
}
export function noteDates(data) {
    return [...new Set([
        ...data.notes.filter(n => n.text.trim()).map(n => n.date),
        ...data.weights.filter(w => w.note.trim()).map(w => w.date),
        ...data.sessions.filter(s => s.note.trim() || s.skipNote?.trim() || s.items.some(x => x.note.trim())).map(s => s.date)
    ])].sort().reverse();
}
export function backup(data) { return { format: 'TrainingLog', version: VERSION, exportedAt: now(), data: clone(data) }; }
export function report(data, from, to) { if (!from || !to || from > to)
    return 'Bitte einen gültigen Zeitraum auswählen.'; const inRange = r => r.date >= from && r.date <= to; const prefs=data.settings[0]; const measurements=(prefs.healthMeasurements??[]).filter(s=>s.readings.some(hasHealthReading)); const waists=prefs.waistMeasurements??[]; const dates = [...new Set([...data.sessions, ...data.weights, ...data.notes,...measurements,...waists].filter(inRange).map(r => r.date))].sort(); let out = ['TRAININGSBERICHT', `Zeitraum: ${dateDE(from)} – ${dateDE(to)}`]; const refIndex=referenceIndex(data.sessions);out.push(...overview(data,from,to)); const goals = t => `${fmt(t.weight)}${t.weight != null ? ' kg' : ''} | ${t.reps || 'Nicht eingetragen'} Wdh. | ${t.rir || 'Nicht eingetragen'} RIR`; for (const date of dates) {
    out.push('', dateDE(date));
    for (const w of data.weights.filter(w => w.date === date)) {
        out.push(`Morgengewicht: ${fmt(w.weight)} kg | Waage: ${w.scaleName || 'Nicht angegeben'}${w.note ? ' | Notiz: ' + w.note : ''}`);
    }
    for(const w of waists.filter(w=>w.date===date))out.push('Bauchumfang (Bauchnabelhöhe): '+fmt(w.cm)+' cm');
    for(const m of measurements.filter(m=>m.date===date).sort((a,b)=>a.slot.localeCompare(b.slot))){
        out.push('Blutdruck und Puls – '+(m.slot==='am'?'Morgens':'Abends')+':');
        m.readings.forEach((r,i)=>out.push('  Messung '+(i+1)+': '+readingText(r)));
        const avg=healthAverage(m.readings);
        out.push('  Durchschnitt: '+vitalsText(avg)+(avg.partial?' | unvollständige Messung nicht einbezogen':''));
    }
    for (const s of data.sessions.filter(s => s.date === date).sort((a, b) => a.created.localeCompare(b.created))) {
        out.push(`\n${s.name.toUpperCase()} | ${sessionLabel(s)}`, `Standort: ${s.locationName || 'Nicht angegeben'}`);
        if(s.state==='skipped'){
            out.push('Training bewusst ausgelassen. Keine Leistung dokumentiert.');
            if(s.skipNote)out.push('Bemerkung: '+s.skipNote);
            if(s.note)out.push('Trainingsnotiz: '+s.note);
            for(const x of s.items.filter(x=>x.note))out.push('Übungsnotiz ('+x.name+'): '+x.note);
            continue;
        }
        if(s.feedback)out.push('Rückmeldung · '+s.feedback);
        if (s.planSnapshot.hint) out.push('Coach-Hinweise: ' + s.planSnapshot.hint);
        if(s.deviations?.length){
            out.push('Planabweichungen (in zeitlicher Reihenfolge):');
            const kinds={device:'Gerätewechsel',exercise:'Ersatzübung',order:'Reihenfolge',correction:'Korrektur'};
            for(const v of s.deviations)out.push('– '+kinds[v.kind]+': '+v.from+' → '+v.to+' | Grund: '+REASONS[v.reason]+(v.note?' | '+v.note:''));
            if(s.deviations.some(v=>v.kind==='order'))out.push('Geplante Reihenfolge: '+s.planSnapshot.items.map(p=>p.name).join(' → '),'Dokumentierte Reihenfolge: '+s.items.map(x=>x.name).join(' → '));
        }
        for (const x of s.items) {
            out.push(`\nÜbung: ${x.name}${x.skipped ? ' (übersprungen)' : ''}`, `Gerät: ${x.deviceName || 'Nicht angegeben'} | Standort: ${x.locationName || 'Nicht angegeben'} | ${TYPES[x.basis]}`);
            if(x.mode&&x.mode!=='normal'||planItem(s,x)?.mode&&planItem(s,x).mode!==x.mode)out.push('Satzerfassung · '+modes[x.mode]+' · geplant '+modes[planItem(s,x)?.mode||'normal']);
            if (x.hint)
                out.push('Planhinweis: ' + x.hint);
            if (x.rest||x.pause) out.push('Satzpause: ' + (x.rest||x.pause+' s'));
            const planned=planItem(s,x);
            if (planned&&planned.exerciseId!==x.exerciseId)out.push('Ersatz für: '+planned.name);
            if (x.plannedDevice || x.plannedBasis) out.push('Ursprüngliche Vorgabe bezogen auf: ' + (x.plannedDevice || planned?.name || x.name) + ' | ' + TYPES[x.plannedBasis ?? x.basis]);
            const scope=targetScope(s,x,x.basis,data.devices);
            if(scope!=='exact')out.push(targetLabel(scope)+(scope==='equivalent'?' (keine Gleichsetzung der Trainingshistorie)':''));
            x.sets.forEach((v, i) => { out.push(`Satz ${setName(v,i)}${v.origin === 'extra' ? ' (Zusatzsatz)' : ''} – ${x.skipped ? 'Übung übersprungen; ' : ''}${status(v, v.basis)}${v.basis !== x.basis ? ' | ' + TYPES[v.basis] : ''} | ${targetApplies(s,x,v.basis,data.devices)?targetLabel(targetScope(s,x,v.basis,data.devices)):'Ursprüngliche Vorgabe (nicht übertragen)'}: ${goals(v.target)}`, `  Tatsächlich: ${v.weight == null && v.basis === 'none' ? 'Nicht zutreffend' : fmt(v.weight) + (v.weight != null ? ' kg' : '')} | ${fmt(v.reps)} Wdh. | ${fmt(v.rir)} RIR`); if(v.target.hint)out.push(v.target.hint);if(v.target.pause)out.push('Pause '+v.target.pause+' s');const diff=difference(v,reference(refIndex,s,x,i,prefs.references));if(diff)out.push(diff); });
            if (x.note)
                out.push('Übungsnotiz: ' + x.note);
        }
        if (s.note)
            out.push('Trainingsnotiz: ' + s.note);
    }
    for (const n of data.notes.filter(n => n.date === date))
        if (n.text)
            out.push('Zusatzinformationen / Tagesnotiz: ' + n.text);
}
const summaries=healthWeeklySummaries(data,from,to);
if(healthArchiveOverlap(data,from,to))out.push('Hinweis: Für angeschnittene archivierte Kalenderwochen können keine exakten Teilzeitraum-Durchschnitte berechnet werden.');
if(!dates.length&&!summaries.length)out.push('Keine Einträge im Zeitraum.');
out.push('\nENDE DES TRAININGSBERICHTS'); return out.join('\n'); }

export function compareWeeks(data,row,rows=healthWeeklySummaries(data)){
    const prev=range('last',new Date(row.week+'T12:00:00'))[0];
    const prior=rows.find(w=>w.week===prev),out=[];
    const delta=(v,n=1)=>new Intl.NumberFormat('de-DE',{signDisplay:'exceptZero',minimumFractionDigits:n,maximumFractionDigits:n}).format(v);
    for(const g of row.weights){
        const old=prior?.weights.find(o=>o.scaleId===g.scaleId&&g.scaleId!=null);
        if(old)out.push('Zur Vorwoche · '+(data.scales.find(s=>s.id===g.scaleId)?.name||g.scaleName)+' '+delta(g.sum/g.count-old.sum/old.count,2)+' kg');
    }
    const a=row.vitals,b=prior?.vitals;
    if(a.count&&b?.count){
        const changes=HEALTH_FIELDS.map(k=>delta(a[k]/a.count-b[k]/b.count));
        out.push('Zur Vorwoche · Blutdruck '+changes[0]+' / '+changes[1]+' mmHg · Puls '+changes[2]+' bpm');
    }
    const waist=week=>data.settings[0].waistMeasurements?.find(w=>weekStart(w.date)===week)?.cm;
    if(waist(row.week)&&waist(prev))out.push('Zur Vorwoche · Bauchumfang '+delta(waist(row.week)-waist(prev))+' cm');
    return out;
}

export const modes={normal:'Zusammen',arm:'Einarmig',leg:'Einbeinig',split:'Links und rechts getrennt'};
export const setName=(v,j)=>v.side?v.pair+' · '+(v.side==='left'?'Links':'Rechts'):String(j+1);
export function expand(goals,mode,basis,origin='planned',offset=0){
 return goals.flatMap((t,i)=>!mode||mode==='normal'?[set(t,basis,origin)]:
 ['left','right'].map(side=>({...set({...t,...t[side]},basis,origin),side,pair:i+1+offset})));
}
export const complete=v=>status(v,v.basis)==='Dokumentiert';
export function groups(x){
 const pairs=new Map();
 for(const v of x.sets){const k=v.pair??v.id;if(!pairs.has(k))pairs.set(k,[]);pairs.get(k).push(v)}
 return [...pairs.values()];
}
export const groupDone=g=>g.length===(g[0].side?2:1)&&g.every(complete);
export function unlink(x){delete x.sourceWeight;for(const v of x.sets)delete v.linked}
export function displayed(x,v){return v.linked&&v.basis!=='none'?x.sets.find(a=>a.id===x.sourceWeight&&a.basis===v.basis)?.raw.weight??'':v.raw.weight??(v.weight==null?'':fmt(v.weight))}
export function linkWeights(x){
 const a=x.sets.find(v=>v.id===x.sourceWeight);
 if(!a||a.basis==='none')return;
 for(const v of x.sets){
  if(v===a||v.manual||v.skipped||v.basis!==a.basis||v.weight!=null)continue;
  if(v.reps==null&&v.rir==null&&!v.raw.weight)v.linked=true;
 }
}
export function parsePause(value){
 if(typeof value==='number')return Number.isInteger(value)&&value>0&&value<=3600?[value,value]:null;
 if(typeof value!=='string')return null;
 const match=/^(\d{1,4}(?:[.,]\d{1,2})?)\s*(min(?:uten?)?|sek(?:unden?)?|s)?\.?\s*(?:(?:[-–—]|bis)\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*(min(?:uten?)?|sek(?:unden?)?|s)?\.?)?$/i.exec(value.trim());
 if(!match)return null;
 const sec=(n,u)=>Number(n.replace(',','.'))*(/^m/i.test(u)?60:1);
 const a=sec(match[1],match[2]||match[4]),b=match[3]?sec(match[3],match[4]||match[2]):a;
 return Number.isInteger(a)&&Number.isInteger(b)&&a>0&&a<=b&&b<=3600?[a,b]:null;
}
export function pauseRange(x,v,prefs){
 const rest=parsePause(x.rest);
 const goal=parsePause(v.target.pause)||(rest&&rest[0]!==rest[1]?rest:parsePause(x.pause)||rest);
 const [min,max]=goal||parsePause(prefs.pause)||[90,90];
 return {min,max,standard:!goal};
}
export function stopRest(s){delete s.until;delete s.restClock}
export function restState(s,now=Date.now()){
 const c=s.restClock;
 if(!c||!s.until)return null;
 const elapsed=Math.max(0,Math.floor((now-c.start)/1000));
 return {...c,elapsed,phase:elapsed<c.min?'early':elapsed<=c.max?'ready':'late'};
}
export const draftWeight=v=>!v.skipped&&v.reps==null&&v.rir==null&&!v.raw.reps&&!v.raw.rir&&(v.weight!=null||!!v.raw.weight);
export function clearEntry(s,x,v){
 if(x.sourceWeight===v.id)unlink(x);
 if(s.restClock?.ids.includes(v.id))stopRest(s);
 for(const k of ['manual','linked','copied','completedOnce'])delete v[k];
 Object.assign(v,{weight:null,reps:null,rir:null,raw:{},skipped:false});
}
// Only reunite fragments of the same original plan item and exercise.
export function siblings(s,x){
 return s.items.filter(y=>y!==x&&x.plannedItemId&&x.plannedItemId===y.plannedItemId&&x.exerciseId===y.exerciseId&&
 (x.mode||'normal')===(y.mode||'normal')&&y.locationId===x.locationId&&
 !x.sets.some(a=>a.side&&y.sets.some(b=>a.side===b.side&&a.pair===b.pair)));
}
export function discardFragment(s,x,y){
 if(!siblings(s,x).includes(y))throw Error('Keine passende Teilübung.');
 const note=[y.note,x.note].filter(Boolean).join('\n');
 if(note.length>5000)throw Error('Bitte die Notizen zuerst kürzen.');
 for(const v of x.sets){clearEntry(s,x,v);v.basis=y.basis}
 const first=s.items.indexOf(x)<s.items.indexOf(y);
 y.sets=first?[...x.sets,...y.sets]:[...y.sets,...x.sets];
 if(y.mode&&y.mode!=='normal')y.sets.sort((a,b)=>a.pair-b.pair||a.side.localeCompare(b.side));
 y.note=note;
 appendDeviation(s,y,'correction',equipmentLabel(x),equipmentLabel(y),'correction','Fehleintrag entfernt. Satzplätze ohne Leistungswerte übernommen.');
 s.items.splice(s.items.indexOf(x),1);
 return s.cursor=s.items.indexOf(y);
}

// A linked suggestion is rendered without creating performance. Freeze on first input.
const typing=new WeakSet();
export function record(s,x,v,k,raw,r,prefs,at=Date.now(),defer=false){
 const before=complete(v);if(before&&!typing.has(v))v.completedOnce=true;
 if(k==='weight'){
  v.manual=true;delete v.linked;
  if(!x.sourceWeight&&groups(x)[0].includes(v)&&r.value!=null&&v.basis!=='none')x.sourceWeight=v.id;
 }else if(v.linked&&r.value!=null){
  const w=displayed(x,v),parsed=parseActual('weight',w);
  if(parsed.value!=null){v.raw.weight=w;v.weight=parsed.value;v.copied=true}
  delete v.linked;
 }
 v.raw[k]=raw;v[k]=r.value;v.skipped=false;x.skipped=false;
 if(k==='weight'&&v.id===x.sourceWeight)linkWeights(x);
 if(s.restClock?.ids.includes(v.id)&&!complete(v))stopRest(s);
 if(defer&&!v.completedOnce){typing.add(v);return}
 finishEntry(s,x,v,prefs,at,true);
}
export function finishEntry(s,x,v,prefs,at=Date.now(),direct=false){
 if(!direct&&!typing.has(v))return false;
 typing.delete(v);
 if(complete(v)&&!v.completedOnce){
  v.completedOnce=true;
  const group=groups(x).find(g=>g.includes(v));
  if(s.state==='active'&&prefs.timer!==false&&(prefs.perSide||groupDone(group))){
   const range=pauseRange(x,v,prefs);
   const part=prefs.perSide?[v]:group;
   s.restClock={...range,start:at,ids:part.map(a=>a.id),label:x.name+' · Satz '+(prefs.perSide?setName(v,x.sets.indexOf(v)):v.pair??(x.sets.indexOf(v)+1))};
   s.until=at+range.max*1000;
   return true;
  }
 }
}
export function timeline(plan,sessions){
 const byId=sessions instanceof Map?sessions:new Map(sessions.filter(s=>s.occurrenceKey).map(s=>[s.occurrenceKey,s]));
 return plan.order.map(id=>{
  const t=plan.templates.find(t=>t.id===id),s=byId.get(t.lineage||id);
  return {...t,due:plan.dates[id],actual:s?.date||plan.rests[id],session:s,state:s?sessionLabel(s):plan.rests[id]?'Bestätigt':'Offen'};
 });
}
export function decide(plan,sessions,id,date,choice,note=''){
 const rows=timeline(plan,sessions),t=rows.find(t=>t.id===id),next=rows.find(t=>!t.actual);
 if(!validDate(date)||!t||t.actual||!next)throw Error('Eintrag bereits bearbeitet.');
 const moved=next.id!==id,copy=clone(plan);
 if(moved||t.due!==date||choice==='skip'){
  if(!note.trim())throw Error('Bitte die Abweichung begründen.');
  if(moved&&!['swap','keep','skip'].includes(choice))throw Error('Bitte Folge auswählen.');
  const i=copy.order.indexOf(next.id),j=copy.order.indexOf(id);
  if(moved&&choice==='swap'){
   copy.order[i]=id;copy.order[j]=next.id;copy.dates[next.id]=t.due;copy.dates[id]=next.due;
  }else if(moved){copy.order.splice(j,1);copy.order.splice(i,0,id)}
  copy.changes.push({id,date,choice,note,expected:next.id,from:t.due,to:next.due});
 }
 if(t.restDay)copy.rests[id]=date;
 return copy;
}
function validateSplit(d,maps,check,date,tar){
 const seen=new Set();
 for(const p of d.plans.filter(p=>p.order)){
  check(Array.isArray(p.order)&&new Set(p.order).size===p.templates.length&&p.order.length===p.templates.length&&Array.isArray(p.changes)&&p.rests&&p.dates&&typeof p.revision==='string','Planfolge');
  check(Array.isArray(p.templates)&&p.templates.length===p.order.length&&new Set(p.templates.map(t=>t.id)).size===p.order.length&&date(p.from)&&date(p.to)&&typeof p.keyId==='string','Version');
  for(const t of p.templates){
   const orig=maps.templates.get(t.id),root=maps.templates.get(t.lineage||t.id);
   check(root&&root.occurrence===t.occurrence&&orig?.occurrence===t.occurrence&&orig?.lineage===t.lineage&&maps.plans.get(root.planId)?.keyId===p.keyId,'Vorkommens-ID');
   check(p.order.includes(t.id)&&maps.templates.get(t.id)?.planId===p.id&&date(t.date)&&date(p.dates[t.id])&&(!p.rests[t.id]||t.restDay&&date(p.rests[t.id])),'Plantag');
   for(const a of t.items)for(const v of a.sets)for(const k of ['left','right'])if(v[k])tar(v[k]);
  }
  for(const c of p.changes)check(p.order.includes(c.id)&&date(c.date)&&typeof c.note==='string'&&c.note.trim(),'Planabweichung');
 }
 for(const s of d.sessions){
  if(s.restClock!=null){
   const c=s.restClock;
   check(Number.isSafeInteger(c.start)&&parsePause(c.min)&&parsePause(c.max)&&c.min<=c.max&&typeof c.min==='number'&&typeof c.max==='number'&&typeof c.standard==='boolean'&&typeof c.label==='string'&&Array.isArray(c.ids)&&c.ids.length>=1&&c.ids.length<=2&&c.ids.every(k=>typeof k==='string')&&s.until===c.start+c.max*1000,'Satzpause');
  }
  if(s.until!=null)check(Number.isSafeInteger(s.until),'Timer');
  if(s.feedback!=null)check(typeof s.feedback==='string','Rückmeldung');
  if(s.occurrenceKey){check(!seen.has(s.occurrenceKey)&&maps.templates.get(s.occurrenceKey)?.occurrence&&s.occurrenceKey===(maps.templates.get(s.planSnapshot.templateId)?.lineage||s.planSnapshot.templateId),'Vorkommen');seen.add(s.occurrenceKey)}
  for(const x of s.items){
   check(Object.hasOwn(modes,x.mode??'normal'),'Ausführung');
   const keys=new Set();
   for(const v of x.sets){
    check((x.mode||'normal')==='normal'?!v.side:!!v.side,'Ausführungsseite');
    if(v.side){const k=v.pair+v.side;check(['left','right'].includes(v.side)&&Number.isSafeInteger(v.pair)&&v.pair>0&&!keys.has(k),'Seite');keys.add(k)}
    if(v.linked)check(v.weight===null&&x.sets.some(a=>a.id===x.sourceWeight&&a.basis===v.basis&&a!==v),'Gewichtsübernahme');
   }
  }
 }
}
export function difference(v,r){
 if(!r||!complete(v)||!complete(r))return '';
 const parts=['weight','reps','rir'].flatMap((k,i)=>{
  if(typeof v[k]!=='number'||typeof r[k]!=='number')return [];
  const n=+(v[k]-r[k]).toFixed(3);
  return [(n>0?'+':'')+fmt(n)+' '+['kg','Wdh.','RIR'][i]];
 });
 return 'Zu '+dateDE(r.date)+' · '+parts.join(' / ');
}
function sides(sessions){
 const map=new Map(),lines=[];
 for(const s of sessions.filter(s=>s.state==='done'))for(const x of s.items){
  if(x.skipped||!x.deviceId||!x.locationId)continue;
  for(const g of groups(x)){
   if(g.length!==2||!groupDone(g))continue;
   const a=g.find(v=>v.side==='left'),b=g.find(v=>v.side==='right');
   if(!a||!b||a.weight!==b.weight||a.basis!==b.basis||a.basis==='unknown'||a.rir!==b.rir||typeof a.rir!=='number')continue;
   const key=JSON.stringify([x.exerciseId,x.locationId,x.deviceId,x.mode,a.basis,a.weight,a.rir]);
   if(!map.has(key))map.set(key,{x,a,ids:new Set(),values:[]});
   const obj=map.get(key);obj.ids.add(s.id);obj.values.push(b.reps-a.reps);
  }
 }
 for(const {ids,values,x,a} of map.values()){
  if(ids.size<2||!values.every(n=>n*values[0]>0))continue;
  lines.push(x.name+' · '+x.locationName+' · '+x.deviceName+' · '+TYPES[a.basis]+' '+(a.weight==null?'':fmt(a.weight)+' kg')+' · RIR '+a.rir+' · rechts im Mittel '+fmt(+Math.abs(values.reduce((n,v)=>n+v,0)/values.length).toFixed(1))+' Wdh. '+(values[0]>0?'mehr':'weniger')+' in '+ids.size+' Einheiten ('+values.length+' Paare)');
 }
 return lines;
}
function overview(d,from,to){
 const inside=v=>v>=from&&v<=to,ss=d.sessions.filter(s=>inside(s.date)),prefs=d.settings[0];
 const lines=['','ÜBERSICHT · '+ss.filter(s=>s.state==='done').length+' Trainings abgeschlossen · '+ss.filter(s=>s.state==='active').length+' begonnen'];
 if(from!==weekStart(from)||to!==weekEnd(to)||to>day())lines.push('Teilzeitraum oder laufende Woche');
 const summaries=healthWeeklySummaries(d,from,to),prior=healthWeeklySummaries(d,range('last',new Date(from+'T12:00:00'))[0],to);
 for(const row of summaries){
  lines.push('Woche ab '+dateDE(row.week),...summaryLines(d,row));
  const waist=prefs.waistMeasurements?.find(w=>inside(w.date)&&weekStart(w.date)===row.week);
  lines.push('Bauchumfang · '+(waist?fmt(waist.cm)+' cm':'nicht eingetragen'));
  if(!row.weights.length)lines.push('Kein Morgengewicht im Zeitraum.');
  if(row.week>=from&&weekEnd(row.week)<=to)lines.push(...compareWeeks(d,row,prior));
  if(row.vitals.count<12)lines.push('Weniger als zwölf vollständige Messungen.');
 }
 if(!summaries.length)lines.push('Keine Wochenmittel verfügbar.');
 if(!summaries.length&&prefs.waistMeasurements?.some(w=>inside(w.date)))for(const w of prefs.waistMeasurements.filter(w=>inside(w.date)))lines.push('Bauchumfang · '+fmt(w.cm)+' cm',...compareWeeks(d,newWeek(weekStart(w.date)),prior));
 if(!ss.some(s=>s.state==='done'))lines.push('Keine abgeschlossene Einheit im Zeitraum.');
 if(prefs.references?.length||prefs.healthWeekArchive?.length||prefs.prunedPlanIds?.length)lines.push('Frühere Bereinigung möglich. Archivwerte ersetzen keine Einzelmessungen.');
 const byId=new Map(d.sessions.filter(s=>s.occurrenceKey).map(s=>[s.occurrenceKey,s]));
 const versions=d.plans.filter(p=>p.order);
 for(const p of versions){
  const rows=timeline(p,byId);
  const recent=versions.find(q=>q.keyId===p.keyId&&q.importedAt>p.importedAt);
  if(recent){
   if(p.changes.length&&rows.some(t=>inside(t.date)||inside(t.actual)))lines.push(p.name+' · frühere Version '+p.revision,...p.changes.map(c=>dateDE(c.date)+' '+c.note));
   continue;
  }
  if(!rows.some(t=>inside(t.date)||inside(t.actual)||inside(t.due)))continue;
  const done=rows.filter(t=>t.actual).sort((a,b)=>a.actual.localeCompare(b.actual));
  lines.push('',p.name+' · Version '+p.revision+' · Soll-Start '+dateDE(p.from)+' · Ist-Start '+dateDE(done[0]?.actual),p.hint||'','Coach-Reihenfolge');
  for(const t of p.templates)lines.push(dateDE(t.date)+' '+t.name+(t.restDay?' (Ruhe)':''));
  lines.push('Aktueller Ablauf');
  for(const t of rows)lines.push(dateDE(t.due)+' '+t.name+' · '+t.state+(t.actual?' am '+dateDE(t.actual):''));
  lines.push('Ist-Reihenfolge '+(done.map(t=>dateDE(t.actual)+' '+t.name).join(' → ')||'Noch offen'));
  for(const c of p.changes)lines.push(dateDE(c.date)+' '+({swap:'Termintausch',keep:'Abweichung',skip:'Ausgelassen',correct:'Korrektur'}[c.choice]||'Änderung')+' · '+rows.find(t=>t.id===c.expected)?.name+' → '+rows.find(t=>t.id===c.id)?.name+' · '+c.note);
 }
 return [...lines,...sides(ss),'','DETAILS'];
}

// Neutral side logging does not imply a particular limb.
export function pairStatus(g){
 const labels=['Links','Rechts'];
 const states=['left','right'].map(side=>{
  const v=g.find(a=>a.side===side);
  return !v?'fehlt':v.skipped?'ausgelassen':complete(v)?'fertig':status(v,v.basis)==='Geplant / nicht dokumentiert'?'fehlt':'unvollständig';
 });
 if(states[0]===states[1])return {fehlt:'Noch offen',fertig:'✓ Vollständig',ausgelassen:'– Ausgelassen',unvollständig:'Beide unvollständig'}[states[0]];
 return states.flatMap((s,i)=>s==='fertig'||(s==='fehlt'&&states.includes('unvollständig'))?[]:[labels[i]+' '+s]).join(' · ');
}
export function loggingMode(item,separate,planned){
 if(!separate)return 'normal';
 return [item.mode,item.sideMode,planned?.mode,planned?.sideMode].find(m=>m==='arm'||m==='leg'||m==='split')||'split';
}
export function changeLogging(item,separate,planned){
 const mode=loggingMode(item,separate,planned);
 if((item.mode||'normal')===mode)return;
 if(planned){
  if(hasWork(item)||item.skipped||item.sets.some(v=>v.manual||v.completedOnce||v.copied||v.linked||v.basis!==item.basis))
   throw Error('Die Erfassung bleibt unverändert. Eingaben, ausgelassene Sätze oder eigene Gewichtsbezüge lassen sich nicht eindeutig übertragen.');
  const next=groups(item).flatMap((g,i)=>{
   const v=g[0],source=planned.sets.find(t=>t.id===v.target.id||t.left?.id===v.target.id||t.right?.id===v.target.id);
   if(!separate&&g.length!==2)throw Error('Dieses Paar ist auf mehrere Übungen verteilt. Die Erfassung bleibt unverändert.');
   const rows=expand([source||v.target],mode,v.basis,v.origin,i);
   rows[0].id=v.id;return rows;
  });
  unlink(item);item.sets=next;
 }
 if(!separate&&item.mode)item.sideMode=item.mode;
 item.mode=mode;
}
