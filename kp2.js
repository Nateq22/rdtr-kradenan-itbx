'use strict';
const $=s=>document.getElementById(s), fmt=n=>Number(n).toLocaleString('id-ID',{maximumFractionDigits:2}), esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const cats=['I','T','B','TB','X','PV'], colors={I:'#1c995d',T:'#e7ab37',B:'#6196e3',TB:'#aa7fca',X:'#d36b73',PV:'#8c999e'};
const pages={map:['WebGIS Rencana Tata Ruang & ITBX','Jelajahi pola ruang, struktur ruang, dan batas wilayah; pilih subzona untuk evaluasi ketentuan kegiatan.'],matrix:['Matriks ITBX Keseluruhan','Telusuri seluruh 38.975 pasangan kegiatan dan subzona, lalu ajukan perubahan.'],compare:['Perbandingan Subzona','Periksa ketentuan satu kegiatan pada seluruh wilayah perencanaan.'],summary:['Rekap & Statistik','Pantau komposisi ketentuan dan luas rencana pola ruang.'],catalog:['Katalog Ketentuan ITBX','Pahami arti setiap kode I, T, B dan X sebelum melakukan evaluasi.'],history:['Riwayat Revisi','Telusuri usulan perubahan beserta identitas peserta dan dasar pertimbangannya.'],settings:['Monitoring Host','Kelola sesi, pantau peserta, dan putuskan usulan revisi.']};
let data,mapData,features=[],zone=6,feature=null,activity=null,activePage='map',zonePage=0,matrixPage=0,compareRow=0,editTarget=null,master=null,conn=null;
const load=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
let remoteHistory=[],history=[],profile=null;
const datasetKey='kp2-unused',archivedHistory=[],pending=()=>[],key=(r,z)=>data.rows[r].id+'|'+data.zones[z].code;
const ENDPOINT='https://script.google.com/macros/s/AKfycbz6XJk0EOpZtOE-D8b79yOvdblGzVPnyST8Qwj-3zNPZquoSBssWKeT4zBpcqKXxLP02A/exec';
let people=[],sessionOpen=false,matrixVersion='',polling=false,refreshTimer=null,submitBusy=false,decisionBusy=false;
const statuses={pending:'Menunggu verifikasi',approved:'Disetujui',rejected:'Ditolak',conflict:'Konflik master',applying:'Perlu verifikasi'};
const timeText=v=>v?new Date(v).toLocaleString('id-ID'):'—';
const getCat=v=>{v=String(v||'').trim().toUpperCase();if(v==='I'||v==='X')return v;let t=/(^|,\s*)T[1-5](?=,|$)/.test(v), b=/(^|,\s*)B(?:1[01]|[1-9])(?=,|$)/.test(v);return t&&b?'TB':t?'T':b?'B':'PV'};
const valid=v=>/^(I|X|PV|(?:T[1-5]|B(?:1[01]|[1-9]))(?:,(?:T[1-5]|B(?:1[01]|[1-9])))*)$/.test(v);
let overlay=new Map(), edited=new Set();
function rebuild(){overlay=new Map();edited=new Set();if(master)for(let r=0;r<data.rows.length;r++)for(let z=0;z<data.zones.length;z++){const v=master[r][z];if(v!==data.rows[r].v[z]){overlay.set(key(r,z),v);edited.add(key(r,z));}}}
function value(r,z){return overlay.get(key(r,z))??data.rows[r].v[z]}
function counts(z){let c=Object.fromEntries(cats.map(k=>[k,0]));for(let r=0;r<data.rows.length;r++)c[getCat(value(r,z))]++;return c}
function toast(message){$('toast').textContent=message;$('toast').classList.remove('hidden');clearTimeout(toast.t);toast.t=setTimeout(()=>$('toast').classList.add('hidden'),4700)}
function saveHistory(){try{localStorage.setItem(datasetKey,JSON.stringify(history));return true}catch(e){toast('Penyimpanan lokal gagal. Unduh riwayat sebelum menutup halaman.');return false}}
function csv(name,rows){const q=v=>{let s=String(v??'');if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};const a=document.createElement('a');const u=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
function exportMatrix(){csv('Matriks_ITBX_WP_Kradenan.csv',[['No','KBLI','Kegiatan',...data.zones.map(z=>z.code)],...data.rows.map((r,i)=>[r.id,r.kbli,r.name,...data.zones.map((z,j)=>value(i,j))])])}
function badge(r,z){let v=value(r,z);return '<button class="pill '+getCat(v).toLowerCase()+(edited.has(key(r,z))?' edited':'')+'" data-edit="'+r+','+z+'" title="Evaluasi '+esc(v)+'">'+esc(v||'—')+'</button>'}
function searchMatch(r,q){return (r.kbli+' '+r.name+' '+r.id).toLocaleLowerCase().includes(q.trim().toLocaleLowerCase())}
function paginate(el,total,page,limit,onClick){let max=Math.max(1,Math.ceil(total/limit));page=Math.min(page,max-1);$(el).innerHTML='<span>'+fmt(total)+' kegiatan • '+(page+1)+' / '+max+'</span><div><button data-p="-1" '+(page===0?'disabled':'')+'>‹ Sebelumnya</button> <button data-p="1" '+(page>=max-1?'disabled':'')+'>Berikutnya ›</button></div>';$(el).querySelectorAll('button').forEach(b=>b.onclick=()=>onClick(page+Number(b.dataset.p)));return page}
function top(){let cards=[['◫','Luas WP',fmt(data.stats.area)+' ha'],['▧','Subzona',data.zones.length],['▤','Kegiatan KBLI',fmt(data.rows.length)],['◷','Usulan revisi',fmt(remoteHistory.length)]];$('stats').innerHTML=cards.map(([i,l,v])=>'<div class="stat"><div class="stat-icon">'+i+'</div><div><strong>'+v+'</strong><small>'+l+'</small></div></div>').join('');$('navCount').textContent=remoteHistory.filter(h=>h.status==='pending').length}
function showPage(name){if(name==='settings'&&conn?.role!=='host')return;window.scrollTo(0,0);activePage=name;document.querySelectorAll('.page').forEach(x=>x.classList.add('hidden'));$(name+'Page').classList.remove('hidden');document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.page===name));$('crumb').textContent='RUANG KERJA / '+pages[name][0].toUpperCase();$('pageTitle').textContent=pages[name][0];$('pageSub').textContent=pages[name][1];$('stats').classList.toggle('hidden',!['map','summary','matrix'].includes(name));renderActive()}
function renderActive(){top();renderConnection();if(activePage==='map'){renderZone();requestAnimationFrame(()=>sizeCanvas())}else if(activePage==='matrix')renderMatrix();else if(activePage==='compare')renderCompare();else if(activePage==='summary')renderSummary();else if(activePage==='catalog')renderCatalog();else if(activePage==='history')renderHistory();else renderHost()}
function selectZone(z,f=null){zone=Number(z);feature=f;zonePage=0;$('zoneSelect').value=zone;renderZone();drawMap()}
function renderLegend(){let mode=$('mapMode').value;document.querySelector('.map-card .panel-head h3').textContent=mode==='structure'?'Rencana struktur ruang':mode==='activity'?'Simulasi kegiatan ITBX':'Rencana pola ruang';document.querySelector('.legend-head b').textContent=mode==='structure'?'Legenda struktur ruang':mode==='activity'?'Legenda status ITBX':'Legenda subzona';if(mode==='structure'){$('legendCount').textContent='Struktur ruang';$('legend').innerHTML=structurePaths.filter(c=>structureEnabled(c)).map(c=>'<div class="legend-item"><span class="struct-symbol" style="--symbol:'+c.style[0]+'">'+(c.kind==='point'?'●':'━')+'</span>'+esc(c.name)+'</div>').join('');return}if(mode==='activity'&&activity!==null){$('legendCount').textContent='Status kegiatan';$('legend').innerHTML=cats.map(c=>'<div class="legend-item"><span class="swatch" style="background:'+colors[c]+'"></span>'+c+' — '+({I:'Diizinkan',T:'Terbatas',B:'Bersyarat',TB:'T+B',X:'Tidak diizinkan',PV:'Validasi'}[c])+'</div>').join('')}else{$('legendCount').textContent='25 subzona';$('legend').innerHTML=data.zones.map((z,i)=>'<button class="legend-item '+(i===zone?'active':'')+'" data-zone="'+i+'"><span class="swatch" style="background:'+z.color+'"></span><b>'+z.code+'</b> '+esc(z.name)+'</button>').join('')}}
function renderZone(){let z=data.zones[zone],c=counts(zone);$('zoneInfo').innerHTML='<span class="swatch" style="background:'+z.color+'"></span><div><b>'+esc(z.code+' · '+z.name)+'</b><small>'+z.group+' • '+fmt(z.area)+' ha • '+fmt(z.count)+' poligon</small></div>';$('zoneSelect').value=zone;$('zoneCounts').innerHTML=cats.map(k=>'<div class="'+k.toLowerCase()+'"><span>'+k+'</span><strong>'+fmt(c[k])+'</strong></div>').join('');let statsEl=$('conditionCounts');if(statsEl){let count={};for(let r=0;r<data.rows.length;r++)for(let k of value(r,zone).split(',')){k=k.trim();if(/^[TB]\d+$/.test(k))count[k]=(count[k]||0)+1}statsEl.innerHTML=Object.keys(data.legend).filter(k=>count[k]).map(k=>'<span title="'+esc(data.legend[k])+'">'+k+' · '+fmt(count[k])+'</span>').join('')}$('featureInfo').classList.toggle('hidden',feature===null);if(feature!==null){let f=features[feature];$('featureInfo').textContent='Poligon terpilih · SWP '+(f.swp||'–')+' · Blok '+(f.block||'–')+' · Desa '+(layers?.villageByFeature[feature]||'–')+' · Luas poligon (SHP) '+fmt(f.area)+' ha'}let q=$('mapSearch').value,status=$('mapFilter').value,ids=data.rows.map((r,i)=>i).filter(i=>searchMatch(data.rows[i],q)&&(!status||getCat(value(i,zone))===status));zonePage=paginate('zonePaging',ids.length,zonePage,18,p=>{zonePage=p;renderZone()});$('zoneRows').innerHTML=ids.slice(zonePage*18,(zonePage+1)*18).map(i=>'<tr><td><span class="kbli-num">'+esc(data.rows[i].kbli)+'</span><div class="activity-name" data-activity="'+i+'" title="Tampilkan status kegiatan di peta">'+esc(data.rows[i].name)+'</div></td><td>'+badge(i,zone)+'</td><td><button class="edit-icon" data-edit="'+i+','+zone+'" aria-label="Ubah">✎</button></td></tr>').join('')||'<tr><td colspan="3" class="empty">Tidak ada kegiatan yang cocok.</td></tr>';$('selectedActivity').classList.toggle('hidden',activity===null);if(activity!==null)$('selectedActivity').innerHTML='<span><b>'+esc(data.rows[activity].kbli)+'</b> '+esc(data.rows[activity].name)+'</span><button id="clearActivity">Hapus</button>';renderLegend();if($('clearActivity'))$('clearActivity').onclick=()=>{activity=null;$('mapMode').value='zone';renderZone();drawMap()}}
function renderMatrix(){let q=$('matrixSearch').value,g=$('matrixGroup').value,only=$('matrixStatus').value,cols=data.zones.map((z,j)=>j).filter(j=>!g||data.zones[j].group===g),ids=data.rows.map((r,i)=>i).filter(i=>searchMatch(data.rows[i],q)&&(!only||cols.some(j=>edited.has(key(i,j)))));matrixPage=paginate('matrixPaging',ids.length,matrixPage,45,p=>{matrixPage=p;renderMatrix()});$('matrixTable').innerHTML='<thead><tr><th>KBLI / Jenis kegiatan</th>'+cols.map(j=>'<th style="border-top:4px solid '+data.zones[j].color+'">'+data.zones[j].code+'<small>'+esc(data.zones[j].name)+'</small></th>').join('')+'</tr></thead><tbody>'+ids.slice(matrixPage*45,(matrixPage+1)*45).map(i=>'<tr><td><span class="kbli-num">'+esc(data.rows[i].kbli)+' · '+esc(data.rows[i].id)+'</span>'+esc(data.rows[i].name)+'</td>'+cols.map(j=>'<td>'+badge(i,j)+'</td>').join('')+'</tr>').join('')+'</tbody>';if(!ids.length)$('matrixTable').innerHTML+='<tbody><tr><td colspan="'+(cols.length+1)+'" class="empty">Tidak ada hasil.</td></tr></tbody>'}
function compareOptions(){let q=$('compareSearch').value,ids=data.rows.map((r,i)=>i).filter(i=>searchMatch(data.rows[i],q));if(!ids.includes(compareRow))compareRow=ids[0]??null;$('compareSelect').innerHTML=ids.map(i=>'<option value="'+i+'">'+esc(data.rows[i].kbli+' — '+data.rows[i].name)+'</option>').join('');if(compareRow!==null)$('compareSelect').value=compareRow;renderCompare()}
function renderCompare(){if(compareRow===null){$('compareGrid').innerHTML='<p class="empty">Tidak ada kegiatan sesuai pencarian.</p>';return}$('compareGrid').innerHTML=data.zones.map((z,j)=>'<div class="compare-card"><div class="row"><span class="swatch" style="background:'+z.color+'"></span><b>'+esc(z.code+' · '+z.name)+'</b></div><small>'+z.group+' • '+fmt(z.area)+' ha</small>'+badge(compareRow,j)+'<button data-open-map="'+j+'">Lihat pada peta</button></div>').join('')}
function renderSummary(){$('summaryBody').innerHTML=data.zones.map((z,j)=>{let c=counts(j);return '<tr><td><span class="swatch" style="background:'+z.color+'"></span> <b>'+z.code+'</b> '+esc(z.name)+'</td><td>'+fmt(z.area)+'</td><td><div class="bar">'+cats.map(k=>'<span title="'+k+': '+c[k]+'" style="width:'+100*c[k]/data.rows.length+'%;background:'+colors[k]+'"></span>').join('')+'</div></td>'+cats.map(k=>'<td>'+fmt(c[k])+'</td>').join('')+'</tr>'}).join('')}
function renderCatalog(){$('catalog').innerHTML=Object.entries(data.legend).concat([['PV','Perlu validasi; nilai sumber tidak baku/belum dikonfirmasi.']]).map(([k,v])=>'<div class="catalog-item"><span class="pill '+getCat(k).toLowerCase()+'">'+esc(k)+'</span><p>'+esc(v)+'</p>'+(data.legendDetails?.[k]?'<details><summary>Penjelasan operasional</summary><p>'+esc(data.legendDetails[k].description)+'</p><p style="white-space:pre-line">'+esc(data.legendDetails[k].operations)+'</p></details>':'')+'</div>').join('')}
function allHistory(){let m=new Map(archivedHistory.map(h=>[h.uid,h]));for(let h of remoteHistory)m.set(h.uid,h);for(let h of history)m.set(h.uid,h);return [...m.values()].sort((a,b)=>String(b.time).localeCompare(String(a.time)))}
function renderHistory(){let q=$('historySearch').value.trim().toLowerCase(),list=allHistory().filter(h=>[h.name,h.org,h.role,h.kbli,h.zone,h.reason,h.activity].join(' ').toLowerCase().includes(q));$('historyCount').textContent=fmt(list.length)+' usulan';$('historyRows').innerHTML=list.map(h=>'<tr><td>'+esc(new Date(h.time).toLocaleString('id-ID'))+'<br><b>'+esc(h.name)+'</b><br><small>'+esc(h.role+' · '+h.org)+'</small></td><td><b>'+esc(h.kbli+' / '+h.zone)+'</b><br>'+esc(h.activity)+'</td><td><span class="pill '+getCat(h.before).toLowerCase()+'">'+esc(h.before)+'</span></td><td><span class="pill '+getCat(h.after).toLowerCase()+'">'+esc(h.after)+'</span></td><td>'+esc(h.reason)+(h.note?'<br><small>Catatan host: '+esc(h.note)+'</small>':'')+'</td><td>'+esc(statuses[h.status]||h.status)+'</td></tr>').join('')||'<tr><td colspan="6" class="empty">Belum ada usulan perubahan. Klik sel ITBX untuk memulai evaluasi.</td></tr>'}
function describe(v){return v.split(',').map(s=>s.trim()).map(k=>data.legend[k]||'Perlu validasi / kode sumber nonbaku').join(' • ')}
const codeHeadings={T1:'Skala UMK',T2:'Batas luas / jumlah kegiatan',T3:'Penangkaran hewan',T4:'Waktu operasional',T5:'Pertanian urban farming',B1:'Perbaikan infrastruktur',B2:'Area resapan air',B3:'Perlindungan fungsi lindung',B4:'Bangunan tidak permanen',B5:'Akses jalan lokal',B6:'Perlindungan lahan pertanian',B7:'Pengelolaan limbah & sampah',B8:'Pengendalian kebisingan & bau',B9:'Kebutuhan air mandiri',B10:'Perlindungan tegangan listrik',B11:'Rekomendasi instansi berwenang'};
function openEdit(r,z){
 if(!conn){toast('Masuk terlebih dahulu.');return}if(conn.role!=='host'&&!sessionOpen){toast('Sesi pengisian ditutup oleh host.');return}
 editTarget={r,z,before:value(r,z),uid:crypto.randomUUID()};let v=value(r,z),rdata=data.rows[r],zdata=data.zones[z];
 $('editInfo').innerHTML='<b>'+esc(rdata.kbli+' · '+rdata.name)+'</b><br>'+esc(zdata.code+' · '+zdata.name)+'<br>Ketentuan saat ini: <b>'+esc(v)+'</b><br><small>'+esc(describe(v))+'</small>';
 $('editType').value=['I','X','PV'].includes(v)?v:['T','B','TB'].includes(getCat(v))?'custom':'PV';
 $('codeChoices').innerHTML=['T','B'].map(group=>'<section class="code-group"><h3>'+(group==='T'?'Pembatasan (T)':'Persyaratan (B)')+' <small>· dapat lebih dari satu</small></h3><div class="code-options">'+Object.keys(data.legend).filter(k=>k.startsWith(group)).map(k=>'<label class="code-card"><input type="checkbox" value="'+esc(k)+'" '+(v.split(',').map(s=>s.trim()).includes(k)?'checked':'')+'><div><b><span class="pill '+group.toLowerCase()+'">'+esc(k)+'</span> '+esc(codeHeadings[k]||k)+'</b><small>'+esc(data.legend[k])+'</small></div></label>').join('')+'</div></section>').join('');
 $('editReason').value='';updateEdit();$('editDialog').showModal()
}
function newValue(){return $('editType').value==='custom'?[...$('codeChoices').querySelectorAll('input:checked')].map(e=>e.value).join(','):$('editType').value}
function updateEdit(){
 const type=$('editType').value;document.querySelectorAll('[name=itbxType]').forEach(i=>i.checked=i.value===type);
 $('codeChoices').classList.toggle('inactive-codes',type!=='custom');
 let v=newValue();$('editPreview').textContent=v?'Ketentuan baru: '+v+' — '+describe(v):'Pilih minimal satu kode T/B.';
 $('editDialog').querySelector('button[type=submit]').disabled=!valid(v)
}
document.querySelectorAll('[name=itbxType]').forEach(i=>i.onchange=()=>{$('editType').value=i.value;updateEdit()});
$('editForm').onsubmit=async e=>{
 e.preventDefault();if(submitBusy||!conn)return;let {r,z,before,uid}=editTarget,v=newValue(),reason=$('editReason').value.trim();if(!valid(v)||!reason){toast('Pilih kode yang valid dan isi alasan.');return}if(v===before){toast('Tidak ada perubahan nilai.');return}
 const item={uid,id:data.rows[r].id,kbli:data.rows[r].kbli,zone:data.zones[z].code,before,after:v,reason};
 submitBusy=true;const btn=$('editForm').querySelector('button[type=submit]');btn.disabled=true;
 try{const res=await callMaster(conn,{action:'submit',change:item});remoteHistory=[res.item,...remoteHistory.filter(h=>h.uid!==uid)];$('editDialog').close();renderActive();toast('Usulan dikirim. Master belum berubah.');}
 catch(err){toast('Usulan belum terverifikasi: '+err.message+'. Coba kirim kembali.');}
 finally{submitBusy=false;btn.disabled=false}
};
$('editClose').onclick=$('cancelEdit').onclick=()=>$('editDialog').close();$('editType').onchange=updateEdit;$('codeChoices').onchange=e=>{if(e.target.checked)$('editType').value='custom';updateEdit()};
// Vector map: real geographic polygons with separate paths, bounding boxes and even-odd holes.
let transform={s:1,x:0,y:0},canvas=$('mapCanvas'),ctx=canvas.getContext('2d'),vw=0,vh=0,dpr=1,raf=0,drag=null;
function buildFeatures(){features=mapData.features.map(([z,swp,block,area,rings])=>{const path=new Path2D();let b=[Infinity,Infinity,-Infinity,-Infinity];for(const ring of rings){ring.forEach(([x,y],i)=>{x*=.992; if(!i)path.moveTo(x,y);else path.lineTo(x,y);b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y)});path.closePath()}return {z,swp,block,area,path,b}})}
function boundsFor(filter){let b=[Infinity,Infinity,-Infinity,-Infinity];for(let i=0;i<features.length;i++){let f=features[i];if(filter(f,i)){b[0]=Math.min(b[0],f.b[0]);b[1]=Math.min(b[1],f.b[1]);b[2]=Math.max(b[2],f.b[2]);b[3]=Math.max(b[3],f.b[3])}}return b}
function fit(b){if(!b.every(Number.isFinite))return;let s=Math.min((vw-52)/Math.max(1,b[2]-b[0]),(vh-52)/Math.max(1,b[3]-b[1]));transform={s,x:(vw-(b[2]+b[0])*s)/2,y:(vh-(b[3]+b[1])*s)/2};drawMap()}
function sizeCanvas(){if(!mapData||activePage!=='map'||$('app').classList.contains('hidden'))return;let rect=canvas.getBoundingClientRect(),w=rect.width,h=rect.height;if(!w||!h)return; if(Math.abs(w-vw)<1&&Math.abs(h-vh)<1){drawMap();return}vw=w;vh=h;dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);fit([0,0,mapData.width*.992,mapData.height])}
function drawMap(){
 if(!mapData||!layers||!vw||raf)return;raf=requestAnimationFrame(()=>{
 raf=0;const {s,x,y}=transform;drawBase();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,vw,vh);
 if($('baseMap').value==='plain'){ctx.fillStyle='#e8eef0';ctx.fillRect(0,0,vw,vh)}
 ctx.setTransform(dpr*s,0,0,dpr*s,dpr*x,dpr*y);let mode=$('mapMode').value,vals=mode==='activity'&&activity!==null?data.zones.map((z,i)=>getCat(value(activity,i))):null;
 let minx=-x/s,miny=-y/s,maxx=(vw-x)/s,maxy=(vh-y)/s;
 if($('showZones').checked){ctx.lineWidth=.55/s;ctx.globalAlpha=Number($('zoneOpacity').value)/100;
 for(let i=0;i<features.length;i++){let f=features[i];if(!filtered(f,i)||f.b[2]<minx||f.b[0]>maxx||f.b[3]<miny||f.b[1]>maxy)continue;ctx.fillStyle=vals?colors[vals[f.z]]:data.zones[f.z].color;ctx.fill(f.path,'evenodd');if($('showOutlines').checked){ctx.strokeStyle='#76574670';ctx.stroke(f.path)}}
 ctx.globalAlpha=1;
 if(feature!==null&&features[feature]&&filtered(features[feature],feature)){ctx.strokeStyle='#071e2c';ctx.lineWidth=3/s;ctx.stroke(features[feature].path)}
 }
 ctx.globalAlpha=1;drawBoundaries();drawStructure();drawBoundaryLabels();
 if($('showZoneLabels').checked&&$('showZones').checked){ctx.save();ctx.setTransform(dpr,0,0,dpr,0,0);let occupied=new Set();for(let i=0;i<features.length;i++){let f=features[i];if(!filtered(f,i)||f.area<.25)continue;let px=(f.b[0]+f.b[2])/2*s+x,py=(f.b[1]+f.b[3])/2*s+y,area=(f.b[2]-f.b[0])*(f.b[3]-f.b[1])*s*s;if(area<230||px<25||px>vw-25||py<25||py>vh-25)continue;let key=Math.floor(px/55)+'|'+Math.floor(py/33);if(occupied.has(key))continue;occupied.add(key);labelAt(px,py,data.zones[f.z].code,'#24353a',10)}ctx.restore()}
 const metersPerPixel=.11132/s;let distance=[10,20,50,100,200,500,1000,2000,5000,10000].reduce((a,b)=>Math.abs(b/metersPerPixel-90)<Math.abs(a/metersPerPixel-90)?b:a);$('scaleBar').style.width=(distance/metersPerPixel)+'px';$('scaleBar').textContent=distance>=1000?distance/1000+' km':distance+' m';
 })
}
function intro(){if(!mapData)return;let c=$('introMap'),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;c.width=w*2;c.height=h*2;let context=c.getContext('2d'),s=Math.min((w-30)/mapData.width,(h-30)/mapData.height),x=(w-mapData.width*s)/2,y=(h-mapData.height*s)/2;context.setTransform(s*2,0,0,s*2,x*2,y*2);for(let f of features){context.fillStyle=data.zones[f.z].color;context.globalAlpha=.88;context.fill(f.path,'evenodd');context.strokeStyle='#102c4c40';context.lineWidth=.7/s;context.stroke(f.path)}}
function zoom(factor,cx=vw/2,cy=vh/2){let old=transform.s,baseline=Math.min(vw/mapData.width,vh/mapData.height),s=Math.max(baseline*.35,Math.min(baseline*45,old*factor));transform.x=cx-(cx-transform.x)*s/old;transform.y=cy-(cy-transform.y)*s/old;transform.s=s;drawMap()}
function locate(e){const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
function hit(p){let x=(p.x-transform.x)/transform.s,y=(p.y-transform.y)/transform.s;ctx.save();ctx.setTransform(1,0,0,1,0,0);let found=null,swp=$('swp').value;for(let i=features.length-1;i>=0;i--){const f=features[i];if(!filtered(f,i))continue;if(x>=f.b[0]&&x<=f.b[2]&&y>=f.b[1]&&y<=f.b[3]&&ctx.isPointInPath(f.path,x,y,'evenodd')){found=i;break}}ctx.restore();return found}
canvas.addEventListener('pointerdown',e=>{const p=locate(e);drag={p,x:transform.x,y:transform.y,moved:false};canvas.setPointerCapture(e.pointerId)});
canvas.addEventListener('pointermove',e=>{if(!mapData)return;const p=locate(e);if(drag){if(Math.hypot(p.x-drag.p.x,p.y-drag.p.y)>4)drag.moved=true;if(drag.moved){transform.x=drag.x+p.x-drag.p.x;transform.y=drag.y+p.y-drag.p.y;drawMap()}}let lon=mapData.extent[0]+(p.x-transform.x)/transform.s/.992/1e6,lat=mapData.extent[3]-(p.y-transform.y)/transform.s/1e6;$('mapCoords').textContent=lat.toFixed(5)+', '+lon.toFixed(5)+' · WGS84'});
canvas.addEventListener('pointerup',e=>{if(!drag)return;const moved=drag.moved;drag=null;if(!moved){const p=locate(e);if(structureClick(p))return;let f=hit(p);if(f!==null){selectZone(features[f].z,f);$('mapHint').textContent='Terpilih: '+data.zones[features[f].z].code+' · '+features[f].block}}});canvas.addEventListener('pointercancel',()=>drag=null);canvas.addEventListener('wheel',e=>{if(!mapData)return;e.preventDefault();let p=locate(e);zoom(e.deltaY<0?1.23:.81,p.x,p.y)},{passive:false});$('zoomIn').onclick=()=>zoom(1.5);$('zoomOut').onclick=()=>zoom(1/1.5);$('resetMap').onclick=()=>{feature=null;$('swp').value='';$('desaFilter').value='';fit([0,0,mapData.width*.992,mapData.height]);renderZone()};$('focusZone').onclick=()=>fit(boundsFor((f,i)=>f.z===zone&&filtered(f,i)));$('swp').onchange=()=>{feature=null;fit(boundsFor((f,i)=>filtered(f,i)));renderZone()};$('mapMode').onchange=()=>{if($('mapMode').value==='structure'){$('showZones').checked=false;$('showStructure').checked=true;$('structureInfo').classList.add('hidden')}else{$('showZones').checked=true;if($('mapMode').value==='zone')$('showStructure').checked=false;}if($('mapMode').value==='activity'&&activity===null){$('mapMode').value='zone';toast('Pilih nama kegiatan pada tabel terlebih dahulu.')}renderLegend();drawMap()};new ResizeObserver(()=>{sizeCanvas();intro()}).observe(canvas);new ResizeObserver(intro).observe($('introMap'));
// Collaboration: all role checks and writes are enforced by Apps Script.
function renderConnection(){const connected=!!conn;$('modeLabel').textContent=connected?(conn.role==='host'?'Host terhubung':'Peserta terhubung'):'Belum terhubung';$('modeSub').textContent=connected?(sessionOpen?'Sesi pengisian aktif':'Sesi ditutup'):'Masuk untuk melanjutkan';$('connectBadge').textContent=sessionOpen?'Sesi aktif':'Sesi ditutup';$('hostNav').classList.toggle('hidden',conn?.role!=='host');document.querySelector('.status-dot').style.background=connected?'#6dd09e':'#e6b65c'}
async function callMaster(c,body){const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),45000);try{const response=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...body,...(c.role==='host'?{key:c.key,name:profile?.nama}:{token:c.token,key:c.key})}),redirect:'follow',signal:controller.signal});if(!response.ok)throw Error('HTTP '+response.status);const result=await response.json();if(!result.ok)throw Error(result.error||'Master menolak permintaan');if(body.action==='read'&&result.version!==5)throw Error('Konektor KP II belum diterapkan. Hubungi host.');return result;}catch(e){if(e.name==='AbortError')throw Error('Waktu koneksi habis');throw e}finally{clearTimeout(timeout)}}
function verifyMaster(res){if(JSON.stringify(res.zones)!==JSON.stringify(data.zones.map(z=>z.code))||res.rows.length!==data.rows.length)throw Error('Struktur master tidak sama dengan matriks ITBX.');for(let i=0;i<data.rows.length;i++){if(String(res.rows[i].id)!==data.rows[i].id||String(res.rows[i].kbli)!==data.rows[i].kbli||res.rows[i].values.length!==25)throw Error('ID/KBLI berbeda di baris '+(i+5));}return res.rows.map(r=>r.values.map(v=>String(v??'').replace(/\s+/g,'')))}
function applyResult(res){sessionOpen=res.open;remoteHistory=res.history||[];people=res.people||[];if(res.rows){master=verifyMaster(res);matrixVersion=res.matrixVersion;rebuild()}renderConnection()}
async function refresh(force=false){if(!conn||polling)return;polling=true;const c=conn;try{let res=await callMaster(c,{action:force?'read':'status'});if(conn!==c)return;if(!res.rows&&res.matrixVersion!==matrixVersion)res=await callMaster(c,{action:'read'});if(conn!==c)return;applyResult(res);renderActive();if(activePage==='map')drawMap();$('syncMessage').textContent='Terakhir diperbarui: '+new Date().toLocaleTimeString('id-ID');}catch(e){$('syncMessage').textContent='Pembaruan gagal: '+e.message;if(activePage!=='settings')$('modeSub').textContent='Pembaruan gagal · coba lagi';}finally{polling=false}}
function renderHost(){if(conn?.role!=='host')return;const count=status=>remoteHistory.filter(h=>h.status===status).length;
 $('sessionToggle').textContent=sessionOpen?'Tutup sesi pengisian':'Buka sesi pengisian';
 $('hostStats').innerHTML=[['Peserta terdaftar',people.length],['Usulan total',remoteHistory.length],['Menunggu',count('pending')+count('applying')],['Disetujui',count('approved')],['Ditolak',count('rejected')],['Konflik',count('conflict')]].map(([k,v])=>'<div class="stat"><div><strong>'+v+'</strong><small>'+k+'</small></div></div>').join('');
 const q=$('hostSearch').value.toLowerCase(),f=$('hostFilter').value;
 $('hostRows').innerHTML=remoteHistory.filter(h=>(!f||h.status===f)&&[h.name,h.org,h.kbli,h.zone,h.activity,h.reason].join(' ').toLowerCase().includes(q)).reverse().map(h=>'<tr><td><b>'+esc(h.name)+'</b><br>'+esc(h.org)+'<br><small>'+esc(timeText(h.time))+'</small></td><td><b>'+esc(h.kbli+' · '+h.zone)+'</b><br>'+esc(h.activity)+'</td><td>'+esc(h.before)+' → <b>'+esc(h.after)+'</b></td><td>'+esc(h.reason)+'</td><td><b>'+esc(statuses[h.status]||h.status)+'</b>'+(h.note?'<br><small>'+esc(h.note)+'</small>':'')+(['pending','applying'].includes(h.status)?'<div class="actions"><button class="primary" data-approve="'+esc(h.uid)+'">Setujui</button>'+(h.status==='pending'?'<button data-reject="'+esc(h.uid)+'">Tolak</button>':'')+'</div>':'')+'</td></tr>').join('')||'<tr><td colspan="5" class="empty">Belum ada usulan yang cocok.</td></tr>';
 $('peopleRows').innerHTML=people.map(p=>'<tr><td><b>'+esc(p.name)+'</b><br>'+esc(p.role)+'</td><td>'+esc(p.org)+'</td><td>'+esc(timeText(p.joined))+'</td><td>'+esc(timeText(p.seen))+'</td><td>'+((Date.now()-Date.parse(p.seen)<90000)?'Aktif':'Tidak aktif')+'</td><td>'+remoteHistory.filter(h=>h.participant===p.id).length+'</td></tr>').join('')||'<tr><td colspan="6" class="empty">Belum ada peserta.</td></tr>';
}
$('hostSearch').oninput=$('hostFilter').onchange=renderHost;
$('refreshHost').onclick=()=>refresh(true);
$('sessionToggle').onclick=async()=>{if(!conn||conn.role!=='host')return;if(!confirm(sessionOpen?'Tutup pengiriman usulan peserta?':'Buka sesi untuk peserta?'))return;const b=$('sessionToggle');b.disabled=true;try{let res=await callMaster(conn,{action:'session',open:!sessionOpen});sessionOpen=res.open;renderConnection();renderHost();toast(sessionOpen?'Sesi dibuka.':'Sesi ditutup.')}catch(e){toast(e.message)}finally{b.disabled=false}};
$('copyParticipant').onclick=async()=>{const url=new URL('kp2.html',location.href).href;try{await navigator.clipboard.writeText(url);toast('Link peserta disalin.')}catch{prompt('Salin link peserta',url)}};
$('exportParticipants').onclick=()=>csv('Peserta_KP2.csv',[['Nama','Jabatan','Instansi','Masuk','Aktivitas terakhir'],...people.map(p=>[p.name,p.role,p.org,p.joined,p.seen])]);
$('exportProposals').onclick=()=>csv('Usulan_KP2.csv',[['Waktu','Nama','Jabatan','Instansi','KBLI','Kegiatan','Subzona','Semula','Usulan','Alasan','Status','Keputusan','Host','Catatan'],...remoteHistory.map(h=>[h.time,h.name,h.role,h.org,h.kbli,h.activity,h.zone,h.before,h.after,h.reason,statuses[h.status]||h.status,h.decided,h.host,h.note])]);
document.addEventListener('click',async e=>{const b=e.target.closest('[data-approve],[data-reject]');if(!b||conn?.role!=='host'||decisionBusy)return;const decision=b.dataset.approve?'approve':'reject',uid=b.dataset.approve||b.dataset.reject;const h=remoteHistory.find(x=>x.uid===uid);if(!h)return;if(!confirm(decision==='approve'?'Terapkan '+h.kbli+' / '+h.zone+' dari '+h.before+' menjadi '+h.after+' ke master?':'Tolak usulan '+h.kbli+' / '+h.zone+'?'))return;const note=prompt('Catatan keputusan (opsional)','');if(note===null)return;decisionBusy=true;b.disabled=true;try{const res=await callMaster(conn,{action:'decide',uid,decision,note});toast(statuses[res.item.status]||res.item.status);remoteHistory=remoteHistory.map(x=>x.uid===uid?res.item:x);await refresh(true);renderHost()}catch(err){toast('Keputusan belum terverifikasi: '+err.message)}finally{decisionBusy=false;b.disabled=false}});
function start(){if(!profile||!data||!conn)return;$('gate').classList.add('hidden');$('app').classList.remove('hidden');$('userName').textContent=profile.nama;$('userOrg').textContent=(conn.role==='host'?'HOST':'PESERTA')+' · '+profile.instansi;$('initial').textContent=profile.nama[0].toUpperCase();showPage(conn.role==='host'?'settings':'map');renderConnection();clearInterval(refreshTimer);refreshTimer=setInterval(()=>refresh(),20000)}
$('entryRole').value=new URLSearchParams(location.search).get('host')==='1'?'host':'participant';
$('entryRole').onchange=()=>{$('entryKeyLabel').childNodes[0].textContent=$('entryRole').value==='host'?'Kunci rahasia host':'Kode akses peserta';$('entryKey').placeholder=$('entryRole').value==='host'?'ACCESS_KEY':'Kode dari host'};
$('entryRole').onchange();
$('login').onsubmit=async e=>{e.preventDefault();if(!data)return;const f=new FormData(e.target),role=$('entryRole').value,k=$('entryKey').value;profile={nama:f.get('nama').trim(),jabatan:f.get('jabatan').trim(),instansi:f.get('instansi').trim()};if(!Object.values(profile).every(Boolean))return;
 const btn=$('login').querySelector('button[type=submit]');btn.disabled=true;$('entryMessage').textContent='Menghubungkan ke master…';try{let c={role,key:k};if(role==='participant'){const reg=await callMaster(c,{action:'register',name:profile.nama,role:profile.jabatan,org:profile.instansi,consent:true});if(!reg.token)throw Error('Konektor KP II belum aktif. Hubungi host.');c={role,token:reg.token}}const res=await callMaster(c,{action:'read'});if(res.role!==role)throw Error('Jenis akses tidak sesuai');applyResult(res);conn=c;if(role==='participant')sessionStorage.setItem('kp2-session',JSON.stringify({profile,token:c.token}));$('entryKey').value='';$('entryMessage').textContent='';start()}catch(err){conn=null;profile=null;$('entryMessage').textContent='Gagal masuk: '+err.message;}finally{btn.disabled=false}};
