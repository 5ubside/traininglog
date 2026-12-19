import * as M from './model.js';
import * as DB from './db.js';
import { prepareImport, coachSpec } from './plan-import.js';
const $ = s => document.querySelector(s), main = $('#main'), save = $('#save');
let db, data, tab = 'Training', sessionId = null, planId = null, selectedDay = M.day(), filters = {}, period = M.range('current'), queue = Promise.resolve(), pending = 0, failed = new Map(), sequence = 0, busy = false, prepared = null, offline = false;
let toastTimer, openOverride = null, importFile = null, importPreview = null, importError = '', reportReview = false, focusIssue = null;
let reviewedSessions=new Set();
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
function persistMany(entries) { prepared=null; const copies = entries.map(([k, v]) => [k, M.clone(v)]); for (const [k, v] of entries) {
    const a = data[k], i = a.findIndex(r => r.id === v.id);
    if (i < 0)
        a.push(v);
    else
        a[i] = v;
} const key = entries.map(([k, v]) => k + ':' + v.id).sort().join('|'); const seq = ++sequence; pending++; updateSave(); const task = queue.then(() => DB.putMany(db, copies)).then(() => { if ((failed.get(key)?.seq ?? 0) <= seq)
    failed.delete(key); }).catch(e => { failed.set(key, { key, entries: copies, seq }); toast('Speicherfehler: ' + e.message); }).finally(() => { pending--; updateSave(); }); queue = task; return task; }
function persist(k, v) { return persistMany([[k, v]]); }
function del(k, v) { if (!confirm('Diesen Eintrag wirklich löschen?'))
    return; return action(async () => { await DB.remove(db, k, v.id); data[k] = data[k].filter(r => r.id !== v.id); render(); }); }
async function action(fn,onError=toast) { if (busy) { onError('Vorgang läuft – bitte kurz warten.'); return; } busy = true; try {
    await queue;
    if (failed.size)
        throw Error('Bitte zuerst den Speicherfehler beheben.');
    await fn();
}
catch (e) {
    onError(e.message);
}
finally {
    busy = false;
} }
const lookup = (k, id) => data[k].find(r => r.id === id);
const active = () => data.sessions.find(s => s.state === 'active');
const byName = k => data[k].map(r => [r.id, r.name]);
const optsBasis = () => Object.entries(M.TYPES);
const locName = id => lookup('locations', id)?.name || '';
function input(label, value, onchange, { type = 'text', mode, placeholder = '', numeric = false, integer = false, allowRir = false, positive = false, shortLabel=label, parser = null, legacyPending = false, errorText = 'Ungültige Zahl' } = {}) { const err = el('span', { class: 'error' }); const n = el('input', { type, value: value ?? '', inputmode: mode, placeholder, autocomplete: 'off', 'aria-label': label, [type === 'date' ? 'onchange' : 'oninput']: e => { const v = e.target.value; if (numeric) {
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
} return el('label', {}, shortLabel, n, err); }
function select(label, value, options, fn, empty = true, emptyLabel = 'Nicht angegeben') { const n = el('select', { 'aria-label': label, onchange: e => fn(e.target.value || null) }); if (empty)
    n.append(el('option', { value: '' }, emptyLabel)); for (const [v, t] of options)
    n.append(el('option', { value: v }, t)); n.value = value ?? ''; return el('label', {}, label, n); }
function note(label, value, fn, max=null) { return el('label', {}, label, el('textarea', { 'aria-label': label, maxlength:max, placeholder: 'Optional', oninput: e => fn(e.target.value) }, value || '')); }
let activeDialog=null,gestureActive=false,gestureUntil=0;
document.addEventListener?.('pointerdown',()=>{gestureActive=true;},{capture:true});
function endGesture(){gestureActive=false;gestureUntil=Date.now()+180;}
for(const event of ['pointerup','pointercancel','click'])document.addEventListener?.(event,endGesture,{capture:true});
window.addEventListener?.('blur',endGesture);
// Hide the fixed tab bar only while the real visual viewport is reduced by the keyboard.
function captureControl(x,apply){
 const separate=(x.mode||'normal')!=='normal';
 const error=el('small',{class:'error',role:'alert'});
 const options=['Zusammen','Links und rechts getrennt'].map((label,i)=>el('button',{
  type:'button','aria-pressed':String(separate===!!i),onclick:()=>{
   if(separate===!!i)return;
   try{apply(!!i)}catch(e){error.textContent=e.message}
  }
 },label));
 return el('fieldset',{class:'capture'},el('legend',{},'Satzerfassung'),div('choice',options),
  p(separate?'Gewicht, Wiederholungen und RIR für jede Seite einzeln eintragen.':'Ein Eintrag für den ganzen Satz.'),error);
}
const sideName=v=>v.side==='left'?'Links':'Rechts';
// Block the swipe before the page moves. No scroll-position resets on touch.
const setField='main .numeric input[data-field]:not([readonly]):not(:disabled)';
function guardSetSwipe(event){
 if(event.cancelable && event.touches.length===1 && !activeDialog &&
    document.activeElement?.matches?.(setField) && !event.target.closest?.('dialog')){
    event.preventDefault();
 }
}
document.addEventListener?.('focusin',event=>{
 if(event.target.matches?.(setField))
    document.addEventListener('touchmove',guardSetSwipe,{capture:true,passive:false});
});
document.addEventListener?.('focusout',()=>{
 document.removeEventListener('touchmove',guardSetSwipe,true);
});
document.addEventListener?.('click',event=>{
 const field=document.activeElement;
 if(field?.matches?.(setField) && !event.target.closest?.('input,textarea,select,button,label,a,summary,dialog'))
    field.blur();
});
let inputAction=null;
function hideAction(){inputAction?.remove();inputAction=null}
function keepVisible(){
 const n=document.activeElement;
 if(!n?.matches?.(setField)||activeDialog)return;
 const view=window.visualViewport,rect=n.getBoundingClientRect();
 const top=view?.offsetTop||0,height=view?.height||window.innerHeight;
 if(inputAction)inputAction.style.top=Math.round(top+height-54)+'px';
 const dy=rect.top+rect.height/2-(top+height/2);
 if(Math.abs(dy)>2)window.scrollBy(0,dy);
}
function centerField(){
 requestAnimationFrame(keepVisible);
 clearTimeout(keyboardSettle);
 keyboardSettle=setTimeout(keepVisible,350);
}
const exercisesText=n=>n+(n===1?' Übung':' Übungen');
function unitState(value){
 return el('span',{class:'unit-status'},({done:'✓ Erledigt',next:'Als Nächstes',skipped:'– Ausgelassen',active:'Begonnen',open:'Offen'})[value]);
}
let keyboardSettle;
function keyboardViewport(){
    clearTimeout(keyboardSettle);
    keyboardSettle=setTimeout(keepVisible,120);
    const vv=window.visualViewport;
    document.body.classList.toggle('keyboard-open',!!vv&&window.innerHeight-vv.height>140);
}
window.visualViewport?.addEventListener('resize',keyboardViewport);
window.visualViewport?.addEventListener('scroll',keyboardViewport);
window.addEventListener?.('resize',keyboardViewport);

function modal(titleText, content, configure) {
    if(activeDialog)return;
    const heading=el('h2',{tabindex:'-1',autofocus:''},titleText);
    const dialog=el('dialog',{class:'sheet','aria-label':titleText},div('sheet-header',div('sheet-grip'),heading),content);
    const previous=document.activeElement;
    activeDialog=dialog;
    let closed=false;
    const close=(restore=true)=>{
        if(closed)return;closed=true;activeDialog=null;
        if(dialog.open&&dialog.close)dialog.close();
        dialog.remove();
        if(restore&&previous?.isConnected)previous.focus?.({preventScroll:true});
        if(!restore&&previous?.isConnected&&document.activeElement===previous)previous.blur?.();
    };
    dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
    dialog.addEventListener('close',()=>close());
    document.body.append(dialog);
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
    configure(close,dialog);
    heading.focus?.({preventScroll:true});dialog.scrollTop=0;
}
function reasonFields(onSelect=()=>{}){
    let reason=null,comment='';
    const choices=div('reason-options');
    const buttons=Object.entries(M.REASONS).map(([v,label])=>{
        const b=button(label,()=>{reason=v;buttons.forEach(([key,node])=>node.setAttribute('aria-pressed',String(key===v)));onSelect();},'reason-choice');
        b.setAttribute('aria-pressed','false');return [v,b];
    });
    choices.append(...buttons.map(x=>x[1]));
    return {nodes:[p('Grund auswählen (erforderlich)'),choices,note('Weitere Anmerkung', '', v=>comment=v)],get(){
        if(!reason)return null;
        return {reason,note:comment};
    }};
}
function askReason(titleText,description,onApply,{extra=[],applyText='Übernehmen',makeOptions=()=>({})}={}){
    const error=el('p',{class:'error reason-error','aria-live':'polite'}),reason=reasonFields(()=>{error.textContent='';});
    const content=div('sheet-content',p(description),extra,...reason.nodes,error);
    modal(titleText,content,close=>{
        content.append(button(applyText,()=>{
            const r=reason.get();if(!r){error.textContent='Bitte einen Grund auswählen.';return;}
            try{onApply({...r,...makeOptions()});close(false);}catch(e){error.textContent=e.message;}
        },'primary full'),button('Abbrechen',()=>close(),'full subtle'));
    });
}
function makeWheel(label,min,max,initial,display,onChange) {
    let value=initial,highlighted=null;
    const list=div('number-wheel'),readout=el('span',{class:'wheel-value','aria-live':'polite'},display(value));
    list.setAttribute('role','spinbutton');list.setAttribute('aria-label',label);list.setAttribute('aria-valuemin',min);list.setAttribute('aria-valuemax',max);list.setAttribute('tabindex','0');
    const rows=[];
    function update(v,scroll=false){
        v=Math.max(min,Math.min(max,Math.round(v)));
        value=v;readout.textContent=display(v);list.setAttribute('aria-valuenow',v);list.setAttribute('aria-valuetext',display(v));
        if(highlighted!==v){if(highlighted!=null)rows[highlighted-min]?.setAttribute('aria-pressed','false');rows[v-min]?.setAttribute('aria-pressed','true');highlighted=v;}
        if(scroll)list.scrollTop=(v-min)*44;onChange(v);
    }
    for(let i=min;i<=max;i++){const b=button(display(i),()=>update(i,true),'wheel-option');b.setAttribute('tabindex','-1');b.setAttribute('aria-pressed','false');rows.push(b);}
    list.append(...rows);
    list.addEventListener('scroll',()=>update(min+Math.round(list.scrollTop/44)));
    list.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();update(e.key==='Home'?min:e.key==='End'?max:value+(e.key==='ArrowDown'?1:-1),true);}});
    return {node:div('wheel-column',el('small',{},label),div('wheel-frame',list),readout),
        init:()=>update(value,true),read:()=>Math.max(min,Math.min(max,min+Math.round(list.scrollTop/44)))};
}
function openNumberWheel(kind,actual,suggestion,onApply,onManual) {
    const parts=M.wheelParts(kind,actual,suggestion),unit=kind==='weight'?'kg':'Wdh.';
    let whole=parts.whole,fraction=parts.fraction;
    const preview=el('div',{class:'wheel-preview'},M.fmt(whole+fraction/parts.scale)+' '+unit);
    const draw=()=>preview.textContent=M.fmt(whole+fraction/parts.scale)+' '+unit;
    const a=makeWheel(kind==='weight'?'Ganze kg':'Ganze Wdh.',parts.min,parts.max,whole,String,v=>{whole=v;draw();});
    const b=makeWheel(kind==='weight'?'Nachkommastelle':'Halbe Wdh.',0,parts.scale-1,fraction,v=>'0,'+(kind==='weight'?v:v*5),v=>{fraction=v;draw();});
    const content=div('sheet-content',preview,div('wheel-grid',a.node,b.node),!parts.exact?p('Der bisherige Wert hat mehr Genauigkeit als das Zahlenrad. Für die exakte Eingabe bitte die Tastatur verwenden.','warning'):null,
        actual==null?p('Erst mit „Wert übernehmen“ wird der Wert gespeichert.'):null);
    modal(kind==='weight'?'Gewicht eingeben':'Wiederholungen eingeben',content,close=>{
        a.init();b.init();
        content.append(button('Wert übernehmen',()=>{const v=a.read()+b.read()/parts.scale;close(false);onApply(v);},'primary full'),
            button('Mit Tastatur eingeben',()=>{close(false);onManual();},'full'),button('Abbrechen',()=>close(),'full subtle'));
    });
}
function openRirPicker(actual,onApply,onManual){
    const choices=['0','1','2','3','0–1','1–2','2–3','3+'];
    const content=div('sheet-content',p('Tatsächliche Wiederholungen in Reserve auswählen.'),div('rir-options',
        ...choices.map(v=>button(v,()=>{closePicker(false);onApply(v);},'rir-option'+(actual!=null&&M.fmt(actual)===v?' selected':'')))));
    let closePicker;
    modal('RIR eingeben',content,close=>{
        closePicker=close;
        content.append(button('Mit Tastatur eingeben',()=>{close(false);onManual();},'full'),
            button('Eintrag leeren',()=>{close(false);onApply(null);},'full subtle'),button('Abbrechen',()=>close(),'full subtle'));
    });
}
const displayDate = s => M.dateDE(s);
function changeTab(t) { tab = t; sessionId = null; planId = null; render(); window.scrollTo(0, 0); }
function render() { hideAction();clearInterval(restTicker); if (!data)
    return; if(healthTicker!=null){clearInterval(healthTicker);healthTicker=null;} $('#nav').replaceChildren(...[['Training', '◉'], ['Trainingsplan', '▤'], ['Verlauf', '◷'], ['Bericht', '▧'], ['Einstellungen', '⚙']].map(([t, ico]) => el('button', { 'aria-current': tab === t || (['Zusatzinformationen','Gesundheit','Gewicht'].includes(tab) && t === 'Training') ? 'page' : null, onclick: () => changeTab(t) }, el('span', { 'aria-hidden': 'true',class:'nav-icon' }), t))); main.replaceChildren(); let v; if (sessionId) {
    const s = lookup('sessions', sessionId);
    if (s)
        v = sessionView(s);
    else
        sessionId = null;
} if (!v)
    v = ({ Training: home, Trainingsplan: plans, Verlauf: history, Bericht: reports, Einstellungen: settings, Zusatzinformationen: additional, Gesundheit: healthScreen, Gewicht:()=>[button('‹ Training',()=>changeTab('Training'),'link'),...title('Morgengewicht'),daily()] }[tab])(); main.append(...v.flat(Infinity).filter(Boolean)); }
