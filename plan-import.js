import * as M from './model.js';
const err = m => { throw Error('Trainingsplandatei: ' + m); };
const text = (v, label, max=2000) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) err(label + ' fehlt oder ist ungültig.');
    return v.trim();
};
const optionalText = (v, label, max=10000) => v == null || v === '' ? '' : text(v,label,max);
const key = (v,label) => text(v,label,160);
const list = (v,label,max=500) => { if (!Array.isArray(v) || v.length > max) err(label + ' ist keine gültige Liste.'); return v; };
const date = v => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v+'T00:00:00Z').toISOString().slice(0,10) !== v) err('Ungültiges Datum.'); return v; };
const basis = v => { if (!Object.hasOwn(M.TYPES,v)) err('Ungültige Gewichtsbezugsart.'); return v; };
const norm = v => v.trim().normalize('NFC').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function findUnique(arr, pred, name) {
    const candidates = arr.filter(pred);
    if (candidates.length > 1) err('Mehrdeutige Zuordnung: ' + name + '. Bitte eindeutige ID verwenden.');
    return candidates[0];
}
function goal(t) {
    if (!t || typeof t !== 'object') err('Satzvorgabe fehlt.');
    if(['weight','rir','reps'].some(k=>t[k]!=null&&!['number','string'].includes(typeof t[k])))err('Zielwerte müssen Zahlen oder Text sein.');
    const w = M.parseTargetWeight(t.weight), rr = M.parseRir(t.rir);
    if (!w.valid || !rr.valid) err('Ungültige Zielwerte für Gewicht oder RIR.');
    const reps = t.reps == null || t.reps === '' ? '' : String(t.reps).trim().replace(/[–—]/g,'-');
    if (reps && !/^\d+(?:[,.]5)?(?:\s*-\s*\d+(?:[,.]5)?)?$/.test(reps)) err('Ungültiger Ziel-Wiederholungsbereich.');
    if (reps.includes('-')) {const [a,b]=reps.split('-').map(x=>Number(x.trim().replace(',','.'))); if(a>b) err('Wiederholungsbereich absteigend.');}
    return {id:M.id(),weight:w.value,reps:reps.replace(/\s*-\s*/g,'–').replaceAll('.',','),rir:rr.value == null ? '' : M.fmt(rr.value)};
}
function resolver(data, collection, ref, name, extra = {}, pred = () => true, aliases=[]) {
    const r = data[collection];
    let x = findUnique(r, a=>a.id===ref || a.coachKey===ref, ref);
    // Exact names are a conservative fallback only if a unique scoped match exists.
    if (!x && name) x = findUnique(r,a=>pred(a)&&[name,...aliases].some(n=>norm(a.name)===norm(n)),name);
    if (x && !pred(x)) err('Unpassende Zuordnung: ' + ref);
    if (!x) { if (!name) err('Unbekannte ID: ' + ref); x={id:M.id(),coachKey:ref,name,...extra}; r.push(x); }
    else if (!x.coachKey) x.coachKey=ref;
    else if (x.coachKey !== ref && x.id !== ref) err('Für '+name+' bereits eine andere Coach-ID vorhanden. Bitte diese verwenden.');
    return x;
}
function prepareCatalog(file,data,setup=false){
    const warnings=[];
    const refs = {locations:new Map(),devices:new Map(),scales:new Map(),exercises:new Map()};
    const addRef = (k,r,make) => { const id=key(r?.id,k+'-ID'); if(refs[k].has(id)) err('Doppelte ID in '+k+': '+id); const v=make(r,id); refs[k].set(id,v); return v; };
    const get = (k,id,nullable=true) => {
        if(id==null || id==='') { if(nullable) return null; err(k+'-ID fehlt.'); }
        return refs[k].get(id) || findUnique(data[k],r=>r.id===id||r.coachKey===id,id) || err('Unbekannte '+k+'-ID: '+id);
    };
    for(const l of list(file.locations??[],'Standorte')) addRef('locations',l,(r,id)=>resolver(data,'locations',id,text(r.name,'Standortname',160),{chain:optionalText(r.chain,'Kette',160)}));
    for(const r of list(file.scales??[],'Waagen')) addRef('scales',r,(r,id)=>resolver(data,'scales',id,text(r.name,'Waagenname',160)));
    for(const r of list(file.exercises??[],'Übungen')) addRef('exercises',r,(r,id)=>resolver(data,'exercises',id,text(r.name,'Übungsname',160)));
    for(const r of list(file.devices??[],'Geräte')) addRef('devices',r,(r,id)=>{
        const location=get('locations',r.location,false), b=basis(r.basis);
        const d=resolver(data,'devices',id,text(r.name,'Gerätename',160),{locationId:location.id, basis:b, manufacturer:optionalText(r.manufacturer,'Hersteller',160),model:optionalText(r.model,'Modell',160),note:optionalText(r.note,'Gerätenotiz'),exerciseIds:[]},d=>d.locationId===location.id,setup?list(r.matchNames??[],'Alternative Gerätenamen',20).map(v=>text(v,'Gerätename',160)):[]);
        if(d.basis!==b && !setup) err('Bezugsart des vorhandenen Geräts weicht ab: '+d.name);
        if(d.basis!==b && setup)warnings.push(d.name+': vorhandene Gewichtsbezugsart bleibt erhalten.');
        if(r.targetGroup!=null){
            const group=key(r.targetGroup,'Coach-Gerätegruppe');
            if(d.targetGroup&&d.targetGroup!==group)warnings.push(d.name+': vorhandene Coach-Gerätegruppe bleibt erhalten.');
            else if(d.basis===b)d.targetGroup=group;
        }
        if(r.planLabels!=null){
            const labels=list(r.planLabels,'Geräte-Planbezeichnungen',30).map(v=>text(v,'Planbezeichnung',160));
            d.planLabels=[...new Set([...(d.planLabels||[]),...labels])];
        }
        for(const e of list(r.exercises??[],'Geräteübungen')){ const ex=get('exercises',e,false); if(!d.exerciseIds.includes(ex.id)) d.exerciseIds.push(ex.id); }
        return d;
    });
    return {get,warnings};
}
// A setup import adds only reference data. No plans, actual sets, weights or notes are overwritten.
export function prepareSetup(file,original){
    if(!file||file.format!=='TrainingLogSetup'||file.version!==1)err('Ungültige Standortdatei.');
    if(Object.keys(file).some(k=>!['format','version','name','locations','exercises','devices'].includes(k)))err('Standortdatei enthält unerlaubte Daten.');
    const data=M.clone(original);
    const {warnings}=prepareCatalog(file,data,true);
    M.validateBackup(M.backup(data));
    const entries=[];
    for(const k of ['locations','exercises','devices'])for(const r of data[k])if(!same(original[k].find(v=>v.id===r.id),r))entries.push([k,r]);
    return {data,entries,info:{setup:true,name:text(file.name,'Name',160),count:entries.length,locations:data.locations.length,devices:data.devices.length,conflicts:warnings}};
}
export const prepareImport=(file,data)=>file?.format==='TrainingLogSetup'?prepareSetup(file,data):preparePlan(file,data);
export function preparePlan(file, original) {
    if (!file || file.format !== 'TrainingLogPlan' || file.version !== 1) err('Falsches Format. Erwartet: TrainingLogPlan, Version 1 (kein Backup).');
    const data=M.clone(original), planKey=key(file.id,'Plan-ID'), archiveId='week:'+planKey;
    const start=date(file.from), end=date(file.to); if(start>end) err('Zeitraum ist ungültig.');
    const name=text(file.name,'Planname',160), units=list(file.units,'Einheiten',6);
    if(units.length!==6 || new Set(units.map(u=>u?.name)).size!==6 || !units.every(u=>M.UNITS.includes(u?.name))) err('Alle sechs Einheiten müssen genau einmal vorhanden sein (auch leere Einheiten sind möglich).');
    const planSource=M.clone(file);delete planSource.initial;
    const existingArchive=data.plans.find(p=>p.id===archiveId);
    if (existingArchive) {
        if(!same(existingArchive.source, planSource)) err('Diese Plan-ID existiert bereits mit anderem Inhalt. Verwende eine neue Revisions-ID.');
        err('Dieser Plan wurde bereits importiert. Keine Daten wurden geändert.');
    }
    const {get}=prepareCatalog(file,data);
    let count=0, setCount=0;
    const templates=[];
    for(const u of units) {
        const t=data.templates.find(t=>t.name===u.name && t.planId==='main');
        if(!t) err('Einheit fehlt in der lokalen Datenbank: '+u.name);
        const items=list(u.items,'Übungen in '+u.name,100).map(p=>{
            const e=get('exercises',p.exercise,false), d=get('devices',p.device), l=d ? get('locations',d.locationId,false) : get('locations',p.location);
            if(d && p.location && get('locations',p.location,false).id!==d.locationId) err('Gerät am falschen Standort.');
            if(d && !d.exerciseIds.includes(e.id)) d.exerciseIds.push(e.id);
            const sets=list(p.sets,'Sätze '+e.name,100).map(goal); if(!sets.length) err('Keine Sätze für '+e.name);
            count++;setCount+=sets.length;
            return {id:M.id(),exerciseId:e.id,deviceId:d?.id??null,locationId:l?.id??null,basis:basis(p.basis??d?.basis??'unknown'),label:optionalText(p.label,'Übungsbezeichnung',160)||e.name,deviceLabel:optionalText(p.deviceLabel,'Geplantes Gerät',160),rest:optionalText(p.rest,'Satzpause',120),hint:optionalText(p.hint,'Hinweis'),sets};
        });
        t.items=items;t.hint=optionalText(u.hint,'Einheitshinweis');t.weekId=archiveId;templates.push(M.clone(t));
    }
    // Archive the plan locally, separately from personal training performances.
    data.plans.push({id:archiveId,name,from:start,to:end,templates,source:planSource, importedAt:M.now()});
    const prefs=data.settings[0]; prefs.activePlanId=archiveId;
    if(file.defaultLocation != null) prefs.lastLocationId=get('locations',file.defaultLocation,false).id;
    const info={name,start,end,count,setCount,units:templates.map(t=>({name:t.name,count:t.items.length,sets:t.items.reduce((n,x)=>n+x.sets.length,0)})),sessions:0,weights:0,notes:0,conflicts:[]};
    // One-time private migration. Existing sessions and entries never overwritten.
    if(file.initial != null) {
        if(typeof file.initial !== 'object' || Array.isArray(file.initial)) err('Ungültiger Erstimport.');
        for(const h of list(file.initial.sessions??[],'Historische Trainings',50)) {
            const when=date(h.date), t=data.templates.find(t=>t.name===h.unit && t.weekId===archiveId);
            if(!t) err('Unbekannte Einheit in Historie.');
            if(data.sessions.some(s=>s.templateId===t.id && s.date===when)){info.conflicts.push(M.dateDE(when)+' · '+t.name+' bereits vorhanden, nicht überschrieben.');continue;}
            const loc=get('locations',h.location);
            const s=M.snapshot(t,data,loc?.id??null,false);
            s.date=when;s.state='done';s.note=optionalText(h.note,'Trainingsnotiz');
            const records=list(h.items,'Historische Übungen',100);
            if(records.length!==s.items.length) err('Historie passt nicht zur Planreihenfolge: '+h.unit);
            records.forEach((v,i)=>{
                const x=s.items[i], intended=t.items[i];
                if(get('exercises',v.exercise,false).id!==x.exerciseId) err('Historische Übungsreihenfolge stimmt nicht.');
                const d=get('devices',v.device), l=get('locations',v.location??h.location);
                if(d && d.locationId!==l?.id) err('Historisches Gerät gehört zu anderem Standort.');
                if(d && !d.exerciseIds.includes(x.exerciseId)) d.exerciseIds.push(x.exerciseId);
                x.deviceId=d?.id??null;x.deviceName=d?.name??'';x.locationId=l?.id??null;x.locationName=l?.name??'';
                x.basis=basis(v.basis??d?.basis??intended.basis);x.note=optionalText(v.note,'Übungsnotiz');
                const sets=list(v.sets,'Historische Sätze',100);
                if(sets.length!==x.sets.length) err('Historische Satzanzahl stimmt nicht.');
                sets.forEach((r,j)=>{
                    const y=x.sets[j]; y.basis=x.basis;
                    for(const k of ['weight','reps','rir']){
                        const n=M.parseActual(k,r[k]);if(!n.valid) err('Ungültiger historischer Satzwert.');
                        y[k]=n.value; y.raw[k]=r[k]==null?'':M.fmt(n.value);
                    }
                });
            });
            data.sessions.push(s);info.sessions++;
        }
        for(const w of list(file.initial.weights??[],'Morgengewichte',100)) {
            const when=date(w.date), sc=get('scales',w.scale), n=M.parse(w.weight);
            if(!n.valid||!(n.value>0)) err('Ungültiges Morgengewicht.');
            if(data.weights.some(x=>x.date===when && (x.scaleId===sc?.id || !x.scaleId || !sc))) { info.conflicts.push(M.dateDE(when)+' · Morgengewicht bereits vorhanden, nicht überschrieben.');continue; }
            data.weights.push({id:M.id(),date:when,scaleId:sc?.id??null,scaleName:sc?.name??'',weight:n.value,note:optionalText(w.note,'Gewichtsnotiz')});info.weights++;
        }
        for(const n of list(file.initial.notes??[],'Tagesnotizen',100)) {
            const when=date(n.date), body=text(n.text,'Tagesnotiz',50000);
            if(data.notes.some(x=>x.date===when)){info.conflicts.push(M.dateDE(when)+' · Tagesnotiz bereits vorhanden, nicht überschrieben.');continue;}
            data.notes.push({id:M.id(),date:when,text:body});info.notes++;
        }
    }
    M.validateBackup(M.backup(data));
    const entries=[];
    for(const k of M.STORES)for(const r of data[k])if(!same(original[k].find(v=>v.id===r.id),r)) entries.push([k,r]);
    return {data,entries,info};
}
export function coachSpec(data) {
    const catalog=Object.fromEntries(['exercises','locations','devices'].map(k=>[k,data[k].map(r=>({id:r.coachKey||r.id,name:r.name,...(k==='devices'?{location:data.locations.find(l=>l.id===r.locationId)?.coachKey||r.locationId,basis:r.basis,...(r.targetGroup?{targetGroup:r.targetGroup}:{}),exercises:r.exerciseIds.map(id=>data.exercises.find(e=>e.id===id)?.coachKey||id)}:{})}))]));
    const example={format:'TrainingLogPlan',version:1,id:'2027-W01-r1',name:'Wochenplan',from:'2027-01-04',to:'2027-01-10',exercises:[{id:'beispiel-uebung',name:'Übungsname'}],units:M.UNITS.map((name,i)=>({name,hint:'',items:i===0?[{exercise:'beispiel-uebung',basis:'total',rest:'2–3 min',hint:'',sets:[{weight:'35–37,5',reps:'8–12',rir:'2–3'}]}]:[]}))};
    return 'Erstelle mir ab jetzt pro Woche ausschließlich eine herunterladbare JSON-Trainingsplandatei nach diesem Format (keine PDF, kein vollständiges Backup). Fülle alle sechs Einheiten mit den besprochenen Übungen und jeweils EINEM Objekt pro geplantem Satz. Leere Listen nur bei tatsächlich nicht geplanten Einheiten. Keine tatsächlichen Leistungen in den Plan schreiben. Verwende eindeutige neue Plan-ID je Revision, lokale ISO-Daten, Gewicht als Zahl oder Bereich, Wdh. und RIR als Text (z. B. 2–3 oder 3+), fehlende Gewichtsempfehlung null. Gewichtsbezugsarten: '+Object.entries(M.TYPES).map(([k,v])=>k+'='+v).join('; ')+'. Verwende existierende Übungs- und Geräte-IDs unverändert, auch bei Namensänderungen. Bei neuen Übungen ergänze exercises mit id und name; Geräte und Standorte nur bei eindeutig bestätigten Zuordnungen. Optionale Felder je Übung: label, deviceLabel (geplante Gerätebezeichnung), device (Geräte-ID), location (Standort-ID). Bei unbekanntem Gerät device weglassen; keine Geräte oder Gewichtsbezüge erfinden. Coach-Ziele für vergleichbare Geräte gelten als Orientierung; tatsächliche Leistungen der Standorte getrennt halten. Neue Geräte: devices=[{id,name,location,basis,exercises:[Übungs-ID],manufacturer,model,note}], neue Standorte: locations=[{id,name,chain}]. Optionale Einheitshinweise in hint, Satzpausen in rest. Die Werte im Beispiel sind rein fiktiv, NICHT übernehmen.\n\nBeispielformat:\n'+JSON.stringify(example,null,2)+'\n\nMeine vorhandenen IDs (verwende diese):\n'+JSON.stringify(catalog,null,2);
}
