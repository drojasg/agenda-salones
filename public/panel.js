const COLORES=['#d2486a','#2f8f83','#e3a62a','#4a6fd1','#9b59b6','#e07a2f','#3c9d4a','#8a6d3b'];
const DIAS=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const DIASL=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const min=t=>{const[h,m]=String(t||'0:0').split(':').map(Number);return h*60+(m||0)};
const hhmm=m=>pad(Math.floor(m/60))+':'+pad(m%60);
const addD=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const lunes=d=>addD(d,-((d.getDay()+6)%7));
const nCitas=n=>n+(n===1?' cita':' citas');
const PX=1.3;

let cfg=null,salon={},zonas=[],citas={},vista='dia',dia='',editId=null;
try{if(localStorage.getItem('agenda.vista')==='semana')vista='semana'}catch(e){}

/* ---------- servidor ---------- */
async function api(metodo,ruta,cuerpo){
  let r;
  try{r=await fetch('/api'+ruta,{method:metodo,headers:cuerpo?{'Content-Type':'application/json'}:{},body:cuerpo?JSON.stringify(cuerpo):undefined})}
  catch(e){throw new Error('Sin conexión. Revisa tu internet.')}
  if(r.status===401){location.href='/';throw new Error('Tu sesión terminó.')}
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error||'Algo falló. Intenta de nuevo.');
  return d;
}
const MARGEN=35; // días que se cargan antes y después del día visible
let desde='',hasta='',vuelta=0;
const mapa=l=>Object.fromEntries(l.map(c=>[c.id,c]));
/** Trae las citas alrededor de una fecha y avisa si entraron reservas en línea nuevas. */
async function cargar(centro=dia,avisar=false){
  const n=++vuelta,a=iso(addD(parse(centro),-MARGEN)),b=iso(addD(parse(centro),MARGEN));
  const r=await api('GET',`/citas?desde=${a}&hasta=${b}`);
  if(n!==vuelta)return; // ya se pidió otra carga más nueva
  const nuevas=avisar?r.citas.filter(c=>c.origen==='linea'&&c.estado==='activa'&&!citas[c.id]&&c.fecha>=desde&&c.fecha<=hasta):[];
  citas=mapa(r.citas);desde=a;hasta=b;
  $('guardado').textContent='Todo guardado.';
  draw();
  if(nuevas.length)toast(nuevas.length===1?`Nueva reserva en línea: ${nuevas[0].cliente}, ${nuevas[0].fecha.split('-').reverse().slice(0,2).join('/')} ${nuevas[0].hora}`:`${nuevas.length} reservas nuevas en línea`);
}
const falloCarga=e=>{$('guardado').textContent=e.message};
/** Dibuja y, si la semana visible no está cargada, la trae. */
function ver(){
  const l=lunes(parse(dia));
  if(iso(l)<desde||iso(addD(l,6))>hasta){$('guardado').textContent='Cargando…';cargar().catch(falloCarga)}
  draw();
}
const pon=c=>{if(c.estado==='eliminada')delete citas[c.id];else citas[c.id]=c;draw()};
const guardaCita=async(id,c)=>pon(await api(id?'PUT':'POST','/citas'+(id?'/'+id:''),c));
const ponEstado=async(id,estado)=>pon(await api('PUT',`/citas/${id}/estado`,{estado}));

/** Hora actual en la zona del salón, aunque el teléfono esté en otra. */
function ahora(){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:cfg.zona,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
  return{fecha:`${p.year}-${p.month}-${p.day}`,min:Number(p.hour)*60+Number(p.minute)};
}