function openSession(s, issue = null) {
    if(M.autoAssignOpenDevices(s,data))persist('sessions',s);
    sessionId = s.id; focusIssue = issue; render();
    if (issue) {
        const node = issue.exerciseIndex == null || issue.field==='location' ? document.querySelector(issue.field === 'finish' ? '#finish-training' : '#training-location') :
            document.querySelector('[data-exercise="'+issue.exerciseIndex+'"]');
        const target = issue.setIndex == null ? node : node?.querySelector('[data-set="'+issue.setIndex+'"]');
        const field = ['weight','reps','rir'].includes(issue.field) ? target?.querySelector('[data-field="'+issue.field+'"]') : issue.field==='basis'?target?.querySelector('select'):null;
        (field || target || node)?.scrollIntoView({block:'center'});
        if(field) field.focus({preventScroll:true});
    } else window.scrollTo(0, 0);
    focusIssue = null;
}
function currentPlan() { return lookup('plans',data.settings[0].activePlanId); }
function planSubtitle() { const p=currentPlan();return p? M.dateDE(p.from)+' – '+M.dateDE(p.to):'Aktueller Trainingsplan'; }
function defaultLocation() {
    const saved=data.settings[0].lastLocationId;
    if(lookup('locations',saved)) return saved;
    if(data.locations.length===1)return data.locations[0].id;
    const locs=[...new Set(templates().flatMap(t=>t.items.map(x=>x.locationId)).filter(Boolean))];
    return locs.length===1?locs[0]:null;
}
function skipDialog(existing=null,location=null){
    let chosen=existing?.templateId??null,when=existing?.date??M.day(),comment=existing?.skipNote??'';
    const error=el('p',{class:'error','aria-live':'polite'});
    const content=div('sheet-content',p('Die Einheit wird als bewusst ausgelassen dokumentiert. Keine Warnung zu ihren geplanten Übungen oder Sätzen.'),
        existing?null:select('Trainingseinheit',chosen,templates().filter(t=>t.items.length).map(t=>[t.id,t.name]),v=>chosen=v),
        existing?null:input('Datum',when,v=>when=v,{type:'date'}),note('Bemerkung (optional)',comment,v=>comment=v,10000),error);
    modal('Training auslassen',content,close=>content.append(button('Training als ausgelassen markieren',()=>action(async()=>{
        try{
            let next;
            if(existing){
                next=M.skipSession(M.clone(existing),comment);
                await DB.putMany(db,[['sessions',next]]);
            }else{
                const t=lookup('templates',chosen);
                if(!t?.items.length)throw Error('Bitte eine Trainingseinheit auswählen.');
                if(!when||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(when)||!Number.isFinite(Date.parse(when))||new Date(when+'T00:00:00Z').toISOString().slice(0,10)!==when)throw Error('Bitte ein gültiges Datum wählen.');
                next=M.snapshot(t,data,location);next.date=when;M.skipSession(next,comment);
                await DB.skipUnit(db,next);
            }
            const i=data.sessions.findIndex(s=>s.id===next.id);if(i<0)data.sessions.push(next);else data.sessions[i]=next;
            close(false);sessionId=null;render();toast('Training als ausgelassen gespeichert.');
        }catch(e){error.textContent=e.message;}
    }),'primary full'),button('Abbrechen',()=>close(),'full subtle')));
}
function home() {
    const a=active(), configured=templates().some(t=>t.items.length), plan=currentPlan();
    if(plan?.order)return splitHome(plan);
    let location=defaultLocation();
    const inWeek=s=>!plan||(s.date>=plan.from&&s.date<=plan.to);
    const completed=new Set(data.sessions.filter(s=>s.state==='done'&&inWeek(s)).map(s=>s.templateId));
    const skipped=new Set(data.sessions.filter(s=>s.state==='skipped'&&inWeek(s)).map(s=>s.templateId));
    const upcoming=templates().find(t=>t.items.length&&!completed.has(t.id)&&!skipped.has(t.id)&&t.id!==a?.templateId);
    return [div('date-line',new Date().toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})),el('h1',{},'Heute'),
        a?card(div('eyebrow','AKTIVES TRAINING'),h(a.name),p(displayDate(a.date)+' · '+(a.locationName||'Standort offen')),button('Training fortsetzen',()=>openSession(a),'primary full')):null,
        healthHome(),
        new Date().getDay()===0?button('Sonntagsbericht prüfen  ›',()=>{period=M.range('current');changeTab('Bericht');},'full primary'):null,
        configured?div('row between section-title',h('Training'),el('small',{},planSubtitle())):null,
        !a&&configured?div('location-row',select('Trainingsstandort',location,byName('locations'),v=>{location=v;const prefs=data.settings[0];prefs.lastLocationId=v;persist('settings',prefs);}),!data.locations.length?button('Standort anlegen',()=>changeTab('Einstellungen'),'full'):null):null,
        !configured?card(h('Dein erster Wochenplan'),p('Importiere die Trainingsplandatei deines Coaches. Übungen, Sätze und Vorgaben werden automatisch eingerichtet.'),button('Trainingsplan importieren',()=>changeTab('Trainingsplan'),'primary full')):null,
        configured?div('grid units',templates().map(t=>{
            const last=data.sessions.filter(s=>s.templateId===t.id&&s.state==='done').sort((a,b)=>b.date.localeCompare(a.date))[0];
            const state=t.id===a?.templateId?'active':completed.has(t.id)?'done':skipped.has(t.id)?'skipped':upcoming===t?'next':'open';
            return el('button',{class:'unit unit-'+state,disabled:!!a,onclick:()=>action(async()=>{
                if(!t.items.length){tab='Trainingsplan';planId=null;render();toast('Bitte zuerst einen Wochenplan importieren.');return;}
                const previous=data.sessions.find(s=>s.templateId===t.id&&s.date===M.day()&&s.state==='skipped');
                if(previous){openSession(previous);return;}
                if(!location||!lookup('locations',location)){toast('Bitte zuerst den Trainingsstandort auswählen.');document.querySelector('[aria-label="Trainingsstandort"]')?.focus();return;}
                const s=await DB.start(db,M.snapshot(t,data,location));if(!lookup('sessions',s.id))data.sessions.push(s);openSession(s);
            })},div('row between',el('strong',{},t.name),unitState(state)),
            el('small',{},exercisesText(t.items.length)+' · '+t.items.reduce((n,x)=>n+x.sets.length,0)+' Sätze'),el('small',{},skipped.has(t.id)&&!completed.has(t.id)?'Diese Woche ausgelassen':last?'Letztes: '+displayDate(last.date):'Noch nicht trainiert'));
        })):null,
        configured&&!a?button('Training auslassen',()=>skipDialog(null,location),'full subtle'):null,
        button('Notizen & Regeneration  ›',()=>{selectedDay=M.day();changeTab('Zusatzinformationen');},'full subtle')];
}
let healthDate=M.day(),healthTicker=null;
let healthMode='am';
function openHealth(mode){
    healthDate=M.day();
    healthMode=mode||((data.settings[0].healthMeasurements??[]).find(m=>m.date===healthDate&&M.healthSeconds(m.timerUntil))?.slot??(new Date().getHours()<14?'am':'pm'));
    changeTab('Gesundheit');
}
function healthHome(){
    const x=M.healthProgress(data),today=M.day(),logged=data.weights.filter(w=>w.date===today);
    const item=(name,value,fn,cls)=>button([el('small',{},name),el('strong',{},value)],fn,'metric '+cls);
    const rows=data.settings[0].healthMeasurements??[];
    const dayCells=Array.from({length:7},(_,i)=>{
        const d=new Date(M.weekStart(today)+'T12:00:00');d.setDate(d.getDate()+i);
        const date=M.day(d),count=rows.filter(m=>m.date===date&&M.completeHealthSession(m)).length;
        return el('button',{class:'week-day'+(date===today?' today':'')+([0,2,6].includes(i)?' suggested':''),'aria-label':displayDate(date)+' · '+count+' von 2 Messzeiten',onclick:()=>{healthDate=date;healthMode=new Date().getHours()<14?'am':'pm';changeTab('Gesundheit');}},
          el('small',{},['Mo','Di','Mi','Do','Fr','Sa','So'][i]),el('strong',{},d.getDate()),div('dots',...[0,1].map(n=>div(n<count?'filled':''))));
    });
    return div('dashboard',div('week-days',dayCells),div('metrics',
        item('Gewicht',logged.length===1?M.fmt(logged[0].weight)+' kg':logged.length?logged.length+' Werte':'+ Eintragen',()=>{selectedDay=today;changeTab('Gewicht');},'mint'),
        item('Blutdruck & Puls',x.days+' / 3 Tage',()=>openHealth(),'rose'),
        item('Bauchumfang',x.waist?M.fmt(x.waist.cm)+' cm':'+ Eintragen',()=>openHealth('waist'),'lilac')),
        button('Wochenverlauf  ›',()=>openHealth('weeks'),'link full'));
}
function healthScreen(){
    const date=healthDate,prefs=data.settings[0],week=M.healthProgress(data,date);
    const allowed=!prefs.retention||date>=M.range('last')[0];
    const progress=div('health-progress');
    const refreshProgress=()=>{const v=M.healthProgress(data,date);progress.textContent=v.days+'/3 vollständige Messtage · '+v.slots+'/6 Messzeiten · '+v.readings+'/12 vollständige Einzelmessungen';};
    refreshProgress();
    const savePrefs=()=>persist('settings',prefs);
    const timers=[];
    const slotCard=(slot,label)=>{
        let m=(prefs.healthMeasurements??[]).find(x=>x.date===date&&x.slot===slot);
        if(!m)m=M.healthSession(date,slot);
        const ensure=()=>{prefs.healthMeasurements??=[];if(!prefs.healthMeasurements.includes(m))prefs.healthMeasurements.push(m);};
        const average=p('', 'health-average');const removeSlot=button('Messzeit löschen',()=>{if(!confirm('Diese beiden Messungen wirklich löschen?'))return;prefs.healthMeasurements=(prefs.healthMeasurements??[]).filter(s=>s!==m);savePrefs();render();},'danger full');
        const update=()=>{removeSlot.disabled=!(prefs.healthMeasurements??[]).includes(m);const v=M.healthAverage(m.readings);average.textContent='Durchschnitt: '+M.vitalsText(v)+(v.partial?' · Unvollständige Messung nicht einbezogen':'');refreshProgress();};
        const countdown=el('strong',{class:'timer-digits','aria-live':'off'});
        const timerButton=button('60-Sekunden-Timer starten',()=>{

            if(M.healthSeconds(m.timerUntil)>0)return;
            ensure();m.timerUntil=Date.now()+60000;savePrefs();render();
        },'full');
        const cancelTimer=button('Timer zurücksetzen',()=>{ensure();m.timerUntil=null;savePrefs();render();},'subtle full');
        const tick=()=>{const n=M.healthSeconds(m.timerUntil);
            countdown.textContent=n?'00:'+String(n).padStart(2,'0'):(m.timerUntil?'Bereit für Messung 2':'01:00');
            if(n===60)countdown.textContent='01:00';
            timerButton.disabled=n>0;
            timerButton.textContent=n>0?'Timer läuft …':'60-Sekunden-Timer starten';
            return n>0;
        };
        timers.push(tick);tick();update();
        const fields=i=>div('health-reading',el('strong',{},'Messung '+(i+1)),div('triple numeric',
            ...M.HEALTH_FIELDS.map((k,j)=>input(label+' · Messung '+(i+1)+' · '+['Systolisch (mmHg)','Diastolisch (mmHg)','Puls (bpm)'][j],
            m.readings[i][k]==null?'':String(m.readings[i][k]),(raw,r)=>{
                if(!r.valid){ensure();m.readings[i][k]=null;savePrefs();update();return;}
                ensure();m.readings[i][k]=r.value;savePrefs();update();
            },{shortLabel:['SYS · mmHg','DIA · mmHg','Puls · bpm'][j],numeric:true,parser:v=>M.parseHealth(v,true),mode:'numeric',placeholder:'–',errorText:'Ungültig · Wert fehlt'}))));
        return card(h(label+' · '+displayDate(date)),fields(0),div('health-timer',countdown,timerButton,m.timerUntil?cancelTimer:null),fields(1),average,removeSlot);
    };
    let waist=week.waist,waistDraft=waist?M.fmt(waist.cm):'',waistDate=date;
    const weekRows=M.healthWeeklySummaries(data);
    const weeks=new Map(weekRows.map(w=>[w.week,w]));
    for(const w of prefs.waistMeasurements??[])if(!weeks.has(M.weekStart(w.date)))weeks.set(M.weekStart(w.date),{week:M.weekStart(w.date),weights:[],vitals:{count:0,partial:0}});
    const screen=[button('‹ Training',()=>changeTab('Training'),'link'),...title('Messwerte'),
        div('segments',...[['am','Morgens'],['pm','Abends'],['waist','Bauch'],['weeks','Verlauf']].map(([key,text])=>el('button',{'aria-pressed':String(key===healthMode),onclick:()=>{healthMode=key;render();}},text))),
        healthMode!=='weeks'?div('measure-date',input('Messdatum',date,v=>{if(v){healthDate=v;render();}},{type:'date'}),button('Heute',()=>{healthDate=M.day();render();},'link')):null,
        ['am','pm'].includes(healthMode)?[progress,
        allowed?slotCard(healthMode,healthMode==='am'?'Morgens':'Abends'):p('Dieser Tag liegt vor der Aufbewahrungsgrenze. Einzelmessungen sind nicht mehr bearbeitbar.','warning'),
        p('Vorschlag für die Woche · Mo, Mi und So. Die Tage sind frei wählbar. Abends laut Coach gegen 20–21 Uhr.')]:null,
        healthMode==='waist'?
        card(h('Bauchumfang'),p('Einmal pro Woche, möglichst Montagmorgen vor dem Frühstück. Auf Bauchnabelhöhe entspannt nach normalem Ausatmen messen.'),waist?p('Erfasst am '+displayDate(waist.date)+'. Beim Speichern gilt das gewählte Messdatum.'):null,
            input('Bauchumfang (cm)',waistDraft,v=>waistDraft=v,{numeric:true,parser:v=>M.parseHealth(v,false),mode:'decimal',placeholder:'–'}),
            button('Bauchumfang speichern',()=>{
                const r=M.parseHealth(waistDraft,false);
                if(!r.valid||r.value==null){toast('Bitte einen gültigen Bauchumfang eingeben.');return;}
                if(waist&&waist.date!==date&&!confirm('Bauchumfang vom '+displayDate(waist.date)+' durch den Wert vom '+displayDate(date)+' ersetzen?'))return;
                if(!waistDate||M.weekStart(waistDate)!==M.weekStart(date)){toast('Bitte ein Datum innerhalb der ausgewählten Kalenderwoche wählen.');return;}
                prefs.waistMeasurements=(prefs.waistMeasurements??[]).filter(w=>M.weekStart(w.date)!==M.weekStart(date));
                prefs.waistMeasurements.push({date:waistDate,cm:r.value});savePrefs();render();
            },'primary full'),
            waist?button('Bauchumfang löschen',()=>{if(!confirm('Bauchumfang dieser Woche löschen?'))return;prefs.waistMeasurements=prefs.waistMeasurements.filter(w=>M.weekStart(w.date)!==M.weekStart(date));savePrefs();render();},'danger full'):null):null,
        healthMode==='weeks'?card(h('Wochenverlauf'),p('Alle verfügbaren Wochen einschließlich früherer Archivwerte. n = Anzahl vollständiger Werte.'),
            !weeks.size?p('Noch keine Messwerte vorhanden.'):null,
            weeks.size>historyLimit?button('Weitere Wochen',()=>{historyLimit+=20;render()},'full'):null,...[...weeks.values()].sort((a,b)=>b.week.localeCompare(a.week)).slice(0,historyLimit).map(w=>el('details',{},el('summary',{},displayDate(w.week)+' – '+displayDate(M.weekEnd(w.week))),
                ...M.summaryLines(data,w).map(line=>p(line)),...M.compareWeeks(data,w,weekRows).map(line=>p(line,'hint')),
                ...(prefs.waistMeasurements??[]).filter(v=>M.weekStart(v.date)===w.week).map(v=>p('Bauchumfang: '+M.fmt(v.cm)+' cm · '+displayDate(v.date))),
                ...(prefs.healthMeasurements??[]).filter(m=>M.weekStart(m.date)===w.week&&m.readings.some(M.hasHealthReading)).sort((a,b)=>a.date.localeCompare(b.date)||a.slot.localeCompare(b.slot)).map(m=>button(displayDate(m.date)+' · '+(m.slot==='am'?'Morgens':'Abends')+' ›',()=>{healthDate=m.date;healthMode=m.slot;render();window.scrollTo(0,0);},'full subtle'))))):null];
    if(timers.some(t=>t())){
        healthTicker=setInterval(()=>{if(!timers.map(t=>t()).some(Boolean)){clearInterval(healthTicker);healthTicker=null;}},250);
    }
    return screen;
}