$('logout').onclick=()=>{clearInterval(refreshTimer);sessionStorage.removeItem('kp2-session');profile=null;conn=null;master=null;remoteHistory=[];people=[];sessionOpen=false;rebuild();$('app').classList.add('hidden');$('gate').classList.remove('hidden');$('login').reset();$('entryRole').value=new URLSearchParams(location.search).get('host')==='1'?'host':'participant';$('entryRole').onchange();intro()};
document.addEventListener('click',e=>{let b=e.target.closest('[data-edit],[data-zone],[data-page],[data-activity],[data-open-map]');if(!b||!data)return;if(b.dataset.edit){let [r,z]=b.dataset.edit.split(',').map(Number);openEdit(r,z)}else if(b.dataset.zone!==undefined)selectZone(b.dataset.zone);else if(b.dataset.activity!==undefined){activity=Number(b.dataset.activity);$('mapMode').value='activity';$('showZones').checked=true;renderZone();drawMap()}else if(b.dataset.page)showPage(b.dataset.page);else if(b.dataset.openMap!==undefined){zone=Number(b.dataset.openMap);feature=null;activity=compareRow;$('mapMode').value='activity';$('showZones').checked=true;showPage('map')}});
$('zoneSelect').onchange=e=>selectZone(e.target.value);$('mapSearch').oninput=$('mapFilter').onchange=()=>{zonePage=0;renderZone()};$('matrixSearch').oninput=$('matrixGroup').onchange=$('matrixStatus').onchange=()=>{matrixPage=0;renderMatrix()};$('compareSearch').oninput=compareOptions;$('compareSelect').onchange=e=>{compareRow=Number(e.target.value);renderCompare()};$('historySearch').oninput=renderHistory;$('exportTop').onclick=$('exportMatrix').onclick=exportMatrix;$('exportSummary').onclick=()=>csv('Rekap_ITBX.csv',[['Kode','Subzona','Luas (ha)',...cats],...data.zones.map((z,i)=>{let c=counts(i);return [z.code,z.name,z.area,...cats.map(k=>c[k]) ]})]);$('exportHistory').onclick=()=>csv('Riwayat_Revisi_Kradenan.csv',[['Waktu','Nama','Jabatan','Instansi','No','KBLI','Kegiatan','Subzona','Semula','Usulan','Alasan','Status'],...allHistory().map(h=>[h.time,h.name,h.role,h.org,h.id,h.kbli,h.activity,h.zone,h.before,h.after,h.reason,h.status])]);
// Additional map layers from supplied shapefiles; the coordinate basis is the existing WGS84 vector canvas.
let layers, boundaryPaths={}, structurePaths=[], tileNodes=new Map(), lastTileMode='', lastTileError=0;
const typeStyles = [
 [/Pusat Pelayanan Kota\/Kawasan/, '#f35b0d','circle',12], [/Sub Pusat Pelayanan/, '#ffbc09','circle',11], [/Pusat Pelayanan Lingkungan/,'#ffc414','triangle',10],
 [/Jalan Kolektor Primer/,'#ff8500','line',4], [/Jalan Lokal Primer/,'#a257ff','line',2.5], [/Jalan Lingkungan Sekunder/,'#9c9c9c','line',1.3], [/Kereta Api/,'#111111','rail',2], [/Jembatan/,'#333333','bridge',8], [/Pelabuhan/,'#8f83ff','⚓',9],
 [/SUTET/,'#ff9b00','cross',4], [/SUTM/,'#eaae15','crossblue',2], [/SUTR/,'#ffc311','cross',1.5], [/Gas Bumi/,'#ff7777','dash',2.6], [/Pengolahan Hasil Pembakaran/,'#ff9800','♨',9],
 [/Serat Optik/,'#36a70d','triLine',2.2], [/BTS/,'#48a824','▥',9],
 [/Transmisi Air Baku/,'#0055c9','dash',2.5], [/Distribusi Pembagi/,'#007eff','dash',1.5], [/Penampung Air/,'#0059dc','♦',9],
 [/Irigasi Sekunder/,'#ff2222','ticks',2], [/Irigasi Tersier/,'#b800f0','ticks',1.5], [/Bendungan/,'#0061d6','▤',9], [/Prasarana Irigasi/,'#0061d6','≈',9],
 [/Drainase Primer/,'#0053ba','wave',2], [/Drainase Sekunder/,'#e11d25','wave',1.7], [/Drainase Tersier/,'#c000ff','wave',1.2],
 [/TPS3R/,'#2f9b35','♻',9], [/Air Limbah Non Domestik/,'#747474','IPAL',9], [/Bahan Berbahaya/,'#905000','B3',9],
 [/Evakuasi Akhir/,'#ff00d6','△',10], [/Evakuasi Sementara/,'#ff00d6','△',8], [/Jalur Evakuasi/,'#ff00ce','line',2], [/Jalur Sepeda/,'#45b51a','line',2], [/Pejalan Kaki/,'#181818','dash',1.8]
];
function styleFor(name){if(name.startsWith('Sub Pusat'))return ['#ffbc09','circle',11];let m=typeStyles.find(a=>a[0].test(name));return m?m.slice(1):['#506b8a','circle',8]}
function toPath(paths,close=false){let p=new Path2D();for(let ring of paths){ring.forEach(([x,y],i)=>i?p.lineTo(x*.992,y):p.moveTo(x*.992,y));if(close)p.closePath()}return p}
function buildLayers(){
 for(const [k,items] of Object.entries(layers.bounds))boundaryPaths[k]=items.map(a=>({...a,path:toPath(a.paths,k!=='wp')}));
 structurePaths=layers.structure.map((c,i)=>({...c,index:i,style:styleFor(c.name),items:c.items.map(([paths,remark,status])=>({paths,remark,status,path:c.kind==='line'?toPath(paths):null}))}));
 $('desaFilter').innerHTML='<option value="">Seluruh desa</option>'+layers.bounds.desa.map(a=>'<option value="'+esc(a.name)+'">'+esc(a.name)+'</option>').join('');
 let groups=[...new Set(structurePaths.map(c=>c.group))];
 $('structureLayers').innerHTML=groups.map(g=>'<details class="structure-group"><summary>'+esc(g)+' <span>'+structurePaths.filter(c=>c.group===g).length+' jenis</span></summary>'+structurePaths.filter(c=>c.group===g).map(c=>'<label class="struct-check"><input type="checkbox" class="structureToggle" data-layer="'+c.index+'" checked><span class="struct-symbol '+(c.kind==='point'?'point':'')+'" style="--symbol:'+c.style[0]+'">'+(c.kind==='point'?esc(c.style[1]==='circle'?'●':c.style[1]==='triangle'?'▲':c.style[1]):'━')+'</span><span>'+esc(c.name)+' <small>('+c.items.length+')</small></span></label>').join('')+'</details>').join('');
 $('structureCount').textContent=structurePaths.length+' jenis · '+fmt(structurePaths.reduce((n,c)=>n+c.items.length,0))+' objek';
}
function filtered(f,i){return (!$('swp').value||f.swp===$('swp').value)&&(!$('desaFilter').value||layers.villageByFeature[i]===$('desaFilter').value)}
function mercX(lon,z){return (lon+180)/360*2**z}
function mercY(lat,z){let r=Math.max(-85,Math.min(85,lat))*Math.PI/180;return (1-Math.asinh(Math.tan(r))/Math.PI)/2*2**z}
function tileLon(x,z){return x/2**z*360-180}
function tileLat(y,z){return Math.atan(Math.sinh(Math.PI*(1-2*y/2**z)))*180/Math.PI}
function screenLL(lon,lat){return [transform.x+(lon-mapData.extent[0])*1e6*.992*transform.s,transform.y+(mapData.extent[3]-lat)*1e6*transform.s]}
function drawBase(){
 const mode=$('baseMap').value, box=$('baseTiles');
 box.style.opacity=Number($('baseOpacity').value)/100;
 if(mode!==lastTileMode){for(let im of tileNodes.values())im.remove();tileNodes.clear();lastTileMode=mode;lastTileError=0}
 if(mode==='plain'){box.style.display='none';$('mapAttribution').innerHTML='Peta vektor · WGS84';return}
 box.style.display='block';
 $('mapAttribution').innerHTML=mode==='road'?'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Laporkan peta</a>':'Citra: Esri, Maxar, Earthstar Geographics, GIS User Community';
 const {s,x,y}=transform;let degPx=s*1e6*.992,z=Math.max(9,Math.min(19,Math.round(Math.log2(degPx*360/256))));
 let west=mapData.extent[0]-x/degPx,east=mapData.extent[0]+(vw-x)/degPx,north=mapData.extent[3]+y/s/1e6,south=mapData.extent[3]-(vh-y)/s/1e6;
 let xmin=Math.max(0,Math.floor(mercX(west,z))),xmax=Math.min(2**z-1,Math.floor(mercX(east,z))),ymin=Math.max(0,Math.floor(mercY(north,z))),ymax=Math.min(2**z-1,Math.floor(mercY(south,z)));
 if((xmax-xmin+1)*(ymax-ymin+1)>100)return;
 let needed=new Set();
 for(let tx=xmin;tx<=xmax;tx++)for(let ty=ymin;ty<=ymax;ty++){
  let k=mode+'/'+z+'/'+tx+'/'+ty;needed.add(k);let im=tileNodes.get(k);
  if(!im){im=document.createElement('img');im.alt='';im.draggable=false;im.decoding='async';im.referrerPolicy='strict-origin-when-cross-origin';im.onload=()=>{im.dataset.loaded='1'};im.onerror=()=>{im.style.visibility='hidden';if(!lastTileError){lastTileError=Date.now();toast('Sebagian tile basemap belum tersedia. Peta vektor tetap dapat digunakan.')}};im.src=mode==='road'?'https://tile.openstreetmap.org/'+z+'/'+tx+'/'+ty+'.png':'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+z+'/'+ty+'/'+tx;box.append(im);tileNodes.set(k,im)}
  const [l,t]=screenLL(tileLon(tx,z),tileLat(ty,z)),[r,b]=screenLL(tileLon(tx+1,z),tileLat(ty+1,z));
  Object.assign(im.style,{left:l+'px',top:t+'px',width:(r-l+.5)+'px',height:(b-t+.5)+'px'});
 }
 for(let [k,im] of tileNodes)if(!needed.has(k)){im.remove();tileNodes.delete(k)}
}
function lineScreen(paths,fn){
 for(let ring of paths){if(ring.length<2)continue;let p=ring.map(([x,y])=>[x*.992*transform.s+transform.x,y*transform.s+transform.y]);fn(p)}
}
function markerAlong(p,interval,draw){
 let walked=0,next=interval*.5;
 for(let i=1;i<p.length;i++){let [x,y]=p[i-1],[xx,yy]=p[i],dx=xx-x,dy=yy-y,len=Math.hypot(dx,dy);if(!len)continue;while(next<=walked+len){let t=(next-walked)/len;draw(x+t*dx,y+t*dy,Math.atan2(dy,dx));next+=interval}walked+=len}
}
function structureEnabled(c){return !!$('showStructure').checked&&!!document.querySelector('.structureToggle[data-layer="'+c.index+'"]')?.checked}
function drawStructure(){
 if(!$('showStructure').checked)return;
 ctx.save();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.globalAlpha=Number($('structureOpacity').value)/100;ctx.lineJoin='round';ctx.lineCap='round';
 for(let c of structurePaths.filter(a=>a.kind==='line'&&structureEnabled(a))){
  let [col,shape,w]=c.style;ctx.strokeStyle=col;ctx.lineWidth=w;ctx.setLineDash(shape==='dash'?[7,4]:[]);
  for(let item of c.items)lineScreen(item.paths,p=>{
   if(p.every(a=>a[0]<-30)||p.every(a=>a[0]>vw+30)||p.every(a=>a[1]<-30)||p.every(a=>a[1]>vh+30))return;
   ctx.beginPath();p.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();
   if(['rail','cross','crossblue','ticks','triLine','wave'].includes(shape)){
    ctx.setLineDash([]);markerAlong(p,shape==='rail'?11:shape==='wave'?13:25,(x,y,ang)=>{if(x<-10||x>vw+10||y<-10||y>vh+10)return;ctx.save();ctx.translate(x,y);ctx.rotate(ang);ctx.lineWidth=1.2;ctx.strokeStyle=shape==='cross'?'#f12625':shape==='crossblue'?'#2585e7':col;ctx.fillStyle=col;ctx.beginPath();
    if(shape==='cross'||shape==='crossblue'){ctx.moveTo(-3,-3);ctx.lineTo(3,3);ctx.moveTo(-3,3);ctx.lineTo(3,-3);ctx.stroke()}
    else if(shape==='rail'||shape==='ticks'){ctx.moveTo(0,-4);ctx.lineTo(0,4);ctx.stroke()}
    else if(shape==='triLine'){ctx.moveTo(-3,4);ctx.lineTo(0,-5);ctx.lineTo(3,4);ctx.closePath();ctx.fill()}
    else{ctx.moveTo(-5,0);ctx.bezierCurveTo(-3,-4,3,4,5,0);ctx.stroke()}ctx.restore()})
   }
  })
 }
 for(let c of structurePaths.filter(a=>a.kind==='point'&&structureEnabled(a)))for(let item of c.items)for(let [xx,yy] of item.paths){let x=xx*.992*transform.s+transform.x,y=yy*transform.s+transform.y;if(x<-20||x>vw+20||y<-20||y>vh+20)continue;drawSymbol(x,y,c.style)}
 ctx.restore();
}
function drawSymbol(x,y,[col,shape,r]){
 ctx.save();ctx.translate(x,y);ctx.lineWidth=1.5;ctx.strokeStyle='#fff';ctx.fillStyle=col;ctx.setLineDash([]);ctx.beginPath();
 if(shape==='circle'){ctx.arc(0,0,r,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle='#343434';ctx.lineWidth=.7;ctx.stroke()}
 else if(shape==='triangle'){ctx.moveTo(0,-r);ctx.lineTo(r,r*.85);ctx.lineTo(-r,r*.85);ctx.closePath();ctx.fill();ctx.stroke();ctx.strokeStyle='#343434';ctx.lineWidth=.9;ctx.stroke()}
 else if(shape==='bridge'){ctx.fillStyle='#fff';ctx.fillRect(-7,-9,14,18);ctx.strokeStyle='#222';ctx.strokeRect(-7,-9,14,18);ctx.beginPath();ctx.moveTo(-5,-8);ctx.quadraticCurveTo(1,0,-5,8);ctx.moveTo(5,-8);ctx.quadraticCurveTo(-1,0,5,8);ctx.stroke()}
 else{ctx.fillStyle='white';ctx.strokeStyle=col;ctx.beginPath();ctx.roundRect(-r,-r,r*2,r*2,3);ctx.fill();ctx.stroke();ctx.fillStyle=col;ctx.font='bold '+(shape.length>2?7:14)+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(shape,0,.5)}
 ctx.restore()
}
function labelAt(x,y,text,color,size,offset=0){
 ctx.font='bold '+size+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=3.2;ctx.strokeStyle='rgba(255,255,255,.96)';ctx.fillStyle=color;ctx.strokeText(text,x,y+offset);ctx.fillText(text,x,y+offset)
}
const boundaryOptions={wp:['boundWp','#ef5858',[9,5],3.1],swp:['boundSwp','#242b35',[9,4],2.2],blok:['boundBlock','#d54e91',[4,4],1.7],desa:['boundVillage','#333842',[7,3,2,3],1.6]};
function drawBoundaries(){
 ctx.save();ctx.setTransform(dpr*transform.s,0,0,dpr*transform.s,dpr*transform.x,dpr*transform.y);
 for(let k of ['desa','blok','swp','wp']){const [id,col,dashes,w]=boundaryOptions[k];if(!$(id).checked)continue;ctx.lineWidth=(w+2.1)/transform.s;ctx.strokeStyle='rgba(255,255,255,.93)';ctx.setLineDash([]);for(let a of boundaryPaths[k])ctx.stroke(a.path);
 ctx.strokeStyle=col;ctx.lineWidth=w/transform.s;ctx.setLineDash(dashes.map(t=>t/transform.s));for(let a of boundaryPaths[k])ctx.stroke(a.path)}
 ctx.restore();
}
function drawBoundaryLabels(){
 if(!$('showLabels').checked)return;ctx.save();ctx.setTransform(dpr,0,0,dpr,0,0);
 const labelSpecs=[['desa','boundVillage','#273543',13,0,'Desa '],['blok','boundBlock','#c22276',13,18,'Blok '],['swp','boundSwp','#142e39',14,-20,'SWP ']];
 // Keep names legible by finding the nearest non-overlapping label position.
 const used=[];
 for(let [k,id,col,size,offset,prefix] of labelSpecs)if($(id).checked)for(let a of boundaryPaths[k]){
  if(!a.label)continue;
  let x=a.label[0]*.992*transform.s+transform.x,y=a.label[1]*transform.s+transform.y;
  if(x<0||x>vw||y<0||y>vh)continue;
  const name=prefix+a.name;ctx.font='bold '+size+'px system-ui';
  const w=ctx.measureText(name).width/2+5,h=size/2+5;
  const candidates=[[0,offset],[0,offset-24],[0,offset+24],[-30,offset],[30,offset],[-35,offset-24],[35,offset-24],[0,offset-48],[0,offset+48],[-60,offset],[60,offset]];
  for(let [dx,dy] of candidates){
   let xx=x+dx,yy=y+dy,box=[xx-w,yy-h,xx+w,yy+h];
   if(box[0]<4||box[2]>vw-4||box[1]<4||box[3]>vh-4||used.some(b=>box[0]<b[2]&&box[2]>b[0]&&box[1]<b[3]&&box[3]>b[1]))continue;
   used.push(box);labelAt(xx,yy,name,col,size);break;
  }
 }

 ctx.restore()
}
function findStructure(p){
 let best=null,dist=15;const dSeg=(x,y,a,b)=>{let dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)};
 for(let c of structurePaths.filter(structureEnabled))for(let f of c.items){
  if(c.kind==='point'){for(let [x,y] of f.paths){let d=Math.hypot(p.x-x*.992*transform.s-transform.x,p.y-y*transform.s-transform.y);if(d<dist){dist=d;best={c,f}}}}
  else if($('mapMode').value==='structure')lineScreen(f.paths,points=>{for(let i=1;i<points.length;i++){let d=dSeg(p.x,p.y,points[i-1],points[i]);if(d<Math.min(8,dist)){dist=d;best={c,f}}}})
 }return best
}
function structureClick(p){if(!$('showStructure').checked)return false;let hit=findStructure(p);let el=$('structureInfo');if(!hit){el.classList.add('hidden');return false}let {c,f}=hit;el.innerHTML='<b>'+esc(c.name)+'</b><small>'+esc(c.group)+(f.remark?' · '+esc(f.remark):'')+(f.status?' · Status: '+esc(f.status):'')+'</small><button id="closeStructureInfo" aria-label="Tutup detail struktur">×</button>';el.classList.remove('hidden');$('closeStructureInfo').onclick=()=>el.classList.add('hidden');return true}
function setupMapControls(){
 for(let id of ['baseOpacity','zoneOpacity','structureOpacity'])$(id).oninput=()=>{$(id+'Value').textContent=$(id).value+'%';drawMap()};
 for(let id of ['baseMap','showZones','showOutlines','boundWp','boundSwp','boundBlock','boundVillage','showLabels','showZoneLabels','showStructure'])$(id).onchange=()=>{renderLegend();drawMap()};
 $('structureLayers').onchange=()=>{renderLegend();drawMap()};$('selectStructures').onclick=()=>{document.querySelectorAll('.structureToggle').forEach(i=>i.checked=true);$('showStructure').checked=true;renderLegend();drawMap()};$('clearStructures').onclick=()=>{document.querySelectorAll('.structureToggle').forEach(i=>i.checked=false);renderLegend();drawMap()};
 $('desaFilter').onchange=()=>{feature=null;let selected=$('desaFilter').value;if(selected){let item=boundaryPaths.desa.find(a=>a.name===selected),coords=item.paths.flat();fit([Math.min(...coords.map(p=>p[0]))*.992,Math.min(...coords.map(p=>p[1])),Math.max(...coords.map(p=>p[0]))*.992,Math.max(...coords.map(p=>p[1]))])}else fit(boundsFor((f,i)=>filtered(f,i)));renderZone()};
 $('toggleLayerPanel').onclick=()=>{$('layerPanel').classList.toggle('hidden');$('toggleLayerPanel').classList.toggle('active-control',!$('layerPanel').classList.contains('hidden'))};
 $('fullMap').onclick=async()=>{let panel=document.querySelector('.workspace');if(document.fullscreenElement)await document.exitFullscreen();else if(panel.requestFullscreen)await panel.requestFullscreen();else panel.classList.toggle('map-expanded');setTimeout(sizeCanvas,100)};document.addEventListener('fullscreenchange',()=>{setTimeout(sizeCanvas,100);$('fullMap').textContent=document.fullscreenElement?'Keluar layar penuh':'Layar penuh'});
}

Promise.all([fetch('itbx.json?v=20261201-area').then(r=>r.json()),fetch('map.json').then(r=>r.json()),fetch('layers.json?v=3').then(r=>r.json())]).then(([a,m,l])=>{data=a;mapData=m;layers=l;buildFeatures();buildLayers();setupMapControls();rebuild();$('zoneSelect').innerHTML=data.zones.map((z,i)=>'<option value="'+i+'">'+esc(z.code+' — '+z.name)+'</option>').join('');$('swp').innerHTML+=[...new Set(features.map(f=>f.swp).filter(Boolean))].sort().map(s=>'<option value="'+esc(s)+'">SWP '+esc(s)+'</option>').join('');compareOptions();intro();$('login').querySelector('button').disabled=false;try{const stored=JSON.parse(sessionStorage.getItem('kp2-session')||'null');if(stored?.token&&stored.profile){profile=stored.profile;let c={role:'participant',token:stored.token};$('entryMessage').textContent='Memulihkan sesi peserta…';callMaster(c,{action:'read'}).then(res=>{applyResult(res);conn=c;start();$('entryMessage').textContent=''}).catch(()=>{sessionStorage.removeItem('kp2-session');profile=null;$('entryMessage').textContent='Sesi berakhir. Silakan masuk kembali.'})}}catch{}}).catch(e=>{console.error(e);toast('Data dashboard gagal dimuat. Muat ulang halaman.');$('login').querySelector('button').disabled=true});