/* ---------- utilidades de datos ---------- */
const est=id=>cfg.estilistas.find(e=>e.id===id)||{nombre:'Sin asignar',color:'#888'};
const delDia=f=>Object.entries(citas).filter(([,c])=>c.fecha===f).sort((a,b)=>min(a[1].hora)-min(b[1].hora));
function choques(id,c){
  if(c.estado==='cancelada')return[];
  const a=min(c.hora),b=a+Number(c.dur);
  return Object.entries(citas).filter(([k,o])=>k!==id&&o.estado!=='cancelada'&&o.fecha===c.fecha&&o.estilista===c.estilista&&min(o.hora)<b&&min(o.hora)+Number(o.dur)>a);
}
function rango(){
  let a=min(cfg.abre),b=min(cfg.cierra);
  const dias=vista==='dia'?[dia]:[...Array(7)].map((_,i)=>iso(addD(lunes(parse(dia)),i)));
  for(const f of dias)for(const[,c]of delDia(f)){a=Math.min(a,min(c.hora));b=Math.max(b,min(c.hora)+Number(c.dur))}
  return[Math.floor(a/60)*60,Math.ceil(b/60)*60];
}

/* ---------- dibujo ---------- */
function bloque(id,c,extra){
  const e=est(c.estilista),ch=choques(id,c).length;
  const h=Number(c.dur)*PX,fin=hhmm(min(c.hora)+Number(c.dur));
  return `<div class="cita ${c.estado==='cancelada'?'cancelada':''} ${ch?'choque':''}" tabindex="0" role="button" data-id="${esc(id)}" style="--c:${esc(e.color)};top:${(min(c.hora)-R0)*PX}px;height:${Math.max(h-2,22)}px;${extra||''}" title="${esc(c.cliente)} · ${esc(c.servicio)} · ${esc(c.hora)}–${fin}${ch?' · se empalma con otra cita':''}">
    <b>${esc(c.cliente)}${c.origen==='linea'?' <span class="web" title="Reservó en línea">🌐</span>':''}</b>${h>34?`<span>${esc(c.servicio)}</span><br>`:''}${h>52?`<i>${esc(c.hora)}–${fin}${vista==='semana'?' · '+esc(e.nombre):''}</i>`:''}</div>`;
}
let R0=540;
function horasCol(r0,r1){
  let s='';for(let m=r0+60;m<r1;m+=60)s+=`<span style="top:${(m-r0)*PX}px">${hhmm(m)}</span>`;
  return `<div class="horas" style="height:${(r1-r0)*PX}px">${s}</div>`;
}
function lineaAhora(f,r0,r1){
  const n=ahora();if(n.fecha!==f)return'';const m=n.min;
  return m>r0&&m<r1?`<div class="ahora" style="top:${(m-r0)*PX}px"></div>`:'';
}
function draw(){
  const[r0,r1]=rango();R0=r0;
  const H=(r1-r0)*PX,hoy=ahora().fecha,cal=$('cal');
  cal.style.setProperty('--h',60*PX+'px');
  $('vDia').classList.toggle('on',vista==='dia');$('vSem').classList.toggle('on',vista==='semana');
  $('hoyIn').value=dia;
  const d=parse(dia);
  if(vista==='dia'){
    $('fecha').textContent=`${DIASL[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
    const ests=cfg.estilistas,abierto=cfg.dias.includes(d.getDay())&&!cfg.cierres.includes(dia);
    cal.style.gridTemplateColumns=`52px repeat(${Math.max(ests.length,1)},minmax(110px,1fr))`;
    cal.parentElement.style.minWidth='';cal.style.minWidth=(52+ests.length*110)+'px';
    const lista=delDia(dia);
    let h=`<div class="cab"><div></div>${ests.map(e=>`<div style="color:${esc(e.color)}">${esc(e.nombre)}<small>${nCitas(lista.filter(([,c])=>c.estilista===e.id&&c.estado!=='cancelada').length)}</small></div>`).join('')}</div>`;
    h+=horasCol(r0,r1);
    h+=ests.map(e=>`<div class="col ${abierto?'':'cerrado'}" data-f="${dia}" data-e="${esc(e.id)}" style="height:${H}px">${lineaAhora(dia,r0,r1)}${lista.filter(([,c])=>c.estilista===e.id).map(([id,c])=>bloque(id,c)).join('')}</div>`).join('');
    const sinEst=lista.filter(([,c])=>!ests.some(e=>e.id===c.estilista));
    if(sinEst.length)h+=`<div style="grid-column:1/-1;padding:10px">Citas con estilista que ya no existe: ${sinEst.map(([id,c])=>`<button type="button" data-id="${esc(id)}" class="cita-btn">${esc(c.hora)} ${esc(c.cliente)}</button>`).join(' ')}</div>`;
    cal.innerHTML=h;
    resumen(lista,`${abierto?'':'El salón cierra este día. '}`);
  }else{
    const l=lunes(d),dias=[...Array(7)].map((_,i)=>addD(l,i)).filter(x=>cfg.dias.includes(x.getDay())||delDia(iso(x)).length);
    const f=addD(l,6);
    $('fecha').textContent=`${l.getDate()} ${MESES[l.getMonth()].slice(0,3)} – ${f.getDate()} ${MESES[f.getMonth()].slice(0,3)}`;
    cal.style.gridTemplateColumns=`52px repeat(${dias.length},minmax(96px,1fr))`;cal.style.minWidth=(52+dias.length*96)+'px';
    const ests=cfg.estilistas,n=Math.max(ests.length,1);
    let h=`<div class="cab"><div></div>${dias.map(x=>{const fx=iso(x),k=delDia(fx).filter(([,c])=>c.estado!=='cancelada').length;return`<div class="${fx===hoy?'hoy':''}">${DIAS[x.getDay()]} ${x.getDate()}<small>${nCitas(k)}</small></div>`}).join('')}</div>`;
    h+=horasCol(r0,r1);
    h+=dias.map(x=>{const fx=iso(x);return`<div class="col" data-f="${fx}" style="height:${H}px">${lineaAhora(fx,r0,r1)}${delDia(fx).map(([id,c])=>{const i=Math.max(ests.findIndex(e=>e.id===c.estilista),0);return bloque(id,c,`left:calc(${i*100/n}% + 2px);right:auto;width:calc(${100/n}% - 4px);padding:3px 4px;`)}).join('')}</div>`}).join('');
    cal.innerHTML=h;
    resumen(dias.flatMap(x=>delDia(iso(x))),'Esta semana: ');
  }
  $('leyenda').innerHTML=cfg.estilistas.map(e=>`<span style="--c:${esc(e.color)}">${esc(e.nombre)}</span>`).join('')+'<span style="--c:var(--bad)">Borde rojo: se empalma con otra cita</span>';
}
function resumen(lista,pre){
  const act=lista.filter(([,c])=>c.estado!=='cancelada'),can=lista.length-act.length;
  const mins=act.reduce((s,[,c])=>s+Number(c.dur),0);
  $('resumen').textContent=`${pre}${act.length} ${act.length===1?'cita':'citas'}, ${Math.floor(mins/60)} h ${mins%60} min de trabajo${can?`, ${can} cancelada${can>1?'s':''}`:''}.`;
}

/* ---------- formulario de cita ---------- */
function llenaSelects(){
  $('fSer').innerHTML=cfg.servicios.map(s=>`<option value="${esc(s.n)}" data-m="${Number(s.m)}">${esc(s.n)} (${Number(s.m)} min)</option>`).join('')+'<option value="Otro" data-m="30">Otro</option>';
  $('fEst').innerHTML=cfg.estilistas.map(e=>`<option value="${esc(e.id)}">${esc(e.nombre)}</option>`).join('');
}
function abre(id,pre){
  if(!cfg.estilistas.length){toast('Primero agrega a tus estilistas.');abreAjustes();return}
  llenaSelects();editId=id;
  const c=id?citas[id]:Object.assign({cliente:'',tel:'',servicio:cfg.servicios[0]?.n||'Otro',estilista:cfg.estilistas[0]?.id||'',fecha:dia,hora:cfg.abre,dur:cfg.servicios[0]?.m||30,notas:''},pre||{});
  if(!c)return;
  $('dTit').textContent=id?'Editar cita':'Nueva cita';
  $('fCli').value=c.cliente;$('fTel').value=c.tel||'';
  if(![...$('fSer').options].some(o=>o.value===c.servicio)){const o=new Option(c.servicio,c.servicio);o.dataset.m=c.dur;$('fSer').add(o)}
  $('fSer').value=c.servicio;$('fEst').value=c.estilista;$('fFec').value=c.fecha;$('fHor').value=c.hora;$('fDur').value=c.dur;$('fNot').value=c.notas||'';
  const can=c.estado==='cancelada';
  $('dEst').hidden=!can;$('dBorrar').hidden=!id;$('dCancelar').hidden=!id;
  $('dCancelar').textContent=can?'Reactivar cita':'Cancelar cita';
  revisa();$('dlg').showModal();if(!id)$('fCli').focus();
}
function leeForm(){
  return{cliente:$('fCli').value.trim(),tel:$('fTel').value.trim(),servicio:$('fSer').value,estilista:$('fEst').value,fecha:$('fFec').value,hora:$('fHor').value,dur:Number($('fDur').value)||30,notas:$('fNot').value.trim(),estado:citas[editId]?.estado||'activa'};
}
function revisa(){
  const c=leeForm(),a=$('dAlerta'),msgs=[];
  if(c.fecha&&c.hora&&c.estilista){
    const ch=choques(editId,c);
    if(ch.length)msgs.push(`${est(c.estilista).nombre} ya tiene cita: ${ch.map(([,o])=>`${o.hora} ${o.cliente}`).join(', ')}.`);
    if(min(c.hora)<min(cfg.abre)||min(c.hora)+c.dur>min(cfg.cierra))msgs.push('Queda fuera del horario del salón.');
    if(c.fecha&&(!cfg.dias.includes(parse(c.fecha).getDay())||cfg.cierres.includes(c.fecha)))msgs.push('El salón no abre ese día.');
  }
  if(c.fecha&&(c.fecha<desde||c.fecha>hasta))msgs.push('No puedo ver aquí si se empalma: revisa ese día en la agenda.');
  a.textContent=msgs.join(' ');a.hidden=!msgs.length;
}
['fFec','fHor','fDur','fEst'].forEach(i=>$(i).addEventListener('input',revisa));
$('fSer').addEventListener('change',()=>{const o=$('fSer').selectedOptions[0];if(o)$('fDur').value=o.dataset.m;revisa()});
let enviando=false;
$('frm').addEventListener('submit',async ev=>{
  ev.preventDefault();if(enviando)return;
  const c=leeForm(),id=editId;if(!c.cliente){$('fCli').focus();return}
  enviando=true;
  try{await guardaCita(id,c);$('dlg').close();dia=c.fecha;ver();toast(id?'Cita actualizada':'Cita creada')}
  catch(e){toast(e.message)}
  finally{enviando=false}
});
$('dCerrar').addEventListener('click',()=>$('dlg').close());
$('dCancelar').addEventListener('click',async()=>{
  const id=editId,antes=citas[id].estado,estado=antes==='cancelada'?'activa':'cancelada';
  try{await ponEstado(id,estado);$('dlg').close();toast(estado==='cancelada'?'Cita cancelada':'Cita reactivada',()=>ponEstado(id,antes))}catch(e){toast(e.message)}
});
$('dBorrar').addEventListener('click',async()=>{
  const id=editId,antes=citas[id].estado,b=$('dBorrar');
  if(b.dataset.seguro!=='1'){b.dataset.seguro='1';b.textContent='¿Seguro? Toca otra vez';setTimeout(()=>{b.dataset.seguro='';b.textContent='Eliminar'},4000);return}
  b.dataset.seguro='';b.textContent='Eliminar';
  try{await ponEstado(id,'eliminada');$('dlg').close();toast('Cita eliminada',()=>ponEstado(id,antes))}catch(e){toast(e.message)}
});

/* ---------- clics en el calendario ---------- */
$('cal').addEventListener('click',ev=>{
  const b=ev.target.closest('[data-id]');if(b){abre(b.dataset.id);return}
  const col=ev.target.closest('.col');if(!col)return;
  const y=ev.clientY-col.getBoundingClientRect().top;
  const m=Math.round((R0+y/PX)/15)*15;
  abre(null,{fecha:col.dataset.f,hora:hhmm(Math.max(0,Math.min(m,23*60+45))),...(col.dataset.e?{estilista:col.dataset.e}:{})});
});
$('cal').addEventListener('keydown',ev=>{if((ev.key==='Enter'||ev.key===' ')&&ev.target.dataset.id){ev.preventDefault();abre(ev.target.dataset.id)}});

/* ---------- navegación ---------- */
const setVista=v=>{vista=v;try{localStorage.setItem('agenda.vista',v)}catch(e){}draw()};
$('vDia').addEventListener('click',()=>setVista('dia'));
$('vSem').addEventListener('click',()=>setVista('semana'));
$('ant').addEventListener('click',()=>{dia=iso(addD(parse(dia),vista==='dia'?-1:-7));ver()});
$('sig').addEventListener('click',()=>{dia=iso(addD(parse(dia),vista==='dia'?1:7));ver()});
$('hoy').addEventListener('click',()=>{dia=ahora().fecha;ver()});
$('hoyIn').addEventListener('change',()=>{if($('hoyIn').value){dia=$('hoyIn').value;ver()}});
$('nueva').addEventListener('click',()=>abre(null));
document.addEventListener('keydown',ev=>{
  if(ev.ctrlKey||ev.metaKey||ev.altKey||ev.target.closest('input,select,textarea,dialog'))return;
  if(ev.key==='ArrowLeft')$('ant').click();if(ev.key==='ArrowRight')$('sig').click();
  if(ev.key==='n'||ev.key==='N')abre(null);
});

/* ---------- búsqueda ---------- */
let hallados={},tB;
async function buscar(){
  const q=$('busca').value.trim(),r=$('res');
  if(q.length<2){r.innerHTML='';return}
  let l;try{l=(await api('GET','/citas/buscar?q='+encodeURIComponent(q))).citas}catch(e){toast(e.message);return}
  if(q!==$('busca').value.trim())return;
  hallados=mapa(l);
  r.innerHTML=l.length?l.map(c=>{const d=parse(c.fecha);return`<button type="button" data-id="${esc(c.id)}"><b>${esc(c.cliente)}</b> ${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()].slice(0,3)} ${esc(c.hora)} · ${esc(c.servicio)} · ${esc(est(c.estilista).nombre)}${c.estado==='cancelada'?' · cancelada':''}</button>`}).join(''):'<span class="aviso">Sin resultados.</span>';
}
$('busca').addEventListener('input',()=>{clearTimeout(tB);tB=setTimeout(buscar,250)});
$('res').addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-id]');if(!b)return;
  dia=hallados[b.dataset.id].fecha;
  try{await cargar()}catch(e){toast(e.message);return}
  if(citas[b.dataset.id])abre(b.dataset.id);else toast('Esa cita ya no existe.');
});

/* ---------- ajustes ---------- */
let borrador=null;
const casilla=(attrs,marcada,txt)=>`<label class="casilla"><input type="checkbox" ${attrs} ${marcada?'checked':''}> ${esc(txt)}</label>`;
const nuevoId=p=>p+Date.now().toString(36)+Math.floor(Math.random()*1296).toString(36);
const DS=[1,2,3,4,5,6,0];
function pintaAjustes(){
  const b=borrador,abiertos=new Set([...document.querySelectorAll('#aEst details[open]')].map(d=>d.dataset.de));
  $('aEst').innerHTML=b.estilistas.map((e,i)=>`<div class="fila e"><input data-i="${i}" data-k="nombre" value="${esc(e.nombre)}" placeholder="Nombre" aria-label="Nombre" maxlength="60" required><input type="color" data-i="${i}" data-k="color" value="${esc(e.color)}" aria-label="Color" style="padding:2px"><button type="button" data-q="est" data-i="${i}" aria-label="Quitar">✕</button></div>
    <details class="per" data-de="${esc(e.id)}" ${abiertos.has(e.id)?'open':''}><summary>Días y servicios de ${esc(e.nombre||'este estilista')}</summary><div>
      <div class="casillas">${DS.map(d=>casilla(`data-ed="${i}" value="${d}"`,!e.dias||e.dias.includes(d),DIAS[d])).join('')}</div>
      <div class="casillas">${b.servicios.map(s=>casilla(`data-es="${i}" value="${esc(s.id)}"`,!e.servicios||e.servicios.includes(s.id),s.n)).join('')}</div>
    </div></details>`).join('');
  $('aSer').innerHTML=b.servicios.map((s,i)=>`<div class="fila"><input data-s="${i}" data-k="n" value="${esc(s.n)}" placeholder="Servicio" aria-label="Servicio" maxlength="80" required><input type="number" min="5" max="720" data-s="${i}" data-k="m" value="${Number(s.m)}" aria-label="Minutos" required><input type="number" min="0" step="1" data-s="${i}" data-k="precio" value="${s.precio??''}" placeholder="$" aria-label="Precio en pesos"><button type="button" data-q="ser" data-i="${i}" aria-label="Quitar">✕</button></div>`).join('');
  $('aCie').innerHTML=b.cierres.map((f,i)=>`<button type="button" data-q="cie" data-i="${i}" aria-label="Quitar ${f}">${f.split('-').reverse().join('/')} ✕</button>`).join('');
}
function abreAjustes(){
  const b=borrador=structuredClone(cfg);b.nombre=salon.nombre;
  for(const[i,k]of CAMPOS)$(i).value=b[k];
  $('aZona').innerHTML=zonas.map(z=>`<option value="${esc(z)}">${esc(z.split('/')[1].replaceAll('_',' '))}</option>`).join('');$('aZona').value=b.zona;
  $('aLinea').checked=b.enLinea;
  $('aDias').innerHTML=DS.map(d=>casilla(`data-d="${d}"`,b.dias.includes(d),DIAS[d])).join('');
  $('aErr').hidden=true;pintaAjustes();$('dlgA').showModal();
}
const CAMPOS=[['aNom','nombre'],['aTel','telefono'],['aDir','direccion'],['aAbre','abre'],['aCierra','cierra'],['aAnt','anticipa'],['aMax','maxDias']];
$('ajustes').addEventListener('click',abreAjustes);
$('frmA').addEventListener('input',ev=>{
  const t=ev.target,b=borrador,c=CAMPOS.find(([i])=>i===t.id);
  const marcadas=(sel,todas)=>{const v=[...document.querySelectorAll(sel)].filter(x=>x.checked).map(x=>x.value);return v.length===todas?null:v};
  if(c)b[c[1]]=t.type==='number'?Number(t.value):t.value;
  else if(t.id==='aZona')b.zona=t.value;
  else if(t.id==='aLinea')b.enLinea=t.checked;
  else if(t.dataset.d!=null){const d=Number(t.dataset.d);b.dias=t.checked?[...b.dias,d]:b.dias.filter(x=>x!==d)}
  else if(t.dataset.ed!=null)b.estilistas[t.dataset.ed].dias=marcadas(`[data-ed="${t.dataset.ed}"]`,7)?.map(Number)??null;
  else if(t.dataset.es!=null)b.estilistas[t.dataset.es].servicios=marcadas(`[data-es="${t.dataset.es}"]`,b.servicios.length);
  else if(t.dataset.i!=null&&t.dataset.k)b.estilistas[t.dataset.i][t.dataset.k]=t.value;
  else if(t.dataset.s!=null)b.servicios[t.dataset.s][t.dataset.k]=t.dataset.k==='n'?t.value:t.value===''?null:Number(t.value);
});
$('frmA').addEventListener('click',ev=>{
  const q=ev.target.closest('[data-q]');if(!q)return;
  borrador[{est:'estilistas',ser:'servicios',cie:'cierres'}[q.dataset.q]].splice(q.dataset.i,1);pintaAjustes();
});
$('aCieMas').addEventListener('click',()=>{const f=$('aCieF').value;if(!f)return;borrador.cierres=[...new Set([...borrador.cierres,f])].sort();$('aCieF').value='';pintaAjustes()});
$('aEstMas').addEventListener('click',()=>{borrador.estilistas.push({id:nuevoId('e'),nombre:'',color:COLORES[borrador.estilistas.length%COLORES.length],dias:null,servicios:null});pintaAjustes();$('aEst').querySelector('.fila:last-of-type input,[data-i="'+(borrador.estilistas.length-1)+'"]').focus()});
$('aSerMas').addEventListener('click',()=>{borrador.servicios.push({id:nuevoId('s'),n:'',m:30,precio:null});pintaAjustes();$('aSer').querySelector('[data-s="'+(borrador.servicios.length-1)+'"]').focus()});
$('aCerrar').addEventListener('click',()=>$('dlgA').close());
$('frmA').addEventListener('submit',async ev=>{
  ev.preventDefault();
  const{nombre,...config}=borrador;
  try{const r=await api('PUT','/salon',{nombre,config});salon.nombre=r.nombre;cfg=r.config;$('dlgA').close();pintaSalon();draw();toast('Ajustes guardados')}
  catch(e){$('aErr').textContent=e.message;$('aErr').hidden=false}
});
$('cClave').addEventListener('click',async()=>{
  try{await api('POST','/clave',{actual:$('cAct').value,nueva:$('cNue').value});$('cAct').value=$('cNue').value='';$('aErr').hidden=true;$('dlgA').close();toast('Contraseña cambiada')}
  catch(e){$('aErr').textContent=e.message;$('aErr').hidden=false}
});
$('salir').addEventListener('click',async()=>{try{await api('POST','/salir',{});location.href='/'}catch(e){toast(e.message)}});

/* ---------- encabezado y enlace de reservas ---------- */
function pintaSalon(){
  $('nombre').textContent=salon.nombre;document.title='Agenda · '+salon.nombre;
  const u=location.origin+'/s/'+salon.slug,lista=cfg.enLinea&&cfg.estilistas.length&&cfg.servicios.length;
  $('url').href=u;$('url').textContent=u.replace(/^https?:\/\//,'');
  $('enlace').hidden=!lista;$('pasos').hidden=!!lista;
  $('pasosTxt').textContent=cfg.estilistas.length?'Las reservas en línea están apagadas. Revisa servicios y horario, y enciéndelas en Ajustes cuando quieras recibir citas de tus clientes.':'Para empezar, agrega a tus estilistas y revisa los servicios y el horario.';
}
$('copiar').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('url').href);toast('Enlace copiado')}catch(e){toast('Mantén presionado el enlace para copiarlo.')}});
$('pasosBtn').addEventListener('click',abreAjustes);

/* ---------- aviso ---------- */
let tT;
function toast(msg,deshacer){
  $('tTxt').textContent=msg;const b=$('tDeshacer');b.hidden=!deshacer;b.onclick=deshacer?async()=>{await deshacer();$('toast').style.display='none'}:null;
  $('toast').style.display='flex';clearTimeout(tT);tT=setTimeout(()=>$('toast').style.display='none',deshacer?7000:3500);
}

/* ---------- arranque ---------- */
setInterval(()=>{if(cfg&&!document.hidden&&!document.querySelector('dialog[open]'))cargar(dia,true).catch(falloCarga)},20000);
(async()=>{
  try{
    const r=await api('GET','/salon');
    salon={nombre:r.nombre,slug:r.slug};cfg=r.config;zonas=r.zonas;dia=ahora().fecha;
    pintaSalon();await cargar();
    document.querySelectorAll('[data-espera]').forEach(b=>b.disabled=false);
  }catch(e){$('resumen').textContent=e.message;$('guardado').textContent='Recarga la página para intentar de nuevo.'}
})();