function daily() {
if(data.settings[0].retention&&selectedDay<M.range('last')[0])return card(h('Tagesprotokoll'),input('Datum',selectedDay,v=>{if(v){selectedDay=v;render();}},{type:'date'}),p('Einzelgewichte dieses Tages liegen vor der Aufbewahrungsgrenze. Wochendurchschnitte findest du unter Gesundheitsmessungen.','warning'),button('Heute',()=>{selectedDay=M.day();render();},'full'));
const weights = data.weights.filter(w => w.date === selectedDay); let wDraft = '', scaleDraft = data.weights.slice().sort((a,b)=>b.date.localeCompare(a.date)).find(w=>w.scaleId)?.scaleId ?? (data.scales.length===1?data.scales[0].id:null), nDraft = ''; return card(h('Tagesprotokoll'), input('Datum', selectedDay, v => { if (v) {
    selectedDay = v;
    render();
} }, { type: 'date' }), ...weights.map(w => card(div('row between', el('strong', {}, M.fmt(w.weight) + ' kg · ' + (w.scaleName || 'Nicht angegeben')), button('Löschen', () => del('weights', w), 'danger')), input('Körpergewicht (kg)', M.fmt(w.weight), (raw, r) => { if (r.valid && r.value > 0) {
    w.weight = r.value;
    persist('weights', w);
} }, { numeric: true, mode: 'decimal', positive: true }), select('Waage', w.scaleId, byName('scales'), v => { w.scaleId = v; w.scaleName = lookup('scales', v)?.name || ''; persist('weights', w); }), note('Gewichtsnotiz', w.note, v => { w.note = v; persist('weights', w); }))), h('Morgengewicht hinzufügen'), input('Körpergewicht (kg)', '', v => wDraft = v, { mode: 'decimal', numeric: true, positive: true }), select('Waage', scaleDraft, byName('scales'), v => scaleDraft = v), note('Gewichtsnotiz', '', v => nDraft = v), button('Gewicht speichern', () => { const r = M.parse(wDraft); if (!r.valid || !(r.value > 0)) {
    toast('Bitte gültiges Körpergewicht eingeben.');
    return;
} if(weights.some(w=>w.scaleId===scaleDraft)&&!confirm('Für diese Waage und diesen Tag gibt es bereits einen Eintrag. Weitere Messung in den Durchschnitt aufnehmen?'))return;
const w = { id: M.id(), date: selectedDay, weight: r.value, scaleId: scaleDraft, scaleName: lookup('scales', scaleDraft)?.name || '', note: nDraft }; persist('weights', w); render(); }, 'full'), button('Tagesnotizen / Zusatzinformationen', () => changeTab('Zusatzinformationen'), 'full')); }
function additional() {
    const date = selectedDay;
    const dailyNote = data.notes.find(n => n.date === date);
    const sessions = data.sessions.filter(s => s.date === date).sort((a,b) => a.created.localeCompare(b.created));
    const weights = data.weights.filter(w => w.date === date);
    const jump = d => { selectedDay = d; render(); window.scrollTo(0, 0); };
    const dates = M.noteDates(data);
    return [
        button('‹ Training', () => changeTab('Training')),
        ...title('Zusatzinformationen', 'Optional für den Coach · Schlaf, Erholung, Beschwerden oder Besonderheiten.'),
        card(input('Datum', date, v => { if (v) jump(v); }, { type: 'date' }),
            button('Heute', () => jump(M.day()), 'full'),
            note('Tagesnotiz', dailyNote?.text, v => {
                const x = data.notes.find(n => n.date === date) || { id: M.id(), date, text: '' };
                x.text = v; persist('notes', x);
            }), p('Wird automatisch gespeichert und im Wochenbericht ausgegeben.')),
        card(h('Weitere Notizen dieses Tages'),
            ...sessions.map(s => div('line', el('strong', {}, s.name+' · '+M.sessionLabel(s)), s.state==='skipped'?note('Bemerkung',s.skipNote,v=>{s.skipNote=v;s.updated=M.now();persist('sessions',s);},10000):null,note('Trainingsnotiz', s.note, v => { s.note = v; s.updated = M.now(); persist('sessions', s); }),
                ...(s.state==='skipped'?[]:s.items).map(x => note('Übungsnotiz · ' + x.name, x.note, v => { x.note = v; s.updated = M.now(); persist('sessions', s); })))),
            ...weights.map(w => note('Gewichtsnotiz · ' + M.fmt(w.weight) + ' kg · ' + (w.scaleName || 'Nicht angegeben'), w.note, v => { w.note = v; persist('weights', w); })),
            !sessions.length && !weights.length ? p('Keine Trainings- oder Gewichtsnotizen für diesen Tag.') : null),
        card(h('Notizverlauf'),
            ...dates.map(d => div('line', button(displayDate(d), () => jump(d), 'full'), p(data.notes.find(n => n.date === d)?.text || 'Trainings-, Übungs- oder Gewichtsnotizen', 'muted'))),
            !dates.length ? p('Noch keine Notizen erfasst.') : null)
    ];
}
function importPanel() {
    const clear=()=>{importFile=null;importPreview=null;importError='';render();};
    const choose=el('input',{type:'file',accept:'.json,application/json','aria-label':'Trainingsplandatei auswählen',onchange:async e=>{
        const f=e.target.files[0];if(!f)return;
        await action(async()=>{
            try {if(f.size>5*1024*1024)throw Error('Datei zu groß (maximal 5 MB).');
                const parsed=JSON.parse(await f.text()); importPreview=prepareImport(parsed,data);importFile=parsed;importError='';
            }catch(err){importFile=null;importPreview=null;importError=err.message;}
            render();
        });
    }});
    const i=importPreview?.info;
    return card(h('Wochenplan oder Standorte importieren'),p('Wochenplan, Standortdatei oder Geräteupdate auswählen. Bestehende Leistungen und Notizen bleiben erhalten.'),choose,
        importError?p(importError,'error'):null,
        i?div('import-preview',h(i.name),i.setup?p(i.count+' neue oder ergänzte Stammdatensätze · '+i.locations+' Standorte · '+i.devices+' Geräte','large-stat'):p(M.dateDE(i.start)+' – '+M.dateDE(i.end)),i.setup?p(i.revision?'Geräteinventar aktualisieren. '+i.archived+' alte Geräte bleiben für den Verlauf gespeichert. Trainingsplan, Satzwerte und Notizen bleiben unverändert.':'Nur Standort- und Gerätekonfiguration. Trainingsplan, Leistungen und Notizen bleiben unverändert.'):p(exercisesText(i.count)+' · '+i.setCount+' Arbeitssätze','large-stat'),
            ...(i.units||[]).map(u=>div('row between line-lite',el('strong',{},u.name),el('small',{},exercisesText(u.count)+' · '+u.sets+' Sätze'))),
            i.sessions||i.weights||i.notes?p('Zusätzlich aus dem Erstimport: '+i.sessions+' Trainings, '+i.weights+' Morgengewichte, '+i.notes+' Tagesnotizen.'):null,
            ...(i.corrections||[]).map(c=>el('details',{open:''},el('summary',{},M.dateDE(c.date)+' · '+c.unit+' · '+c.count+' Zuordnungen korrigieren'),p('Nur Geräte-, Standort- und Bezugsartkorrekturen. Die tatsächlich eingetragenen Satzwerte und Notizen bleiben erhalten.'),...c.items.map(v=>p(v)))),
            i.diff?el('details',{open:''},el('summary',{},'Änderungen prüfen'),...i.diff.map(line=>p(line,'diff'))):null,...i.conflicts.map(c=>p(c,'warning')),active()?p(i.setup?'Offene Übungen erhalten eindeutige Geräte automatisch; vorhandene Leistungen und der Plan-Snapshot bleiben unangetastet.':'Ein begonnenes Training behält seinen bisherigen Plan.','warning'):null,
            button(i.setup?(i.revision?(i.corrections?.length?'Geräte und Korrekturen übernehmen':'Geräteinventar übernehmen'):'Standorte übernehmen'):'Wochenplan übernehmen',()=>action(async()=>{
                const result=prepareImport(importFile,data);
                if(result.info.setup){const draft=result.data.sessions.find(s=>s.state==='active');if(draft&&M.autoAssignOpenDevices(draft,result.data))result.entries.push(['sessions',draft]);}
                if(result.entries.length)await DB.putMany(db,result.entries);data=result.data;importFile=null;importPreview=null;importError='';render();toast(result.info.setup?(result.info.revision?'Geräteupdate gespeichert.':'Standorte gespeichert.'):'Wochenplan gespeichert.');
            }),'primary full'),button('Abbrechen',clear,'full subtle')):null,
        el('details',{},el('summary',{},'Dateiformat für deinen Coach'),p('Kopiere diese einmalige Anweisung in deinen Coach-Chat. Sie enthält die aktuellen Übungs- und Geräte-IDs.'),el('textarea',{readonly:'',class:'report','aria-label':'Coach-Importanweisung'},coachSpec(data)),button('Coach-Anweisung kopieren',async()=>{try{await navigator.clipboard.writeText(coachSpec(data));toast('Anweisung kopiert.');}catch{const n=document.querySelector('[aria-label="Coach-Importanweisung"]');n.focus();n.select();toast('Bitte manuell kopieren.');}},'full')));
}
function plans() { if (!planId) {
    const archives=data.plans.filter(p=>p.id.startsWith('week:')||p.order).sort((a,b)=>b.from.localeCompare(a.from)||b.importedAt.localeCompare(a.importedAt));
    return [...title('Trainingsplan',planSubtitle()),importPanel(),...templates().filter(t=>!t.restDay).map(t=>card(div('row between',h(t.name),button('Bearbeiten',()=>{planId=t.id;render();},'link')),p(exercisesText(t.items.length)+' · '+t.items.reduce((n,x)=>n+x.sets.length,0)+' Sätze'),
        ...t.items.map(x=>div('row between line-lite',el('span',{},x.label||lookup('exercises',x.exerciseId)?.name||'Übung'),el('small',{},x.sets.length+' Sätze'))))),
        archives.length?card(h('Planarchiv'),archives.length>planLimit?button('Weitere Pläne',()=>{planLimit+=12;render()},'full'):null,...archives.slice(0,planLimit).map(a=>el('details',{},el('summary',{},a.name+' · '+M.dateDE(a.from)),a.order?button('Split öffnen',()=>{const prefs=data.settings[0];prefs.activePlanId=a.id;importFile=null;importPreview=null;persist('settings',prefs);changeTab('Training')},'full'):null,...a.templates.map(t=>div('line-lite',el('strong',{},t.name),...t.items.map(x=>p((x.label||lookup('exercises',x.exerciseId)?.name)+' · '+x.sets.length+' Sätze · '+x.sets.map(y=>M.fmt(y.weight)+' kg / '+y.reps+' / '+y.rir).join(' | ')))))))):null];
} const t = lookup('templates', planId); let newName = '', existing = null; const patch = () => persist('templates', t); const add = () => { let e = lookup('exercises', existing), newExercise = false; if (!e && newName.trim()) {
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
        x.deviceId = null; patch(); render(); }), select('Bevorzugtes Gerät', x.deviceId, data.devices.filter(d => d.id===x.deviceId || M.selectableDevice(d)&&(!x.locationId || d.locationId === x.locationId)&&d.exerciseIds.includes(x.exerciseId)).map(d => [d.id, d.name + ' · ' + locName(d.locationId)+(d.archived?' · Archiv':'')]), v => { x.deviceId = v; const d = lookup('devices', v); if (d) {
        x.basis = d.basis;
        x.locationId = d.locationId;
        if (!d.exerciseIds.includes(x.exerciseId)) {
            d.exerciseIds.push(x.exerciseId);
            persistMany([['devices', d], ['templates', t]]);
            render();
            return;
        }
    } patch(); render(); }), captureControl(x,v=>{M.changeLogging(x,v);patch();render()}), select('Gewichtsbezugsart', x.basis, optsBasis(), v => { x.basis = v; patch(); }, false), input('Satzpause', x.rest || '', v => { x.rest=v; delete x.pause; patch(); }), note('Planhinweis', x.hint, v => { x.hint = v; patch(); }), ...x.sets.map((s, j) => div('line', div('row between', el('strong', {}, `Satz ${j + 1}`), button('Entfernen', () => { x.sets.splice(j, 1); patch(); render(); }, 'danger')), div('triple', input('Ziel kg', s.weight == null ? '' : M.fmt(s.weight), (raw, r) => { if (r.valid) {
        s.weight = r.value;
        patch();
    } }, { numeric: true, mode: 'text', parser: M.parseTargetWeight, placeholder: '40–45', errorText: 'Zahl oder aufsteigender Bereich' }), input('Ziel Wdh.', s.reps, v => { s.reps = v; patch(); }, { placeholder: '8–12' }), input('Ziel RIR', s.rir, v => { s.rir = v; patch(); }, { placeholder: '0–2 / 3+' })))), button('+ Plansatz', () => { x.sets.push({ ...M.clone(x.sets.at(-1) || M.target()), id: M.id() }); patch(); render(); }, 'full'))), card(h('Übung hinzufügen'), select('Vorhandene Übung', null, byName('exercises'), v => existing = v), input('Oder neue Übung', '', v => newName = v), button('Übung hinzufügen', add, 'primary full'))]; }
