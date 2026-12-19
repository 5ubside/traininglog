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
function prepareCatalog(file,data,setup=false,revision=false){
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
        const d=resolver(data,'devices',id,text(r.name,'Gerätename',160),{locationId:location.id, basis:b, manufacturer:optionalText(r.manufacturer,'Hersteller',160),model:optionalText(r.model,'Modell',160),note:revision&&r.refresh===true?'':optionalText(r.note,'Gerätenotiz'),exerciseIds:[]},d=>d.locationId===location.id,setup?list(r.matchNames??[],'Alternative Gerätenamen',20).map(v=>text(v,'Gerätename',160)):[]);
        if(d.basis!==b && !setup) err('Bezugsart des vorhandenen Geräts weicht ab: '+d.name);
        if(revision&&r.refresh===true){
            const name=text(r.name,'Gerätename',160);
            if(name!==d.name)d.planLabels=[...new Set([...(d.planLabels||[]),d.name])];
            d.name=name;
            if(d.basis!==b)warnings.push(name+': neue Standardbezugsart '+M.TYPES[b]+'; frühere Satzbezugsarten bleiben erhalten.');
            d.basis=b;
            if(r.manufacturer!=null)d.manufacturer=optionalText(r.manufacturer,'Hersteller',160);
            if(r.model!=null)d.model=optionalText(r.model,'Modell',160);
            if(r.note!=null)d.catalogNote=optionalText(r.note,'Inventarnotiz');
            d.archived=false;delete d.archiveReason;
        }else if(d.basis!==b && setup)warnings.push(d.name+': vorhandene Gewichtsbezugsart bleibt erhalten.');
        if(r.targetGroup!=null){
            const group=key(r.targetGroup,'Coach-Gerätegruppe');
            if(d.targetGroup&&d.targetGroup!==group)warnings.push(d.name+': vorhandene Coach-Gerätegruppe bleibt erhalten.');
            else if(d.basis===b)d.targetGroup=group;
        }
        for(const field of ['planLabels','selectionLabels','selectionGroups']){
            if(r[field]!=null&&(field==='planLabels'||revision)){
                const labels=list(r[field],'Geräte-Planbezeichnungen',60).map(v=>text(v,'Planbezeichnung',160));
                d[field]=[...new Set([...(d[field]||[]),...labels])];
            }
        }
        const wanted=list(r.exercises??[],'Geräteübungen').map(e=>get('exercises',e,false).id);
        for(const id of wanted)if(!d.exerciseIds.includes(id))d.exerciseIds.push(id);
        if(revision&&r.removeExercises!=null){
            const remove=list(r.removeExercises,'Zu entfernende fehlerhafte Zuordnungen',50).map(e=>get('exercises',e,false).id);
            if(remove.some(id=>wanted.includes(id)))err('Widersprüchliche Geräteübungen: '+d.name);
            d.exerciseIds=d.exerciseIds.filter(id=>!remove.includes(id));
        }
        return d;
    });
    return {get,warnings};
}
// A revision may include separately previewed, exact-match metadata corrections.
// Never create new training records or overwrite any actual kg, reps or RIR values.
function prepareCorrections(file,data,get,warnings){
    const changes=[],seen=new Set();
    for(const c of list(file.corrections??[],'Trainingskorrekturen',50)){
        if(!c||Object.keys(c).some(k=>!['date','unit','location','items'].includes(k)))err('Ungültige Trainingskorrektur.');
        const when=date(c.date),unit=text(c.unit,'Einheit',160),keyName=when+' '+unit;
        if(seen.has(keyName))err('Doppelte oder ungültige Trainingskorrektur.');
        seen.add(keyName);
        const loc=get('locations',c.location,false), rows=list(c.items,'Bestätigte Übungen',100);
        if(!rows.length)err('Keine bestätigten Übungen.');
        const specs=rows.map(r=>{
            if(!r||Object.keys(r).some(k=>!['exercise','toExercise','label','device','basis','expected'].includes(k))||!Object.hasOwn(r,'device'))err('Ungültige Übungskorrektur.');
            const from=get('exercises',r.exercise,false),to=r.toExercise?get('exercises',r.toExercise,false):from;
            const dev=get('devices',r.device);
            if(dev&&(dev.locationId!==loc.id||!dev.exerciseIds.includes(to.id)))err('Gerät passt nicht zur bestätigten Übung / zum Standort.');
            const b=r.basis==null?null:basis(r.basis);
            const label=r.label==null?null:text(r.label,'Tatsächliche Übungsbezeichnung',160);
            const expected=list(r.expected,'Erwartete Satzwerte',100).map(v=>{
                if(!v||Object.keys(v).some(k=>!['weight','reps','rir'].includes(k))||['weight','reps','rir'].some(k=>!Object.hasOwn(v,k)))err('Ungültige erwartete Satzwerte.');
                const out={};for(const k of ['weight','reps','rir']){const parsed=M.parseActual(k,v[k]);if(!parsed.valid)err('Ungültige erwartete Satzwerte.');out[k]=parsed.value;}
                return out;
            });
            if(!expected.length)err('Fehlende erwartete Satzwerte.');
            return {from,to,dev,b,label,expected};
        });
        const sessions=data.sessions.filter(s=>s.date===when&&s.name===unit&&s.state==='done');
        if(sessions.length!==1){warnings.push(M.dateDE(when)+' · '+unit+': keine eindeutige abgeschlossene Einheit gefunden; keine Trainingskorrektur vorgenommen.');continue;}
        const s=sessions[0],next=M.clone(s),matches=[];
        for(const spec of specs){
            const available=next.items.filter(x=>(x.exerciseId===spec.from.id||x.exerciseId===spec.to.id)&&!x.skipped&&x.sets.length===spec.expected.length&&x.sets.every((v,i)=>!v.skipped&&['weight','reps','rir'].every(k=>v[k]===spec.expected[i][k])));
            if(available.length!==1||matches.some(v=>v.item.id===available[0]?.id)){matches.length=0;break;}
            matches.push({spec,item:available[0]});
        }
        if(matches.length!==specs.length){warnings.push(M.dateDE(when)+' · '+unit+': Satzwerte oder Übungszuordnung haben sich seit dem Bericht geändert; gesamte Trainingskorrektur übersprungen.');continue;}
        if(next.locationId!==loc.id&&matches.length!==next.items.length){
            warnings.push(M.dateDE(when)+' · '+unit+': Standortwechsel erfordert bestätigte Zuordnung aller Übungen; keine Trainingskorrektur vorgenommen.');continue;
        }
        const desc=x=>[x.name,x.deviceName||'Gerät nicht angegeben',x.locationName||'Standort nicht angegeben',M.TYPES[x.basis]].join(' · ');
        let count=0;
        for(const {spec,item:x} of matches){
            const before=desc(x),oldExercise=x.exerciseId,oldBasis=x.basis;
            const oldMeta=JSON.stringify([x.exerciseId,x.name,x.deviceId,x.deviceName,x.locationId,x.locationName,x.basis,x.sets.map(v=>v.basis)]);
            x.exerciseId=spec.to.id;
            if(spec.label)x.name=spec.label;else if(oldExercise!==x.exerciseId)x.name=spec.to.name;
            // An unresolved device is not permission to erase a more recent, valid confirmation.
            const actualDevice=spec.dev??data.devices.find(d=>d.id===x.deviceId&&d.locationId===loc.id&&M.selectableDevice(d)&&d.exerciseIds.includes(x.exerciseId));
            x.deviceId=actualDevice?.id??null;x.deviceName=actualDevice?.name??'';x.deviceOptOut=false;
            x.locationId=loc.id;x.locationName=loc.name;
            if(spec.b!==null){x.basis=spec.b;x.sets.forEach(v=>v.basis=spec.b);}
            const after=desc(x);
            const newMeta=JSON.stringify([x.exerciseId,x.name,x.deviceId,x.deviceName,x.locationId,x.locationName,x.basis,x.sets.map(v=>v.basis)]);
            if(oldMeta===newMeta)continue;M.unlink(x);
            (next.deviations??=[]).push({id:M.id(),at:M.now(),kind:oldExercise===x.exerciseId?'correction':'exercise',itemId:x.id,plannedItemId:x.plannedItemId,exerciseId:x.exerciseId,from:before,to:after,reason:'correction',note:'Bestätigte Zuordnung aus Trainingsbericht; Satzwerte und Rohwerte unverändert.'+(oldBasis!==x.basis?' Gewichtsbezugsart korrigiert, keine Umrechnung.':'')});
            count++;
        }
        if(next.items.some(x=>x.locationId!==loc.id)&&next.locationId!==loc.id){warnings.push(M.dateDE(when)+' · '+unit+': nicht alle Standorte bestätigt.');continue;}
        if(count||next.locationId!==loc.id){
            next.locationId=loc.id;next.locationName=loc.name;next.updated=M.now();
            data.sessions[data.sessions.findIndex(x=>x.id===s.id)]=next;
            changes.push({date:when,unit,count,items:matches.map(({item})=>item.name+' · '+(item.deviceName||'Gerät offen')+' · '+M.TYPES[item.basis])});
        }
    }
    return changes;
}
// A v1 setup remains additive. V2 explicitly refreshes selected reference metadata,
// archives obsolete placeholders and optionally applies confirmed metadata corrections.
export function prepareSetup(file,original){
    if(!file||file.format!=='TrainingLogSetup'||![1,2].includes(file.version))err('Ungültige Standortdatei.');
    const revision=file.version===2,allowed=['format','version','name','locations','exercises','devices',...(revision?['retireDevices','corrections']:[])];
    if(Object.keys(file).some(k=>!allowed.includes(k)))err('Standortdatei enthält unerlaubte Daten.');
    const data=M.clone(original);
    const {get,warnings}=prepareCatalog(file,data,true,revision);
    if(revision)for(const r of list(file.retireDevices??[],'Historische Geräte',100)){
        if(!r||Object.keys(r).some(k=>!['id','location','reason'].includes(k)))err('Ungültige Gerätearchivierung.');
        const ref=key(r.id,'Geräte-ID'),loc=get('locations',r.location,false);
        const d=findUnique(data.devices,x=>x.id===ref||x.coachKey===ref,ref);
        if(!d)continue;
        if(d.locationId!==loc.id)err('Historisches Gerät gehört zu anderem Standort.');
        d.archived=true;d.archiveReason=text(r.reason,'Archivgrund',1000);
    }
    const corrections=revision?prepareCorrections(file,data,get,warnings):[];
    M.validateBackup(M.backup(data));
    const entries=[];
    for(const k of ['locations','exercises','devices','sessions'])for(const r of data[k])if(!same(original[k].find(v=>v.id===r.id),r))entries.push([k,r]);
    return {data,entries,info:{setup:true,revision,name:text(file.name,'Name',160),count:entries.filter(([k])=>k!=='sessions').length,locations:data.locations.length,devices:data.devices.filter(M.selectableDevice).length,archived:data.devices.filter(d=>d.archived).length,corrections,conflicts:warnings}};
}
export const prepareImport=(file,data)=>file?.format==='TrainingLogSetup'?prepareSetup(file,data):preparePlan(file,data);
export function preparePlan(file, original) {
    if(file?.version===2&&file.format==='TrainingLogPlan')return prepareSplit(file,original);
    if (!file || file.format !== 'TrainingLogPlan' || file.version !== 1) err('Falsches Format. Erwartet: TrainingLogPlan, Version 1 (kein Backup).');
    const data=M.clone(original), planKey=key(file.id,'Plan-ID'), archiveId='week:'+planKey;
    const start=date(file.from), end=date(file.to); if(start>end) err('Zeitraum ist ungültig.');
    const name=text(file.name,'Planname',160), units=list(file.units,'Einheiten',6);
    if(units.length!==6 || new Set(units.map(u=>u?.name)).size!==6 || !units.every(u=>M.UNITS.includes(u?.name))) err('Alle sechs Einheiten müssen genau einmal vorhanden sein (auch leere Einheiten sind möglich).');
    const planSource=M.clone(file);delete planSource.initial;
    if(data.settings[0].prunedPlanIds?.includes(archiveId))err('Dieser alte Plan wurde bereits importiert und im Rahmen der Aufbewahrung bereinigt. Für einen neuen Plan eine neue Plan-ID verwenden.');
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
    const catalog=Object.fromEntries(['exercises','locations','devices'].map(k=>[k,data[k].filter(r=>k!=='devices'||M.selectableDevice(r)).map(r=>({id:r.coachKey||r.id,name:r.name,...(k==='devices'?{location:data.locations.find(l=>l.id===r.locationId)?.coachKey||r.locationId,basis:r.basis,...(r.targetGroup?{targetGroup:r.targetGroup}:{}),exercises:r.exerciseIds.map(id=>data.exercises.find(e=>e.id===id)?.coachKey||id)}:{})}))]));
 return `Erstelle eine herunterladbare JSON-Datei nach TrainingLogPlan Version 2. Neue id für jeden neuen Durchlauf. Behalte id für den Split und erhöhe revision als eindeutigen Text bei jeder Änderung. Jedes Vorkommen hat eine eigene stabile id, auch bei gleichem Namen. Ordne units chronologisch mit lokalen Daten YYYY-MM-DD. Ein Ruhetag hat restDay true und keine Übungen. Kein initial, keine Ist-Werte, keine Fotos. Verwende vorhandene IDs aus meinem Katalog. Ergänze neue exercises mit id und name, locations mit id und name und devices mit id, name, location, basis und exercises als ID-Liste. Optionale location und device je Übung nur bei bekannter Zuordnung. basis ist `+Object.keys(M.TYPES).join(', ')+`. mode ist normal (zusammen), arm (einarmig), leg (einbeinig) oder split (links und rechts getrennt ohne bekannte Arm- oder Beinzuordnung). Keine Zuordnung anhand des Namens raten. Ein Objekt je Arbeitssatz oder Paar, optionale left und right überschreiben Einzelziele. Gewicht als Zahl, Bereich oder null, reps und rir als Text, keine erfundenen Angaben. hint ist auf jeder Ebene möglich, technique und alternatives als Text je Übung. Für Zeitbereiche setze rest je Übung als Text, etwa "60–90 s" oder "2–3 min". Für feste Zeiten setze pause in ganzen Sekunden je Übung oder Satz. Eine Satzvorgabe hat Vorrang. Verwende nur bestätigte Vorgaben. Die Beispieldaten dienen allein dem Format.\n`+JSON.stringify(sample,null,2)+'\nKatalog\n'+JSON.stringify(catalog,null,2);
}
export const sample={format:'TrainingLogPlan',version:2,id:'demo',revision:'1',name:'Beispielsplit',hint:'Beispiel ohne Ist-Daten',locations:[{id:'ort',name:'Teststudio'}],exercises:[{id:'zug',name:'Rudern'}],devices:[{id:'d',location:'ort',name:'Testzug',basis:'stack',exercises:['zug']}],units:[
 {id:'r',name:'Ruhetag',date:'2027-01-03',restDay:true},
 ...['2027-01-04','2027-01-06'].map((date,i)=>({id:'u'+i,date,name:'Oberkörper',hint:'Kontrolliert trainieren',items:[{exercise:'zug',device:'d',mode:'split',basis:'stack',pause:90,technique:'Rumpf ruhig halten',alternatives:'Maschine',sets:Array.from({length:3},()=>({weight:12.5,reps:'10-15',rir:'1-2',right:{rir:'1'},hint:'Sauber ausführen'}))}]}))
]};
function pause(n){if(n==null)return;if(!Number.isSafeInteger(n)||n<1||n>3600)err('Pause in Sekunden von 1 bis 3600 angeben.');return n}
function splitGoal(t,mode){
 const g={...goal(t),hint:optionalText(t.hint,'Satzhinweis'),pause:pause(t.pause)};
 for(const k of ['left','right'])if(t[k]!=null){
  if(mode==='normal'||typeof t[k]!=='object'||Array.isArray(t[k]))err('Seitenziel prüfen.');
  const y={...t,...t[k]};g[k]={...goal(y),hint:optionalText(y.hint,'Hinweis'),pause:pause(y.pause)};
 }
 return g;
}
function describe(t){
 return [t.date,t.name,t.hint,...t.items.map(x=>[x.label,x.deviceLabel||x.deviceId,M.TYPES[x.basis],M.modes[x.mode],x.hint,x.rest,x.sets.length+' Sätze',...x.sets.map(y=>['','left','right'].filter(k=>!k||y[k]).map(k=>{
 const a=k?y[k]:y;return [k==='left'?'L':k?'R':'',M.fmt(a.weight)+' kg',a.reps+' Wdh.',a.rir+' RIR',a.hint,a.pause?a.pause+' s':''].filter(Boolean).join(' ');
 }).join(' / '))].filter(Boolean).join(' · '))].filter(Boolean).join('\n');
}
function prepareSplit(f,original){
 if(Object.keys(f).some(k=>!['format','version','id','revision','name','hint','locations','scales','devices','exercises','units','defaultLocation'].includes(k)))err('Unerwartete Felder im Plan.');
 if(f.initial!=null)err('Keine Leistungsdaten im Plan erlaubt.');
 const keyId=key(f.id,'Plan-ID'),revision=key(f.revision,'Version'),id='split:'+JSON.stringify([keyId,revision]);
 if(original.plans.some(p=>p.id===id))err('Diese Version existiert bereits. Neue Revision verwenden.');
 const units=list(f.units,'Plantage',366);if(!units.length)err('Keine Plantage.');
 const data={...original};for(const k of ['devices','locations','exercises','scales','settings'])data[k]=M.clone(original[k]);
 data.templates=[...original.templates];data.plans=[...original.plans];
 const {get}=prepareCatalog(f,data),seen=new Set();
 const templates=units.map((u,i)=>{
  const occurrence=key(u.id,'Vorkommen'),when=date(u.date);
  if(seen.has(occurrence)||i&&when<units[i-1].date)err('Doppelte Tages-ID oder falsche Reihenfolge.');
  seen.add(occurrence);
  const items=list(u.items??[],'Übungen',100).map(p=>{
   const e=get('exercises',p.exercise,false),d=get('devices',p.device),l=get('locations',p.location),mode=p.mode??'normal';
   if(!Object.hasOwn(M.modes,mode)||d&&l&&d.locationId!==l.id)err('Ausführung oder Standort falsch.');
   if(d&&!d.exerciseIds.includes(e.id))d.exerciseIds.push(e.id);
   const sets=list(p.sets,'Sätze',100).map(t=>splitGoal(t,mode));if(!sets.length)err('Keine Sätze.');
   return {id:M.id(),mode,exerciseId:e.id,deviceId:d?.id??null,locationId:d?.locationId??l?.id??null,basis:basis(p.basis??d?.basis??'unknown'),label:optionalText(p.label,'Name')||e.name,deviceLabel:optionalText(p.deviceLabel,'Gerät')||d?.name||'',hint:[optionalText(p.hint,'Hinweis'),optionalText(p.technique,'Technik'),p.alternatives?'Alternativen · '+text(p.alternatives,'Alternative'):''].filter(Boolean).join('\n'),pause:pause(p.pause),rest:optionalText(p.rest,'Pause')||(p.pause?p.pause+' s':''),sets};
  });
  if(u.restDay!=null&&typeof u.restDay!=='boolean'||!!items.length===!!u.restDay)err('Nur Ruhetage bleiben ohne Übungen.');
  return {id:M.id(),planId:id,weekId:id,occurrence,date:when,name:text(u.name,'Titel'),restDay:!!u.restDay,hint:optionalText(u.hint,'Tageshinweis'),items};
 });
 const p={id,keyId,revision,name:text(f.name,'Planname'),hint:optionalText(f.hint,'Planhinweis'),from:templates[0].date,to:templates.at(-1).date,importedAt:M.now(),templates,order:templates.map(t=>t.id),dates:Object.fromEntries(templates.map(t=>[t.id,t.date])),rests:{},changes:[]};
 const old=data.plans.find(a=>a.id===data.settings[0].activePlanId);
 const previousVersion=data.plans.filter(v=>v.keyId===keyId).sort((a,b)=>b.importedAt.localeCompare(a.importedAt))[0];
 for(const t of templates){
  const first=data.plans.find(v=>v.keyId===keyId&&v.templates.some(a=>a.occurrence===t.occurrence))?.templates.find(a=>a.occurrence===t.occurrence);
  if(first){
   if(t.restDay!==first.restDay)err('Beim Wechsel von Training zu Ruhe eine neue Vorkommens-ID verwenden.');
   t.lineage=first.lineage||first.id;
   const prior=previousVersion.templates.find(a=>a.occurrence===t.occurrence);
   if(prior&&previousVersion.rests[prior.id])p.rests[t.id]=previousVersion.rests[prior.id];
  }
 }
 const previous=old?.templates||data.templates.filter(t=>t.planId==='main'&&t.items.length);
 const match=(a,b)=>old?.keyId===keyId&&a.occurrence===b.occurrence;
 const diff=[p.hint!==old?.hint?'Planhinweis · '+(old?.hint||'–')+' → '+(p.hint||'–'):''];
 if(old?.order&&old.keyId===keyId)diff.push('Bisherige Reihenfolge · '+previous.map(t=>t.name).join(' → ')+'\nNeue Reihenfolge · '+templates.map(t=>t.name).join(' → '));
 for(const a of previous)if(!templates.some(b=>match(a,b)))diff.push('Entfällt im neuen Plan\n'+describe(a));
 for(const b of templates){const a=previous.find(a=>match(a,b));diff.push(!a?'Neu\n'+describe(b):describe(a)===describe(b)?'Unverändert · '+b.name:'Bisher\n'+describe(a)+'\nNeu\n'+describe(b))}
 data.templates.push(...M.clone(templates));data.plans.push(p);data.settings[0].activePlanId=id;
 if(f.defaultLocation)data.settings[0].lastLocationId=get('locations',f.defaultLocation,false).id;
 const entries=[['plans',p],['settings',data.settings[0]],...data.templates.slice(original.templates.length).map(t=>['templates',t])];
 for(const k of ['locations','devices','exercises','scales'])for(const r of data[k])if(!same(original[k].find(v=>v.id===r.id),r))entries.push([k,r]);
 const rows=templates.map(t=>({name:t.name,count:t.items.length,sets:t.items.reduce((n,x)=>n+x.sets.length,0)}));
 return {data,entries,info:{name:p.name+' · '+revision,start:p.from,end:p.to,units:rows,count:rows.reduce((n,t)=>n+t.count,0),setCount:rows.reduce((n,t)=>n+t.sets,0),conflicts:[],diff:diff.filter(Boolean)}};
}