function deleteTraining(s){
    const error=el('p',{class:'error','aria-live':'polite'});
    const content=div('sheet-content',p(s.name+' · '+displayDate(s.date)),p('Dieses Training einschließlich seiner Sätze und Notizen endgültig löschen?'),error);
    modal('Training löschen?',content,close=>{
        const cancel=button('Abbrechen',()=>close(),'full subtle');
        const confirmDelete=button('Endgültig löschen',async()=>{
            if(confirmDelete.disabled)return;
            confirmDelete.disabled=true;cancel.disabled=true;error.textContent='';
            await action(async()=>{
                await DB.remove(db,'sessions',s.id);
                data.sessions=data.sessions.filter(v=>v.id!==s.id);
                sessionId=null;close(false);render();toast('Training gelöscht.');
            },message=>{error.textContent=message;});
            confirmDelete.disabled=false;cancel.disabled=false;
        },'danger full');
        content.append(confirmDelete,cancel);
    });
}
function skippedView(s){
    let resumeLocation=s.locationId??defaultLocation();
    const patch=()=>{s.updated=M.now();persist('sessions',s);};
    return [button(tab==='Bericht'?'‹ Zurück zum Bericht':'‹ Übersicht',()=>{sessionId=null;render();},'link'),
        ...title(s.name,'Bewusst ausgelassen'),
        card(p('Keine Trainingsleistung dokumentiert.'),input('Datum',s.date,v=>{if(v){if(data.sessions.some(r=>r.id!==s.id&&r.templateId===s.templateId&&r.date===v)){toast('Für dieses Datum existiert bereits diese Einheit.');render();return;}s.date=v;patch();}},{type:'date'}),
            note('Bemerkung (optional)',s.skipNote,v=>{s.skipNote=v;patch();},10000),note('Trainingsnotiz',s.note,v=>{s.note=v;patch();}),select('Trainingsstandort bei Wiederaufnahme',resumeLocation,byName('locations'),v=>resumeLocation=v)),
        button('Training doch durchführen',()=>action(async()=>{
            if(active())throw Error('Bitte zuerst das aktive Training abschließen.');
            if(!resumeLocation||!lookup('locations',resumeLocation))throw Error('Bitte den Trainingsstandort auswählen.');
            const next=M.clone(s);next.state='active';if(next.skipNote)next.note=[next.note,'Ursprüngliche Bemerkung: '+next.skipNote].filter(Boolean).join('\n');delete next.skipNote;M.correctSessionLocation(next,resumeLocation,data);M.autoAssignOpenDevices(next,data);next.updated=M.now();
            // The chosen omission date and original plan stay unchanged.
            await DB.resumeSkipped(db,next);data.sessions[data.sessions.findIndex(v=>v.id===s.id)]=next;openSession(next);
        }),'primary full'),
        button('Training löschen',()=>deleteTraining(s),'danger full subtle')];
}
function sessionView(s) {
    if(s.state==='skipped')return skippedView(s);
    const patch=()=>{s.updated=M.now();return persist('sessions',s);};
    const timer=pauseBar(s,patch),refIndex=M.referenceIndex(data.sessions);
    const weightCopyButtons=[], detailsNodes=[], progress=el('progress',{value:0,max:1}), exerciseProgress=el('span',{class:'muted'}),setProgress=el('strong',{class:'count-violet'});
    function refresh(){
        const total=s.items.reduce((n,x)=>n+M.groups(x).length,0),logged=s.items.reduce((n,x)=>n+(x.skipped?0:M.groups(x).filter(M.groupDone).length),0);
        const resolved=s.items.filter(M.resolvedExercise).length;
        exerciseProgress.textContent=resolved+' / '+s.items.length+' Übungen bearbeitet';setProgress.textContent=logged+' / '+total+' Sätze';
        progress.max=Math.max(1,total);progress.value=logged;
        for(const {button:b,x,j} of weightCopyButtons){const from=x.sets[j-1],to=x.sets[j];b.hidden=!(from&&to&&from.weight!=null&&!from.skipped&&!x.skipped&&to.weight==null&&to.basis!=='none'&&to.basis===from.basis);}
        detailsNodes.forEach(({node,subtitle,mark},i)=>{
            const x=s.items[i], state=M.exerciseState(x), complete=M.groups(x).filter(M.groupDone).length;
            node.dataset.state=state;
            mark.textContent=state==='complete'?'✓':state==='partial'||state==='skipped'?'–':state==='started'?'•':'';
            subtitle.textContent=state==='skipped'?'Übersprungen':complete+' / '+M.groups(x).length+' Sätze'+(state==='partial'?' · teilweise ausgelassen':'')+(x.rest?' · '+x.rest:'');
        });
    }
    const nextIndex=i=>s.items.findIndex((x,j)=>j>i&&!M.resolvedExercise(x))>=0?s.items.findIndex((x,j)=>j>i&&!M.resolvedExercise(x)):s.items.findIndex(x=>!M.resolvedExercise(x));
    const setOpen=(i,scroll=false)=>{
        detailsNodes.forEach(({node},j)=>{node.open=j===i;});
        if(i>=0){s.cursor=i;patch();if(scroll)detailsNodes[i].node.querySelector('summary').scrollIntoView({block:'start'});}
    };
    const finishTimers=new Map();
    const finishExercise=async(i)=>{
        // Never collapse while entering a number/range; only on leaving the input.
        const n=detailsNodes[i];if(activeDialog||!n||!n.node.isConnected||!n.pendingComplete||!n.node.open||s.state!=='active'||!M.resolvedExercise(s.items[i]))return;
        if(gestureActive||Date.now()<gestureUntil){scheduleFinish(i,200);return;}
        if(n.node.contains(document.activeElement)&&!document.activeElement?.readOnly&&document.activeElement?.matches('input,textarea,select'))return;
        await queue;
        if(failed.size||activeDialog||!n.node.isConnected||!n.node.open||!M.resolvedExercise(s.items[i]))return;
        if(gestureActive||Date.now()<gestureUntil){scheduleFinish(i,200);return;}
        if(n.node.contains(document.activeElement)&&!document.activeElement?.readOnly&&document.activeElement?.matches('input,textarea,select'))return;
        n.pendingComplete=false;
        setOpen(nextIndex(i),true);
    };
    function scheduleFinish(i,delay=0){clearTimeout(finishTimers.get(i));finishTimers.set(i,setTimeout(()=>{finishTimers.delete(i);finishExercise(i);},delay));}
    const rebuild=(i)=>{if(i!=null){s.cursor=i;if(s.state==='done'||(readyStates[i] && M.resolvedExercise(s.items[i])))openOverride=i;}patch();render();};
    const readyStates=s.items.map(M.resolvedExercise);
    const setLocation=v=>{
        if(!v){toast('Bitte einen Trainingsstandort auswählen.');render();return;}
        if(s.locationId===v&&s.items.every(x=>x.locationId===v))return;
        const hasValues=M.hasSessionInput(s);
        if(hasValues&&!confirm('War der Trainingsstandort bisher falsch? Diese Korrektur betrifft die gesamte Einheit. Bereits dokumentierte Satzwerte und ihre Gewichtsbezugsarten bleiben erhalten. Nicht passende Geräte müssen anschließend bestätigt werden.')){render();return;}
        M.correctSessionLocation(s,v,data,{confirmed:hasValues});
        if(s.state==='active'){const prefs=data.settings[0];prefs.lastLocationId=v;persist('settings',prefs);}
        rebuild();
    };
    const inconsistent=s.items.some(x=>x.locationId!==s.locationId);
    const locationBox=el('details',{id:'training-location',open:!s.locationId||focusIssue?.field==='location'?'':null},el('summary',{},displayDate(s.date)+' · '+(s.locationName||'Standort wählen')),
        input('Trainingsdatum',s.date,v=>{if(v&&v!==s.date){if(s.occurrenceKey){
 const why=prompt('Datum von '+s.date+' auf '+v+' korrigieren. Bitte begründen.');
 if(!why?.trim()){render();return}
 const plan=lookup('plans',s.planSnapshot.weekId);plan.changes.push({id:s.planSnapshot.templateId,expected:s.planSnapshot.templateId,date:v,choice:'correct',note:why,from:s.date,to:v});
 s.date=v;s.updated=M.now();persistMany([['sessions',s],['plans',plan]]);render();return
} s.date=v;rebuild();}},{type:'date'}),
        s.occurrenceKey?null:select('Trainingseinheit',s.templateId,byName('templates'),v=>{s.templateId=v;s.name=lookup('templates',v).name;rebuild();},false),
        select(s.locationId?'Trainingsstandort korrigieren':'Trainingsstandort festlegen',s.locationId,byName('locations'),setLocation,false),
        p('Der Standort gilt für die gesamte Einheit. Nur korrigieren, wenn die ursprüngliche Auswahl falsch war.'),
        s.locationId&&inconsistent?button('Abweichende Standortzuordnungen korrigieren',()=>setLocation(s.locationId),'full subtle'):null);
    const suggestions=M.missingDeviceSuggestions(s,data);
    function reviewDevices(){
        const checked=new Set(suggestions.map(v=>v.itemId));
        const error=el('p',{class:'error','aria-live':'polite'});
        const content=div('sheet-content',p('Bestätige nur die Geräte, die du tatsächlich an diesem Standort verwendet hast. Satzwerte und Gewichtsbezugsarten bleiben unverändert.'),
            ...suggestions.map(v=>el('label',{class:'device-confirm-line'},div('row',el('input',{type:'checkbox',checked:true,onchange:e=>{if(e.target.checked)checked.add(v.itemId);else checked.delete(v.itemId);}}),div('stack',el('strong',{},v.exerciseName),el('small',{},v.deviceName))))),error);
        modal('Gerätezuordnung bestätigen',content,close=>content.append(button('Ausgewählte Geräte bestätigen',()=>action(async()=>{
            try{
                if(!checked.size)throw Error('Bitte mindestens ein Gerät bestätigen.');
                const next=M.clone(s);
                for(const v of suggestions.filter(v=>checked.has(v.itemId)))M.confirmMissingDevice(next,v.itemId,lookup('devices',v.deviceId),data);
                await DB.putMany(db,[['sessions',next]]);
                data.sessions[data.sessions.findIndex(v=>v.id===s.id)]=next;close(false);render();toast('Gerätezuordnung gespeichert.');
            }catch(e){error.textContent=e.message;}
        }),'primary full'),button('Später',()=>close(),'full subtle')));
    }
    const initial=openOverride??focusIssue?.exerciseIndex??(s.state==='active'?(M.resolvedExercise(s.items[s.cursor]||{sets:[]})?nextIndex(s.cursor):s.cursor):-1);
    openOverride=null;
    function requestMove(from,to=null){
        if(s.items.length<2)return;
        let destination=to;
        const apply=r=>{
            if(destination==null||destination===from)throw Error('Bitte eine andere Position auswählen.');
            const currentlyOpen=detailsNodes.findIndex(n=>n.node.open),openId=s.items[currentlyOpen]?.id;
            const moved=M.moveExercise(s,from,destination,r);
            const openIndex=openId?s.items.findIndex(x=>x.id===openId):-1;
            s.cursor=openIndex>=0?openIndex:moved;openOverride=openIndex;
            patch();render();
        };
        const extra=to==null?[select('Neue Position',null,s.items.map((x,j)=>[String(j),(j+1)+'. '+x.name]).filter((_,j)=>j!==from),v=>destination=v==null?null:Number(v),true,'Position wählen')]:[];
        askReason('Reihenfolge ändern',s.items[from].name+(to==null?' verschieben':' · Position '+(from+1)+' → '+(to+1)),apply,{extra});
    }
    function dragHandle(index){
        let timer=null,held=false,target=index,pointer=null,lastY=0,lastX=0,startY=0,startX=0,frame=0,moved=false,offset=0;
        const grip=el('button',{type:'button',class:'drag-handle','aria-label':'Gedrückt halten und Übung verschieben',title:'Gedrückt halten und ziehen'},'⠿');
        function mark(){
            detailsNodes.forEach(({node},j)=>{node.classList.toggle('drop-target',held&&moved&&j===target&&j!==index);node.classList.toggle('drag-source',j===index&&held);});
        }
        const center=j=>{const r=detailsNodes[j].node.querySelector('summary').getBoundingClientRect();return r.top+r.height/2;};
        function locate(y){
            if(!moved)return;
            let nearest=index;for(let j=0;j<detailsNodes.length;j++)if(Math.abs(center(j)-y)<Math.abs(center(nearest)-y))nearest=j;
            target=nearest;mark();
        }
        function scrollLoop(){
            if(!held)return;
            const dy=moved?(lastY<80?-10:lastY>window.innerHeight-110?10:0):0;
            if(dy){window.scrollBy(0,dy);locate(lastY+offset);}
            frame=requestAnimationFrame(scrollLoop);
        }
        function clear(){
            clearTimeout(timer);timer=null;if(frame)cancelAnimationFrame(frame);frame=0;
            held=false;pointer=null;moved=false;target=index;mark();
        }
        grip.addEventListener('pointerdown',e=>{
            if(pointer!=null||e.button!=null&&e.button!==0)return;
            e.stopPropagation();pointer=e.pointerId;startY=lastY=e.clientY;startX=lastX=e.clientX??0;target=index;moved=false;
            grip.setPointerCapture?.(e.pointerId);
            timer=setTimeout(()=>{
                if(pointer==null||activeDialog||!grip.isConnected)return;
                held=true;
                const before=center(index);
                // Fold every card before measuring drop targets; never change the plan on hold alone.
                setOpen(-1);
                const shift=center(index)-before;
                if(Math.abs(shift)>1)window.scrollBy(0,shift);
                offset=Math.max(-20,Math.min(20,center(index)-lastY));mark();
                frame=requestAnimationFrame(scrollLoop);
            },400);
        });
        grip.addEventListener('pointermove',e=>{
            if(pointer!==e.pointerId)return;lastY=e.clientY;lastX=e.clientX??startX;
            if(!held){if(Math.hypot(lastY-startY,lastX-startX)>12)clear();return;}
            if(Math.abs(lastY-startY)>12)moved=true;
            e.preventDefault();locate(lastY+offset);
        });
        grip.addEventListener('pointerup',e=>{
            if(pointer!==e.pointerId)return;e.stopPropagation();
            const wasHeld=held,didMove=moved,destination=target;clear();
            if(wasHeld){e.preventDefault();if(didMove&&destination!==index)requestMove(index,destination);}
        });
        grip.addEventListener('pointercancel',clear);
        grip.addEventListener('lostpointercapture',()=>{if(pointer!=null)clear();});
        grip.addEventListener('contextmenu',e=>e.preventDefault());
        // Ordinary taps on the grip are intentionally inert; never toggle the accordion.
        grip.addEventListener('click',e=>{e.preventDefault();e.stopPropagation?.();});
        return grip;
    }
    const exercises=s.items.map((x,i)=>{
        const readyBefore=M.resolvedExercise(x);
        const mark=el('span',{class:'exercise-mark','aria-hidden':'true'}),subtitle=el('small',{class:'exercise-subtitle'});
        const summary=el('summary',{onclick:e=>{e.preventDefault();if(e.target?.closest?.('.drag-handle'))return;const node=detailsNodes[i].node;setOpen(node.open?-1:i);}},mark,div('exercise-heading',el('strong',{},x.name),subtitle),s.items.length>1?dragHandle(i):null,el('span',{class:'chevron','aria-hidden':'true'},'⌄'));
        const node=el('details',{class:'exercise-card','data-exercise':i,open:i===initial?'':null},summary);
        detailsNodes.push({node,subtitle,mark,pendingComplete:false});
        const equipmentLocation=x.locationId??s.locationId;
        const deviceOptions=data.devices.filter(d=>d.id===x.deviceId||d.locationId===equipmentLocation&&M.selectableDevice(d)&&d.exerciseIds.includes(x.exerciseId));
        const otherDevices=data.devices.filter(d=>d.locationId===equipmentLocation&&M.selectableDevice(d)&&!d.exerciseIds.includes(x.exerciseId)&&d.id!==x.deviceId);
        let newDeviceName='',newDeviceBasis=x.basis;
        function commitChange(index,entries=[]){
            s.cursor=index;s.updated=M.now();openOverride=index;
            persistMany([...entries,['sessions',s]]);render();
        }
        function requestDevice(d,newDevice=false){
            if(d&&!newDevice&&!d.exerciseIds.includes(x.exerciseId)&&!confirm('Dieses Gerät ist bisher nicht für '+x.name+' hinterlegt. Möchtest du es wirklich zuordnen?')){render();return;}
            if((d?.id??null)===x.deviceId){render();return;}
            const deviation=M.deviceReasonRequired(s,x,d,data.devices);
            const required=deviation||M.hasWork(x);
            const apply=opts=>{
                if(opts.discard&&!confirm('Nur die '+drafts.length+' reinen Gewichtseingaben verwerfen und das Gerät wechseln?'))throw Error('Keine Änderung vorgenommen.');
                if(!x.locationId&&s.locationId){x.locationId=s.locationId;x.locationName=s.locationName;}
                const target=M.changeDevice(s,i,d,{...opts,devices:data.devices});
                const entries=[];
                if(d&&(newDevice||!d.exerciseIds.includes(x.exerciseId))){
                    const copy=M.clone(d);if(!copy.exerciseIds.includes(x.exerciseId))copy.exerciseIds.push(x.exerciseId);
                    entries.push(['devices',copy]);
                }
                commitChange(target,entries);
            };
            if(!required){apply({});return;}
            const drafts=x.sets.filter(M.draftWeight);
            if(!drafts.length&&!x.deviceId&&d&&M.hasWork(x)&&!deviation&&d.locationId===s.locationId&&(!x.locationId||x.locationId===s.locationId)&&d.exerciseIds.includes(x.exerciseId)){
                if(!confirm('Hast du die bereits eingetragenen Sätze tatsächlich an diesem Gerät absolviert? Die Satzwerte und Gewichtsbezugsart bleiben unverändert.')){render();return;}
                M.confirmMissingDevice(s,x.id,d,data);commitChange(i,newDevice?[['devices',d]]:[]);return;
            }
            let correction=false,discard=false;
            const extra=M.hasWork(x)?[select('Vorhandene Sätze',correction?'correction':'remaining',[
                ...(drafts.length?[['discard','Nur Gewicht eingetragen · verwerfen und wechseln']]:[]),['remaining','Nur offene Sätze am anderen Gerät'],['correction','Bisheriges Gerät war falsch zugeordnet (Korrektur)']
            ],v=>{correction=v==='correction';discard=v==='discard'},false),p(drafts.length?'Bei „verwerfen“ werden nur Einträge ohne Wdh. und RIR geleert. Bereits trainierte Sätze bleiben erhalten.':'Ein echter Wechsel behält bereits eingetragene Sätze am bisherigen Gerät. Wähle Korrektur nur, wenn die bisherige Gerätezuordnung tatsächlich falsch war.')]:[];
            // Cancel must restore the visible selector to the persisted choice, not retain a draft.
            if(deviceSelect?.querySelector('select'))deviceSelect.querySelector('select').value=x.deviceId??'';
            askReason('Gerätewechsel', (x.deviceName||'Nicht angegeben')+' → '+(d?.name||'Nicht angegeben'),apply,{extra,makeOptions:()=>({correction,discard})});
        }
        function requestReplacement(){
            if(M.hasWork(x)&&!M.pendingSets(x).length){toast('Alle Sätze sind bearbeitet. Für eine weitere Übung bitte erst einen Zusatzsatz hinzufügen.');return;}
            let chosen=null,newName='';
            const error=el('p',{class:'error reason-error','aria-live':'polite'}),reason=reasonFields(()=>{error.textContent='';});
            const content=div('sheet-content',p('Ersatz für '+x.name+'. Beim Austausch bleiben bereits eingetragene Sätze und der ursprüngliche Plan erhalten.'),
                select('Vorhandene Übung',null,data.exercises.filter(e=>e.id!==x.exerciseId).map(e=>[e.id,e.name]),v=>chosen=v),
                input('Oder neue Übung','',v=>newName=v,{placeholder:'Übungsname'}),...reason.nodes,error);
            modal('Übung austauschen',content,close=>{
                content.append(button('Ersatzübung übernehmen',()=>{
                    try{
                        const r=reason.get();if(!r){error.textContent='Bitte einen Grund auswählen.';return;}
                        let e=lookup('exercises',chosen),entries=[];
                        if(newName.trim()){
                            e=data.exercises.find(q=>q.name.trim().toLowerCase()===newName.trim().toLowerCase());
                            if(!e){e={id:M.id(),name:newName.trim()};entries.push(['exercises',e]);}
                        }
                        if(!e)throw Error('Bitte eine Ersatzübung auswählen oder benennen.');
                        const target=M.substituteExercise(s,i,e,r);M.autoAssignOpenDevices(s,data);commitChange(target,entries);close(false);
                    }catch(e){error.textContent=e.message;}
                },'primary full'),button('Abbrechen',()=>close(),'full subtle'));
            });
        }
        const deviceSelect=select('Gerät',x.deviceId,deviceOptions.map(d=>[d.id,d.name+(d.archived?' · Archiv':!d.exerciseIds.includes(x.exerciseId)?' · Zuordnung prüfen':'')]),v=>requestDevice(lookup('devices',v)));
        const deviceBox=el('details',{class:'device-options',open:focusIssue?.exerciseIndex===i&&focusIssue?.field==='device'?'':null},
            el('summary',{},x.deviceName?x.deviceName+' · '+M.TYPES[x.basis]:x.basis==='none'?'Kein Zusatzgewicht':'Gerät noch nicht zugeordnet · '+M.TYPES[x.basis]),
            x.locationId&&x.locationId!==s.locationId?p('Bisher dokumentierter Standort: '+(x.locationName||locName(x.locationId))+'. Korrekturen am Standort erfolgen nur oben für die gesamte Einheit.','warning'):null,
            !x.deviceId&&x.basis!=='none'&&!deviceOptions.some(d=>d.exerciseIds.includes(x.exerciseId))?p('Für diese Übung ist hier noch kein Gerät hinterlegt. Standortdatei einmalig importieren oder ein Gerät anlegen.'):null,
            deviceSelect,
            otherDevices.length?el('details',{},el('summary',{},'Weiteres vorhandenes Gerät zuordnen'),p('Nur auswählen, wenn dieses Gerät tatsächlich für diese Übung verwendet wird.'),select('Weiteres Gerät',null,otherDevices.map(d=>[d.id,d.name]),v=>{if(v)requestDevice(lookup('devices',v));})):null,
            select('Gewichtsbezugsart',x.basis,optsBasis(),v=>{
                if(x.sets.some(y=>y.weight!=null)&&!confirm('Gewichtsbezugsart aller Sätze ändern? Keine Umrechnung.')){render();return;}
                M.unlink(x);x.basis=v;x.sets.forEach(y=>y.basis=v);const device=lookup('devices',x.deviceId);if(device?.basis==='unknown'&&v!=='unknown'){device.basis=v;persist('devices',device);}rebuild(i);
            },false),
            el('details',{},el('summary',{},'Neues Gerät direkt anlegen'),input('Gerätebezeichnung','',v=>newDeviceName=v,{placeholder:'z. B. Matrix – Seitheben'}),
                select('Gewichtsbezugsart',newDeviceBasis,optsBasis(),v=>newDeviceBasis=v,false),
                button('Gerät anlegen und auswählen',()=>{
                    if(!equipmentLocation||!newDeviceName.trim()){toast('Bitte Standort und Gerätebezeichnung angeben.');return;}
                    const existing=data.devices.filter(d=>d.locationId===equipmentLocation&&d.name.trim().toLowerCase()===newDeviceName.trim().toLowerCase());
                    if(existing.length){toast('Gerät bereits vorhanden – bitte aus der Liste auswählen.');return;}
                    const d={id:M.id(),name:newDeviceName.trim(),locationId:equipmentLocation,basis:newDeviceBasis,manufacturer:'',model:'',note:'',exerciseIds:[x.exerciseId]};
                    requestDevice(d,true);
                },'full')),
            button('Übung austauschen',requestReplacement,'full subtle'));
        const goalText=t=>M.fmt(t.weight)+(t.weight!=null?' kg':'')+' · '+(t.reps==null||t.reps===''?'–':t.reps)+' Wdh. · '+(t.rir==null||t.rir===''?'–':t.rir)+' RIR';
        const common=x.sets.length&&x.sets.every(v=>['weight','reps','rir'].every(k=>v.target[k]===x.sets[0].target[k]));
        const planned=M.planItem(s,x), scope=M.targetScope(s,x,x.basis,data.devices), replaced=scope==='replacement';
        const applicable=M.targetApplies(s,x,x.basis,data.devices);
        const allSameScope=x.sets.every(v=>M.targetScope(s,x,v.basis,data.devices)===scope);
        const body=div('exercise-body',deviceBox,
            replaced?p('Ersatz für: '+(planned?.name||'ursprüngliche Übung'),'hint'):null,
            !applicable?div('coach-unavailable',el('strong',{},'Keine passende Coach-Vorgabe'),
                p(replaced?'Die ursprünglichen Ziele gelten nicht für die Ersatzübung.':'Keine bestätigte gerätespezifische Vorgabe. Die ursprünglichen Ziele dienen nur zur Orientierung.'),
                replaced?el('details',{},el('summary',{},'Ursprüngliche Planung ansehen'),p((planned?.name||x.name)+(x.plannedDevice?' · '+x.plannedDevice:'')+' · '+M.TYPES[x.plannedBasis??x.basis]),...(x.sets||[]).map((v,j)=>p('Satz '+M.setName(v,j)+': '+goalText(v.target)))):null):null,
            common&&allSameScope&&!replaced?div('goal-panel',el('small',{},M.targetLabel(scope)),el('strong',{},goalText(x.sets[0].target)),p(M.TYPES[x.plannedBasis??x.basis],'hint'),
                scope==='equivalent'?p('Gewicht als Orientierung; Gerätehistorie bleibt getrennt.','hint'):null):null,
            coachText(x.hint),register(x),
            captureControl(x,v=>{M.changeLogging(x,v,planned||{sets:[]});rebuild(i)}));
        const weightFields=new Map();
        const refs=x.sets.map((v,j)=>M.reference(refIndex,s,x,j,data.settings[0].references??[]));
        const allMissing=refs.every(r=>!r);
        const deltaText=(v,ref)=>{const d=M.difference(v,ref);return d&&v.side?sideName(v)+' · '+d:d};
        const firstPair=M.groups(x)[0]?.[0];
        const renderRow=(v,j,onChange=()=>{})=>{
            const ref=refs[j], stat=el('span',{class:'set-status'},M.status(v,v.basis));
            const delta=p(deltaText(v,ref),'delta'),section=div('set-row');section.dataset.set=j;
            function change(k,raw,r,defer=false){
                const was=M.exerciseState(x)==='complete';
                M.record(s,x,v,k,raw,r,data.settings[0],Date.now(),defer);timer.tick();if(v.side)section.querySelector('.side-title').textContent=sideName(v);
                for(const [z,n] of weightFields)if(z.linked){n.value=M.displayed(x,z);n.classList.add('linked')}
                if(!v.linked)weightFields.get(v)?.classList.remove('linked');
                delta.textContent=deltaText(v,ref);
                stat.textContent=M.status(v,v.basis);onChange();refresh();patch();
                if(!was&&M.exerciseState(x)==='complete')detailsNodes[i].pendingComplete=true;
                if(M.exerciseState(x)!=='complete')detailsNodes[i].pendingComplete=false;
            }
            const choices={};
            const numeric=div('triple numeric',...['weight','reps','rir'].map((k,index)=>{
                const label=input(['kg','Wdh.','RIR'][index],k==='weight'?M.displayed(x,v):v.raw[k]??(v[k]==null?'':M.fmt(v[k])),(raw,r)=>change(k,raw,r,true),
                    {shortLabel:v.side?el('span',{class:'short-metric'},['kg','Wdh.','RIR'][index]):['kg','Wdh.','RIR'][index],numeric:true,parser:raw=>M.parseActual(k,raw),legacyPending:M.legacyUnrecorded(k,v.raw[k]??'',v[k]),mode:k==='rir'?'text':'decimal',placeholder:'–',errorText:k==='reps'?'Ganze oder halbe Wdh.':k==='rir'?'Zahl, Bereich oder 3+':'Ungültiges Gewicht'});
                const n=label.querySelector('input');n.dataset.field=k;
                const advance=()=>{
                    if(!M.parseActual(k,n.value).valid||(!String(n.value).trim()&&k!=='rir')){
                        toast('Bitte einen gültigen Wert eingeben.');n.focus();return;
                    }
                    n.blur();
                    if(k==='weight')choices.reps();
                    if(k==='reps')choices.rir();
                };
                n.addEventListener('focus',()=>{
                    if(n.readOnly)return;
                    hideAction();
                    inputAction=button(['Weiter zu Wdh.','Weiter zu RIR','Fertig'][index],advance,'entry-next primary');
                    inputAction.addEventListener('pointerdown',e=>e.preventDefault());
                    inputAction.addEventListener('mousedown',e=>e.preventDefault());
                    document.body.append(inputAction);
                    centerField();
                });
                n.addEventListener('blur',hideAction);
                if(v.side)n.setAttribute('aria-label','Satz '+v.pair+', '+sideName(v).toLowerCase()+', '+['Gewicht in kg','Wiederholungen','RIR'][index]);
                if(k==='weight'){weightFields.set(v,n);if(v.linked)n.classList.add('linked')}if(k==='rir'){n.setAttribute('title','0, 1–2 oder 3+ möglich');}n.setAttribute('enterkeyhint',k==='rir'?'done':'next');
                n.addEventListener('keydown',e=>{if(e.key==='Enter'){if(k==='rir'&&n.readOnly)return;e.preventDefault();advance();}});
                n.addEventListener('blur',()=>{
                    if(M.finishEntry(s,x,v,data.settings[0])){timer.tick();patch()}
                    scheduleFinish(i);
                });
                if(k==='weight'&&v.basis==='none'){n.disabled=true;n.placeholder='–';}
                if(k==='rir'){
                    const apply=value=>{
                        const raw=value==null?'':M.fmt(value);n.value=raw;n.setAttribute('aria-invalid','false');label.querySelector('.error').textContent='';
                        change(k,raw,M.parseActual(k,raw));scheduleFinish(i);
                    };
                    const pick=()=>openRirPicker(v.rir,apply,()=>{n.readOnly=false;n.setAttribute('inputmode','text');n.focus();});
                    choices.rir=pick;n.readOnly=true;n.setAttribute('inputmode','none');
                    n.addEventListener('click',()=>{if(n.readOnly)pick();});
                    n.addEventListener('blur',()=>{n.readOnly=true;n.setAttribute('inputmode','none');});
                    n.addEventListener('keydown',e=>{if(n.readOnly&&e.key==='Enter'){e.preventDefault();pick();}});
                    const quick=button(v.side?'':'Auswahl',pick,'wheel-trigger');quick.setAttribute('aria-label',(v.side?'Satz '+M.setName(v,j)+' · ':'')+'RIR schnell auswählen');
                    return div('numeric-field',label,quick);
                }
                if(k==='weight'&&v.basis==='none')return div('numeric-field',label);
                choices[k]=()=>{
                    const suggestion=k==='weight'&&v.linked?M.parse(M.displayed(x,v)).value:M.wheelSuggestion(s,x,j,k,ref,data.devices);
                    openNumberWheel(k,v[k],suggestion,value=>{
                        const raw=M.fmt(value);n.value=raw;n.setAttribute('aria-invalid','false');label.querySelector('.error').textContent='';
                        change(k,raw,M.parseActual(k,raw));scheduleFinish(i);
                        if(k==='weight')choices.reps();else choices.rir();
                    },()=>n.focus());
                };
                const wheel=button(v.side?'':'Zahlenrad',choices[k],'wheel-trigger');
                wheel.setAttribute('aria-label',(v.side?'Satz '+M.setName(v,j)+' · ':'')+(k==='weight'?'Gewicht mit Zahlenrad eingeben':'Wiederholungen mit Zahlenrad eingeben'));
                return div('numeric-field',label,wheel);
            }));
            let quick=null;
            if(j>0&&!v.side){
                quick=button('kg vom Vorsatz übernehmen',()=>{
                    const previous=x.sets[j-1];if(!previous||previous.skipped||previous.weight==null||v.weight!=null||v.basis!==previous.basis)return;
                    const field=numeric.querySelector('[data-field="weight"]');
                    const raw=M.fmt(previous.weight);field.value=raw;change('weight',raw,M.parseActual('weight',raw));field.setAttribute('aria-invalid','false');
                    field.parentElement?.querySelector('.error')?.replaceChildren();
                    scheduleFinish(i);
                },'quick-weight');
                weightCopyButtons.push({button:quick,x,j});
            }
            const prev=v.side?x.sets.find(a=>a.side===v.side&&a.pair===v.pair-1):x.sets[j-1];
            const remove=button(v.side?'Satz '+v.pair+' entfernen':'Satz entfernen',()=>{
                if(!confirm(v.side?'Satz '+v.pair+' mit beiden Seiten entfernen?':'Satz endgültig entfernen?'))return;
                const affected=a=>v.side?a.pair===v.pair:a===v;
                if(x.sets.some(a=>affected(a)&&a.id===x.sourceWeight))M.unlink(x);
                if(x.sets.some(a=>affected(a)&&s.restClock?.ids.includes(a.id)))M.stopRest(s);
                x.sets=x.sets.filter(a=>!affected(a));rebuild(i);
            },'danger full');
            const options=div('row-actions',v.side?el('strong',{},sideName(v)):null,
                    select('Gewichtsbezugsart Satz '+M.setName(v,j),v.basis,optsBasis(),b=>{if(v.weight!=null&&!confirm('Bezugsart ändern? Keine Umrechnung.')){render();return;}if(x.sourceWeight===v.id)M.unlink(x);delete v.linked;v.basis=b;rebuild(i);},false),
                    prev&&!prev.skipped&&prev.weight!=null&&v.basis===prev.basis?button('kg vom vorherigen Satz übernehmen',()=>{if(v.weight!=null&&!confirm('Gewicht überschreiben?'))return;delete v.linked;v.manual=true;v.weight=prev.weight;v.raw.weight=M.fmt(v.weight);v.skipped=false;x.skipped=false;rebuild(i);},'full'):null,
                    ref?button('Letzte Leistung übernehmen',()=>{if([v.weight,v.reps,v.rir].some(n=>n!=null)&&!confirm('Vorhandene Eingaben überschreiben?'))return;delete v.linked;v.manual=true;v.completedOnce=true;for(const k of ['weight','reps','rir']){v[k]=ref[k];v.raw[k]=ref[k]==null?'':M.fmt(ref[k]);}v.skipped=false;x.skipped=false;rebuild(i);},'full'):null,
                    button(v.side?sideName(v)+(v.skipped?' wieder aufnehmen':' auslassen'):v.skipped?'Satz wieder aufnehmen':'Satz auslassen',()=>{if(!v.skipped&&[v.weight,v.reps,v.rir].some(n=>n!=null)&&!confirm('Satz auslassen? Eingaben bleiben erhalten.'))return;if(s.restClock?.ids.includes(v.id))M.stopRest(s);v.skipped=!v.skipped;openOverride=i;rebuild(i);},'full'),
                    button(v.side?sideName(v)+' leeren':'Satz leeren',()=>{
                        if(!confirm('Satz '+M.setName(v,j)+' leeren? Die Vorgabe bleibt erhalten.'))return;
                        M.clearEntry(s,x,v);rebuild(i);
                    },'full subtle'),
                    v.side?null:remove);
            const issue=focusIssue?.exerciseIndex===i&&focusIssue?.setIndex===j&&focusIssue?.field==='basis';
            if(v.side){
                section.className='pair-side '+v.side;
                section.append(el('strong',{class:'side-title'},sideName(v)+(v.skipped?' –':'')),numeric);
                return {v,section,ref,options,remove,delta,issue};
            }
            section.append(...[div('row between',el('strong',{},'Satz '+M.setName(v,j)+(v.origin==='extra'?' · Zusatz':'')),stat),
                (!common||!allSameScope)&&!replaced?p(M.targetLabel(M.targetScope(s,x,v.basis,data.devices))+': '+goalText(v.target),'hint'):null,
                p(ref?'Letztes Mal ('+displayDate(ref.date)+'): '+M.fmt(ref.weight)+' kg · '+M.fmt(ref.reps)+' Wdh. · '+M.fmt(ref.rir)+' RIR':'Noch keine Trainingsdaten für dieses Gerät.','history'),coachText(v.target.hint),v.target.pause?p('Pause · '+v.target.pause+' s'):null,delta,numeric,quick?div('quick-row',quick):div('empty'),
                el('details',{class:'set-options',open:issue?'':null},el('summary',{},'Satzoptionen'),options)].filter(Boolean));
            body.append(section);
        };
        for(const group of M.groups(x)){
            const first=group[0];
            if(!first.side){renderRow(first,x.sets.indexOf(first));continue}
            const badge=el('span',{class:'pair-status','aria-live':'polite'});
            const sync=()=>{badge.textContent=M.pairStatus(group)};
            const rows=['left','right'].map(side=>group.find(v=>v.side===side)).map(v=>v?renderRow(v,x.sets.indexOf(v),sync):null);
            const present=rows.filter(Boolean);
            sync();
            const info=fn=>{
                const parts=rows.map(r=>r?fn(r):'');
                if(parts[0]===parts[1])return parts[0]?coachText(parts[0]):null;
                return parts.map((value,k)=>value?coachText((k?'Rechts':'Links')+' · '+value):null);
            };
            const history=present.some(r=>r.ref)?rows.map((r,k)=>r?p((k?'Rechts':'Links')+' · '+(r.ref?displayDate(r.ref.date)+' · '+goalText(r.ref):'Kein Vergleichswert'),'history'):null):
                !allMissing||first===firstPair?p('Noch keine Trainingsdaten für dieses Gerät.','history'):null;
            body.append(div('pair-card',
                div('pair-header',el('strong',{},'Satz '+first.pair+(first.origin==='extra'?' · Zusatz':'')),badge),
                (!common||!allSameScope)&&!replaced?info(({v})=>M.targetLabel(M.targetScope(s,x,v.basis,data.devices))+' · '+goalText(v.target)):null,
                info(({v})=>v.target.hint||''),info(({v})=>v.target.pause?'Pause · '+v.target.pause+' s':''),
                div('pair-matrix',div('pair-axis',...['','kg','Wdh.','RIR'].map(t=>el('span',{},t))),
                    rows.map((r,k)=>r?.section||div('absent',(k?'Rechts':'Links')+' in anderer Übung'))),
                div('pair-context',history,...present.map(r=>r.delta)),
                el('details',{class:'set-options',open:present.some(r=>r.issue)?'':null},el('summary',{},'Satzoptionen'),...present.map(r=>r.options),present[0].remove)));
        }
        for(const y of M.siblings(s,x)){
            const to=y.deviceName||'ohne Geräteangabe';
            body.append(button('Fehleintrag verwerfen und mit „'+to+'“ verbinden',()=>{
                const list=x.sets.map((v,j)=>'Satz '+M.setName(v,j)+' · '+M.fmt(v.weight)+' kg · '+M.fmt(v.reps)+' Wdh. · '+M.fmt(v.rir)+' RIR').join('\n');
                if(!confirm('Alle Werte dieses Abschnitts löschen?\n'+list+'\nDie Satzplätze werden leer bei „'+to+'“ ergänzt. Dessen Werte und beide Notizen bleiben erhalten.'))return;
                try{commitChange(M.discardFragment(s,x,y))}catch(e){toast(e.message)}
            },'danger full'));
        }
        body.append(button('+ Zusätzlicher Satz',()=>{x.sets.push(...M.expand([M.target()],x.mode,x.basis,'extra',Math.max(0,...x.sets.map(y=>y.pair||0))));M.linkWeights(x);x.skipped=false;rebuild(i);},'full subtle'),
            el('details',{},el('summary',{},x.note?'Übungsnotiz · vorhanden':'Übungsnotiz'),note('Notiz',x.note,v=>{x.note=v;patch();})),
            button(x.skipped?'Übung wieder aufnehmen':'Übung überspringen',()=>{if(!x.skipped&&x.sets.some(v=>[v.weight,v.reps,v.rir].some(n=>n!=null))&&!confirm('Übung überspringen? Eingaben bleiben erhalten.'))return;x.skipped=!x.skipped;if(x.skipped&&s.state==='active'){s.cursor=Math.max(0,nextIndex(i));}rebuild();},'full subtle'));
        if(!readyBefore&&M.exerciseState(x)==='complete')detailsNodes[i].pendingComplete=true;
        node.append(body);return node;
    });
    refresh();
    const finish=button(s.state==='active'?'Training abschließen':'Korrektur beenden',()=>{
        if(s.state==='done'){sessionId=null;render();return;}
        const missing=s.items.filter(x=>!M.resolvedExercise(x)).length;
        if(missing&&!confirm(missing+' Übungen sind noch unvollständig. Training trotzdem abschließen?'))return;
        action(async()=>{s.state='done';await patch();if(failed.size)throw Error('Abschluss nicht gespeichert.');sessionId=null;render();toast('Training abgeschlossen.');feedback(s);});
    },'primary full');finish.id='finish-training';
    return [button(tab==='Bericht'?'‹ Zurück zum Bericht':'‹ Übersicht',()=>{sessionId=null;render();},'link'),
        ...title(s.name,s.state==='done'?'Abgeschlossen · Korrektur':'Aktives Training'),
        timer.bar,div('session-progress',div('row between',exerciseProgress,setProgress),div('bar',progress)),
        card(locationBox,coachText(lookup('plans',s.planSnapshot.weekId)?.hint),s.planSnapshot.hint?el('details',{},el('summary',{},'Hinweise des Coaches'),p(s.planSnapshot.hint,'hint')):null),
        suggestions.length?card(div('row between',h('Gerätezuordnung'),el('span',{class:'tag'},suggestions.length+' offen')),p('Für bereits erfasste Sätze gibt es eindeutige Vorschläge.'),button('Geräte gemeinsam bestätigen',reviewDevices,'full')):null,
        s.items.length>1?p('Reihenfolge: Griff gedrückt halten und ziehen.','drag-hint'):null,
        ...exercises,s.deviations?.length?card(el('details',{},el('summary',{},'Planabweichungen · '+s.deviations.length),...s.deviations.map(v=>div('line-lite',el('strong',{},v.from+' → '+v.to),p(M.REASONS[v.reason]+(v.note?' · '+v.note:'')))))):null,card(el('details',{},el('summary',{},s.note?'Trainingsnotiz · vorhanden':'Trainingsnotiz'),note('Notiz',s.note,v=>{s.note=v;patch();})),finish,
            s.state==='active'&&!s.occurrenceKey&&!M.hasSessionInput(s)?button('Training auslassen',()=>skipDialog(s),'full subtle'):null,
            button('Training löschen',()=>deleteTraining(s),'danger full subtle'))];
}
function history() { const inPeriod=d=>(!filters.from||d>=filters.from)&&(!filters.to||d<=filters.to);
 const sessions = data.sessions.filter(s => inPeriod(s.date)&&(!filters.unit || s.name === filters.unit) && ((!filters.exercise && !filters.device && !filters.location) || s.items.some(x => (!filters.exercise || x.exerciseId === filters.exercise) && (!filters.device || x.deviceId === filters.device) && (!filters.location || x.locationId === filters.location)) || (!filters.exercise && !filters.device && s.locationId === filters.location))).sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created)); const f = (label, k, options) => select(label, filters[k], options, v => { filters[k] = v; render(); }, true, 'Alle'); return [...title('Verlauf', data.settings[0].retention?'Aktuelle und vorige Kalenderwoche · aktive Entwürfe bleiben erhalten.':'Historische Sätze und Korrekturen.'), card(h('Gesundheits- und Gewichtsverlauf'),button('Wochenverlauf öffnen',()=>openHealth('weeks'),'full')), card(...['from','to'].map((k,i)=>input(i?'Bis':'Von',filters[k],v=>{filters[k]=v;render()},{type:'date'})),f('Trainingseinheit', 'unit', [...new Set(data.sessions.map(s=>s.name))].map(n=>[n,n])), f('Übung', 'exercise', byName('exercises')), f('Standort', 'location', byName('locations')), f('Gerät', 'device', data.devices.map(d => [d.id, d.name + ' · ' + locName(d.locationId)]))), ...sessions.slice(0,historyLimit).map(s => card(div('row between', h(s.name), el('span', { class: 'tag' }, M.sessionLabel(s))), p(`${displayDate(s.date)} · ${s.locationName || 'Standort nicht angegeben'}`), ...(s.state==='skipped'?[]:s.items).filter(x => (!filters.exercise || x.exerciseId === filters.exercise) && (!filters.device || x.deviceId === filters.device) && (!filters.location || x.locationId === filters.location)).map(x => div('line', el('strong', {}, x.name + (x.skipped ? ' (übersprungen)' : '')), p(`${x.deviceName || 'Gerät nicht angegeben'} · ${x.locationName || 'Standort nicht angegeben'} · ${M.TYPES[x.basis]}`), ...x.sets.map((v, i) => p(`Satz ${M.setName(v,i)}: ${v.weight == null && v.basis === 'none' ? 'Nicht zutreffend' : M.fmt(v.weight) + (v.weight != null ? ' kg' : '')} | ${M.fmt(v.reps)} Wdh. | ${M.fmt(v.rir)} RIR · ${M.status(v, v.basis)} · ${M.TYPES[v.basis]}`)), x.note ? p('Notiz: ' + x.note) : null)), s.feedback?p(s.feedback):null,s.skipNote?p('Bemerkung: '+s.skipNote):null,s.note ? p('Trainingsnotiz: ' + s.note) : null, button('Training bearbeiten', () => openSession(s), 'full'))), sessions.length>historyLimit?button('Weitere Trainings',()=>{historyLimit+=20;render()},'full'):null,!sessions.length ? p('Keine passenden Trainingseinheiten.') : null, card(h('Morgengewichte und Tagesnotizen'),data.weights.length+data.notes.length>historyLimit?button('Weitere Tage',()=>{historyLimit+=20;render()},'full'):null, ...([...new Set([...data.weights, ...data.notes].map(x => x.date))].filter(inPeriod).sort().reverse().slice(0,historyLimit).map(d => div('line', el('strong', {}, displayDate(d)), ...data.weights.filter(w => w.date === d).map(w => p(`${M.fmt(w.weight)} kg · ${w.scaleName || 'Nicht angegeben'}${w.note ? ' · ' + w.note : ''}`)), p(data.notes.find(n => n.date === d)?.text || ''), row(button('Tag bearbeiten', () => { selectedDay = d; changeTab('Gewicht'); }), button('Notizen öffnen', () => { selectedDay = d; changeTab('Zusatzinformationen'); }))))))]; }
function reports() {
    const result=M.report(data,...period),allGroups=M.reportIssueGroups(data,...period),groups=allGroups.filter(g=>!reviewedSessions.has(g.sessionId));
    const preview=el('textarea',{class:'report',readonly:'','aria-label':'Berichtsvorschau'},result);
    const copy=async()=>{if(failed.size||pending){toast('Bitte warte auf die erfolgreiche Speicherung.');return;}try{await navigator.clipboard.writeText(result);toast('Wochenbericht kopiert.');}catch{preview.focus();preview.select();toast('Bitte markierten Text manuell kopieren.');}};
    const check=()=>{if(failed.size||pending){toast('Bitte warte auf die erfolgreiche Speicherung.');return;}if(groups.length){reportReview=true;render();document.querySelector('#review')?.scrollIntoView({block:'start'});}else copy();};
    return [...title('Bericht','Dein Trainingsprotokoll für den Coach.'),data.settings[0].retention&&period[0]&&period[0]<M.range('last')[0]?p('Der gewählte Zeitraum enthält ältere Tage. Durch die Aufbewahrung können deren vollständige Einträge bereits entfernt sein.','warning'):null,card(div('grid',...['current','last','seven'].map((k,i)=>button(['Aktuelle Woche','Letzte Woche','Letzte 7 Tage'][i],()=>{period=M.range(k);reviewedSessions.clear();reportReview=false;render();})),button('Individueller Zeitraum',()=>$('#report-from').focus())),
        div('grid',el('label',{},'Von',el('input',{id:'report-from',type:'date',value:period[0],onchange:e=>{period[0]=e.target.value;reviewedSessions.clear();reportReview=false;render();}})),el('label',{},'Bis',el('input',{type:'date',value:period[1],onchange:e=>{period[1]=e.target.value;reviewedSessions.clear();reportReview=false;render();}})))),
        reportReview&&allGroups.length?el('section',{id:'review',class:'card review'},h('Vor dem Kopieren prüfen'),p(groups.length?groups.length+' '+(groups.length===1?'Trainingseinheit':'Trainingseinheiten')+' mit offenen Angaben. Ausgelassene Trainings und fehlende Morgengewichte werden nicht beanstandet.':'Alle Hinweise übersprungen. Der Bericht enthält weiterhin alle tatsächlichen und fehlenden Werte.','warning'),
            ...groups.map(g=>el('details',{class:'review-group'},el('summary',{},div('review-heading',el('strong',{},g.unit),el('small',{},M.dateDE(g.date)+' · '+(g.exerciseCount?g.exerciseCount+' '+(g.exerciseCount===1?'Übung':'Übungen')+' mit offenen Angaben': 'Trainingsdetails prüfen'))),el('span',{class:'chevron','aria-hidden':'true'},'⌄')),
                ...g.issues.map(v=>button(div('issue-label',el('strong',{},v.message)),()=>openSession(lookup('sessions',v.sessionId),v),'issue full')),button('Hinweis zu '+g.unit+' überspringen',()=>{reviewedSessions.add(g.sessionId);render();},'full subtle'))),
            button('Trotzdem Bericht kopieren',copy,'full subtle'),button('Prüfung schließen',()=>{reviewedSessions.clear();reportReview=false;render();},'link full')):null,
        card(h('Coach-Check'),period[0]&&period[1]&&period[0]===M.weekStart(period[0])&&period[1]===M.weekEnd(period[0])&&period[0]>=M.range('last')[0]?(()=>{const x=M.healthProgress(data,period[0]);return div('stack',p(x.days+' / 3 Messtage · '+x.readings+' / 12 Einzelmessungen · Bauchumfang '+(x.waist?M.fmt(x.waist.cm)+' cm':'offen'),'hint'),period[1]===M.day()&&x.days<3&&!M.completeHealthSession(data.settings[0].healthMeasurements?.find(m=>m.date===period[1]&&m.slot==='pm'))?p('Sonntagabend ist noch offen. Wenn du heute noch misst, kopiere den Bericht danach erneut.','warning'):null,x.days<3||!x.waist?button('Messwerte ergänzen',()=>{healthDate=period[0]===M.weekStart(M.day())?M.day():period[0];healthMode=x.days<3?(new Date().getHours()<14?'am':'pm'):'waist';changeTab('Gesundheit');},'full'):null);})():null,p('Sonntags den Bericht mit Yazio- und Watch-Screenshots senden. Alle vier Wochen Fotos von vorne, hinten und der Seite ergänzen.'),
            button('Notiz ergänzen',()=>{selectedDay=period[1]&&period[1]<M.day()?period[1]:M.day();changeTab('Zusatzinformationen');},'full subtle')),
        card(h('Vollständige Vorschau'),failed.size?p('Achtung: Es gibt nicht erfolgreich gespeicherte Änderungen.','error'):null,
            button('Wochenbericht kopieren',check,'primary full',!period[0]||!period[1]||period[0]>period[1]),preview,
            button('Text markieren',()=>{preview.focus();preview.select();},'full'))];
}
function settings() { const master = (k, label, fields) => { const entry = (r, isNew = false) => { const nodes = fields(r, isNew); return div('line', isNew ? el('strong', {}, 'Neu anlegen') : el('strong', { class: 'wrap' }, r.name), ...nodes, button(isNew ? 'Anlegen' : 'Änderungen speichern', () => { if (!r.name.trim()) {
    toast('Bitte einen Namen eingeben.');
    return;
} if (k === 'devices' && !r.locationId) {
    toast('Bitte Standort auswählen.');
    return;
} persist(k, r); render(); toast('Eintrag übernommen.'); }, 'full')); }; const fresh = { id: M.id(), name: '', ...(k === 'locations' ? { chain: '' } : k === 'devices' ? { locationId: null, basis: 'machine', manufacturer: '', model: '', note: '', exerciseIds: [] } : {}) }; return card(h(label), ...data[k].map(r => { const edit = M.clone(r); return el('details', {}, el('summary', {}, r.name+(r.archived?' · Archiv':'')), entry(edit)); }), entry(fresh, true)); }; const named = r => input('Name', r.name, v => r.name = v); const prefs = data.settings[0]; return [...title('Einstellungen', 'Version 2.2 · Stammdaten und Datensicherung'), card(h('Datenspeicherung'), p(offline ? 'Offline-Paket eingerichtet.' : 'Offline-Paket noch nicht bestätigt.'), p('Alle Trainingsdaten bleiben lokal. Das Löschen von Website-Daten, eine Neuinstallation, ein Gerätewechsel oder eine andere Web-App-Adresse können zum Verlust führen. Safari und die Home-Bildschirm-App können getrennte Datenbestände haben.'), !navigator.locks ? p('Dieser Browser unterstützt keine Schreibsperre zwischen Tabs. Nur eine Instanz gleichzeitig verwenden.') : null, p('Regelmäßig JSON-Backups sichern. Diese enthalten persönliche Daten und sind nicht verschlüsselt.'), button('Dauerhafte Speicherung anfragen', async () => { try {
        const ok = await navigator.storage?.persist?.();
        toast(ok ? 'Browser meldet dauerhaften Speichermodus. Backup weiterhin empfohlen.' : 'Speicherschutz nicht gewährt oder nicht unterstützt.');
    }
    catch {
        toast('Speicherschutz nicht verfügbar.');
    } }, 'full'), p('Letzter erzeugter Export: ' + (prefs.lastBackup ? new Date(prefs.lastBackup).toLocaleString('de-DE') : 'Noch keiner'))), retentionCard(prefs), card(h('Backup'), p('Export erstellt eine vollständige JSON-Datei. Prüfe, dass sie in der Dateien-App gespeichert wurde.'), button('Vollständiges Backup exportieren', () => action(async () => { const t = M.now(); const d = await DB.readAll(db); d.settings[0].lastBackup = t; const exported = new File([JSON.stringify({format:'TrainingLog',version:M.VERSION,exportedAt:t,data:d})], `TrainingLog_Backup_${M.day()}.json`, { type: 'application/json' }); prefs.lastBackup = t; await persist('settings', prefs); prepared=exported; render(); toast('Backup vorbereitet. Jetzt teilen oder herunterladen.'); }), 'primary full'), prepared ? row(button('Backup teilen / Dateien', async () => { try {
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
            if (f.size > 256 * 1024 * 1024)
                throw Error('Datei zu groß (maximal 256 MB).');
            const b = JSON.parse(await f.text()), d = M.validateBackup(b);
            const preview = `Backup vom ${b.exportedAt}\n${d.sessions.length} Trainings, ${d.exercises.length} Übungen, ${d.devices.length} Geräte, ${d.locations.length} Standorte, ${d.weights.length} Gewichte, ${d.notes.length} Tagesnotizen, ${d.settings[0].healthMeasurements?.length??0} Gesundheits-Messzeiten, ${d.settings[0].waistMeasurements?.length??0} Bauchumfänge und ${d.settings[0].healthWeekArchive?.length??0} archivierte Wochen.\n\nAlle aktuellen Daten überschreiben? Vorher Backup sichern.`;
            if (!confirm(preview))
                return;
            await action(async () => { await DB.restore(db, b); data = await DB.readAll(db); prepared = null; render(); toast('Backup vollständig wiederhergestellt.'); });
        }
        catch (err) {
            toast('Import fehlgeschlagen: ' + err.message);
        }
        finally {
            e.target.value = '';
        } } }))), master('locations', 'Fitnessstudio-Standorte', r => [named(r), input('Fitnessstudiokette (optional)', r.chain, v => r.chain = v)]), master('devices', 'Geräte', (r, isNew) => [named(r), isNew ? select('Standort', r.locationId, byName('locations'), v => r.locationId = v) : p('Standort: ' + locName(r.locationId) + ' (fest; für anderes Gerät neuen Eintrag anlegen)'), input('Hersteller', r.manufacturer, v => r.manufacturer = v), input('Modell', r.model, v => r.model = v), select('Standard-Gewichtsbezugsart', r.basis, optsBasis(), v => r.basis = v, false), r.archived?p('Historisches Gerät: '+(r.archiveReason||'Für neue Trainings ausgeblendet.'),'warning'):null,r.catalogNote?p(r.catalogNote):null,r.targetGroup?p('Coach-Gruppe: '+r.targetGroup+' · nur für Vorgaben, nicht für Historie.'):null,note('Gerätenotizen', r.note, v => r.note = v), p('Zugeordnete Übungen'), ...data.exercises.map(x => el('label', {}, div('row', el('input', { type: 'checkbox', checked: r.exerciseIds.includes(x.id), onchange: e => { if (e.target.checked)
                r.exerciseIds.push(x.id);
            else
                r.exerciseIds = r.exerciseIds.filter(v => v !== x.id); } }), x.name)))]), master('scales', 'Waagen', r => [named(r)]), card(h('Installation auf dem iPhone'), p('In Safari die HTTPS-Adresse öffnen, Teilen → Zum Home-Bildschirm → Als Web-App öffnen (falls angezeigt). Anschließend die App über das neue Symbol starten und warten, bis das Offline-Paket eingerichtet ist.'), p('Bei Wechsel von Safari zur Home-Bildschirm-App: Backup in Safari exportieren, in der installierten App importieren. Danach ausschließlich diese App verwenden.')), p('TrainingLog · Version 2.2 · Ohne Konto, Tracking oder Cloud.')]; }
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
    if(data.settings[0].retention){data.settings[0].retention=false;await DB.putMany(db,[["settings",data.settings[0]]]);}
    updateSave();
    render();warnStorage();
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
let historyLimit=20,planLimit=12,midnight=M.day(),restTicker;
function warnStorage(){
 navigator.storage?.estimate?.().then(({usage,quota})=>{
  if(quota&&(usage/quota>.8||quota-usage<50e6))toast('Wenig Speicher. In Einstellungen jetzt ein Backup sichern.');
 }).catch(()=>{});
}
function refreshDate(){
 if(midnight!==M.day()&&!activeDialog&&!sessionId&&!busy&&tab==='Training'&&data){midnight=M.day();render()}
}
document.addEventListener?.('visibilitychange',refreshDate);
setInterval(refreshDate,30000);
function templates(){
 const p=currentPlan();
 return p?.order?p.order.map(id=>lookup('templates',id)):data.templates.filter(t=>t.planId==='main').sort((a,b)=>M.UNITS.indexOf(a.name)-M.UNITS.indexOf(b.name));
}
function coachText(v){
 return !v?null:v.length>120?el('details',{},el('summary',{},v.slice(0,70)+' …'),p(v,'hint')):p(v,'hint');
}
const shortDate=d=>d?new Date(d+'T12:00:00').toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'}):'–';
function splitHome(plan){
 const a=active(),days=M.timeline(plan,data.sessions),next=days.find(t=>!t.actual);
 const start=days.map(t=>t.actual).filter(Boolean).sort()[0];
 let location=defaultLocation();
 function take(t,skip=false){
  if(active()||busy||t.actual)return;
  if(!t.restDay&&!skip&&!location&&data.locations.length){toast('Bitte zuerst den Trainingsstandort auswählen.');document.querySelector('[aria-label="Trainingsstandort"]')?.focus();return}
  const today=M.day(),moved=next.id!==t.id;
  const commit=(choice,note='',close=()=>{})=>action(async()=>{
   if(M.day()!==today||currentPlan()!==plan||active())throw Error('Bitte Tagesplan erneut öffnen.');
   const updated=M.decide(plan,data.sessions,t.id,today,choice,note);
   if(!t.restDay&&!skip&&!lookup('templates',t.id).items.length)throw Error('Bitte zuerst Übungen hinzufügen.');
   const s=t.restDay?null:M.snapshot(lookup('templates',t.id),data,location);
   if(s&&skip)M.skipSession(s);
   if(s&&!skip&&!location&&data.locations.length)throw Error('Bitte Trainingsstandort wählen.');
   await DB.putMany(db,[['plans',updated],...(s?[['sessions',s]]:[])]);
   Object.assign(plan,updated);if(s)data.sessions.push(s);prepared=null;close(false);
   if(s&&!skip)openSession(s);else render();
  });
  if(!skip&&!moved&&today===t.due)return commit('keep');
  let why='';
  const body=div('sheet-content',p('Geplant · '+next.name+' am '+shortDate(next.due)),h((skip?'Auslassen · ':'Heute · ')+t.name),p('Soll · '+shortDate(t.due)),note('Deine Begründung','',v=>why=v));
  modal('Planabweichung',body,close=>{
   const apply=c=>{if(!why.trim())return toast('Bitte einen Grund eintragen.');commit(c,why,close)};
   if(moved&&!skip)body.append(p(next.name+' bleibt zuerst offen oder wechselt auf '+shortDate(t.due)+'.'),button('Als Nächstes offenlassen',()=>apply('keep'),'full'),button('Termine tauschen',()=>apply('swap'),'primary full'));
   else body.append(button(skip?'Einheit auslassen':t.restDay?'Ruhetag bestätigen':'Training starten',()=>apply(skip?'skip':'keep'),'primary full'));
   body.append(button('Abbrechen',()=>close(),'full subtle'));
  });
 }
 function undo(t){
  if(!confirm('Ruhetag wieder öffnen? Die Planänderungen bleiben erhalten.'))return;
  action(async()=>{const copy=M.clone(plan);delete copy.rests[t.id];await DB.putMany(db,[['plans',copy]]);Object.assign(plan,copy);prepared=null;render()});
 }
 const counts=t=>{const items=lookup('templates',t.id).items;return exercisesText(items.length)+' · '+items.reduce((n,x)=>n+x.sets.length,0)+' Sätze'};
 const featured=a||next,n=days.filter(t=>t.actual).length;
 return [div('date-line',new Date().toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})),el('h1',{},'Heute'),
  div('card hero',div('eyebrow',a?'IM TRAINING':next?'ALS NÄCHSTES':'SPLIT BEENDET'),h(featured?.name||plan.name),
   a?p('Begonnen · '+shortDate(a.date)+' · '+exercisesText(a.items.length)+' · '+a.items.reduce((n,x)=>n+M.groups(x).length,0)+' Sätze'):next?p('Soll · '+shortDate(next.due)+(next.restDay?'':' · '+counts(next))):null,
   coachText(a?.planSnapshot.hint||next?.hint),coachText(plan.hint),
   el('progress',{value:n,max:days.length}),p(n+' / '+days.length+' Tage · '+days.filter(t=>t.session?.state==='done').length+' Trainings abgeschlossen'),
   !a&&next&&!data.locations.length?button('Standort anlegen',()=>changeTab('Einstellungen'),'full'):null,!a&&next&&data.locations.length?select('Trainingsstandort',location,byName('locations'),v=>{location=v;const prefs=data.settings[0];prefs.lastLocationId=v;persist('settings',prefs)}):null,
   a?button('Training fortsetzen',()=>openSession(a),'primary full'):next?button(next.restDay?'Ruhetag bestätigen':'Training starten',()=>take(next),'primary full'):button('Zum Bericht',()=>changeTab('Bericht'),'primary full')),
  healthHome(),h(plan.name+' · '+plan.revision),p('Soll-Start '+displayDate(plan.from)+' · Ist-Start '+(start?displayDate(start):'offen')),
  ...days.map(t=>{const state=t.session?.state||(t.actual?'done':next===t?'next':'open');
   return div('card day unit-'+state,div('row between',h(t.name),unitState(state)),p('Soll '+shortDate(t.due)+' · Ist '+shortDate(t.actual)+(t.due!==t.date?' · zuvor '+shortDate(t.date):'')),
   t.restDay?null:el('small',{},counts(t)),!t.actual&&!a&&next!==t?button(t.restDay?'Ruhetag eintragen':'Stattdessen starten',()=>take(t),'full'):null,
   t.actual&&t.restDay?button('Zurücknehmen',()=>undo(t),'link'):t.session?button('Öffnen',()=>openSession(t.session),'link'):!t.restDay&&!a?button('Auslassen',()=>take(t,true),'link'):null)}),
  button('Notizen & Regeneration  ›',()=>{selectedDay=M.day();changeTab('Zusatzinformationen')},'full')];
}
function retentionCard(prefs){
 const estimate=p('Speicherschätzung nicht verfügbar.');
 navigator.storage?.estimate?.().then(({usage,quota})=>{
  if(!quota)return;
  const low=usage/quota>.8||quota-usage<50e6;
  estimate.textContent=(low?'Wenig Speicher. Jetzt Backup exportieren. ':'')+'Website gesamt ca. '+(usage/1e6).toFixed(1)+' von '+Math.round(quota/1e6)+' MB';
  if(low)estimate.classList.add('error');
 }).catch(()=>{});
 const toggle=(label,k,initial)=>select(label,(prefs[k]??initial)?'on':'off',[['on','Ein'],['off','Aus']],v=>{prefs[k]=v==='on';persist('settings',prefs)},false);
 return card(h('Training'),toggle('Satzpause','timer',true),toggle('Pause nach jeder Seite','perSide',false),select('Ohne Coach-Vorgabe',String(prefs.pause||90),[60,90,120,180].map(n=>[String(n),n+' Sekunden']),v=>{prefs.pause=Number(v);persist('settings',prefs)},false),toggle('Kurzfeedback','feedback',true),h('Gesamte Historie'),p('Keine automatische Löschung. Frühere Bereinigungen können Lücken hinterlassen.'),estimate);
}
function pauseBar(s,patch){
 const clock=el('strong',{}),goal=el('span',{}),name=el('small',{}),track=el('progress',{max:100,value:0,'aria-label':'Fortschritt der Pause'});
 const bar=div('pausebar',div('pause-info',name,clock,goal,track),button('Beenden',()=>{M.stopRest(s);patch();tick()}));
 function tick(){
  const c=M.restState(s),n=M.healthSeconds(s.until);
  bar.hidden=(c?c.elapsed>c.max+300:!n)||s.state!=='active'||data.settings[0].timer===false;
  if(bar.hidden)return;
  if(!c){clock.textContent='Restpause · '+n+' s';track.hidden=true;return}
  track.hidden=false;
  const {min,max,phase,elapsed}=c;
  name.textContent=c.label;
  bar.dataset.phase=phase;
  clock.textContent=elapsed+' s · '+(phase==='early'?'Noch '+(min-elapsed)+' s':phase==='ready'?(min===max?'Ziel erreicht':'Im Zielbereich'):min===max?'Pause erreicht':'Über Zielbereich');
  goal.textContent=(c.standard?'Standard':'Vorgabe')+' · '+min+(min===max?'':'–'+max)+' s';
  track.value=Math.min(100,elapsed/max*100);
 }
 tick();if(s.state==='active')restTicker=setInterval(tick,500);return {bar,tick};
}
function feedback(s){
 if(data.settings[0].feedback===false)return;
 let values={},comment='';
 const options=(label,list)=>select(label,null,list.map(t=>[t,t]),v=>values[label]=v);
 const body=div('sheet-content',options('Energie',['Niedrig','Normal','Hoch']),options('Leistung',['Schwächer','Wie erwartet','Stärker']),options('Beschwerden',['Keine','Leicht','Deutlich']),note('Kommentar (optional)','',v=>comment=v));
 modal('Wie lief dein Training?',body,close=>body.append(button('Speichern',()=>{s.feedback=[...Object.entries(values).filter(([,v])=>v).map(([k,v])=>k+' '+v),comment].filter(Boolean).join(' · ');s.updated=M.now();persist('sessions',s);close();render()},'primary full'),button('Überspringen',()=>close(),'full')));
}
function register(x){
 const d=lookup('devices',x.deviceId);if(!d||d.locationId!==x.locationId)return null;
 const id=x.exerciseId+'@'+x.locationId,settings=d.adjustments?.[id]||{};
 return el('details',{},el('summary',{},Object.values(settings).filter(Boolean).join(' · ')||'Gerät einstellen'),...['Sitzhöhe','Lehne','Griff','Bewegungsbegrenzung','Gerätenotiz'].map(k=>input(k,settings[k],v=>{settings[k]=v;(d.adjustments??={})[id]=settings;persist('devices',d)})));
}
init();
