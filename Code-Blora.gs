// RDTR Kabupaten Blora — Kradenan + Ngawen. Ganti seluruh Kode.gs lama.
// Script Properties: MASTER_ID, ACCESS_KEY (host), PARTICIPANT_KEY (peserta).
const TAB='ITBX WP Kradenan', QUEUE='Usulan KP II', PEOPLE='Peserta KP II', N=1559;
const ZONES=['BA','PS','RTH-3','RTH-4','RTH-5','RTH-7','RTH-8','BJ','HP','P-1','P-2','P-3','P-4','KPI','W','R-2','R-3','R-4','K-2','K-3','SPU-2','SPU-3','SPU-4','KT','HK'];
const NGAWEN_LEGACY_ZONES=['BA','PS','RTH-3','RTH-4','RTH-7','BJ','KR','P-1','P-2','P-3','P-4','R-2','R-3','R-4','SPU-2','SPU-3','SPU-4','K-1','K-2','K-3','KT','PP','TR','HK'];
const NGAWEN_ZONES=['BA','PS','RTH-3','RTH-4','RTH-5','RTH-7','RTH-8','BJ','KR','P-1','P-2','P-3','P-4','R-2','R-3','R-4','SPU-2','SPU-3','SPU-4','K-1','K-2','K-3','KT','PP','TR','HK'];
const CONFIG={kradenan:{tab:TAB,queue:QUEUE,zones:ZONES,header:4,start:5,version:'KP2_VERSION'},ngawen:{tab:'ITBX WP Ngawen',queue:'Usulan KP II Ngawen',zones:NGAWEN_ZONES,header:5,start:6,version:'KP2_VERSION_NGAWEN'}};
const QHEAD=['UID','Waktu','ID Peserta','No','KBLI','Kegiatan','Subzona','Semula','Usulan','Alasan','Nama','Jabatan','Instansi','Status','Waktu keputusan','Host','Catatan'];
const PHEAD=['ID Peserta','Hash sesi','Nama','Jabatan','Instansi','Masuk','Aktivitas terakhir'];
function out_(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)}
function doGet(){return out_({ok:true,version:5,service:'WebGIS KP II Blora',multiWP:true})}
function eq_(a,b){if(!a||!b||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0}
function hash_(s){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s))}
function clean_(v,n){const s=String(v??'').trim().slice(0,n);return /^[=+\-@]/.test(s)?"'"+s:s}
function valid_(v){return /^(I|X|PV|(?:T[1-5]|B(?:1[01]|[1-9]))(?:,(?:T[1-5]|B(?:1[01]|[1-9])))*)$/.test(v)}
function tab_(ss,name,head){let s=ss.getSheetByName(name);if(!s){s=ss.insertSheet(name);s.appendRow(head);s.setFrozenRows(1)}else if(JSON.stringify(s.getRange(1,1,1,head.length).getDisplayValues()[0])!==JSON.stringify(head))throw Error('Format tab '+name+' tidak sesuai.');return s}
function rows_(s,n){return s.getLastRow()>1?s.getRange(2,1,s.getLastRow()-1,n).getDisplayValues():[]}
function put_(s,ri,ci,vals){let r=s.getRange(ri,ci,1,vals.length);r.setNumberFormat('@');r.setValues([vals])}
function matrix_(sh,cfg){if(!sh)throw Error('Tab master '+cfg.tab+' tidak ditemukan. Impor tabel pada spreadsheet master yang sama.');let nz=cfg.zones.length,zones=sh.getRange(cfg.header,7,1,nz).getDisplayValues()[0];if(JSON.stringify(zones)!==JSON.stringify(cfg.zones))throw Error('Urutan subzona '+cfg.tab+' tidak sesuai.');let raw=sh.getRange(cfg.start,1,N,nz+6).getDisplayValues(),rows=raw.map(r=>({id:String(r[0]).trim().padStart(3,'0'),kbli:String(r[4]).trim().padStart(5,'0'),values:r.slice(6,nz+6).map(v=>String(v).replace(/\s+/g,''))}));if(new Set(rows.map(r=>r.id)).size!==N||new Set(rows.map(r=>r.kbli)).size!==N||rows.some(r=>!/^\d{3,4}$/.test(r.id)||!/^\d{5}$/.test(r.kbli)||r.id==='000'||r.kbli==='00000'||r.values.some(v=>!valid_(v))))throw Error('ID/KBLI/nilai master '+cfg.tab+' belum valid.');return {zones,rows,raw}}
function item_(r){return {uid:r[0],time:r[1],participant:r[2],id:r[3],kbli:r[4],activity:r[5],zone:r[6],before:r[7],after:r[8],reason:r[9],name:r[10],role:r[11],org:r[12],status:r[13],decided:r[14],host:r[15],note:r[16]}}
function doPost(e){
 let lock, authorized=false;
 try{
  const raw=e.postData.contents||'';if(raw.length>20000)return out_({ok:false,error:'Permintaan terlalu besar.'});
  const b=JSON.parse(raw),p=PropertiesService.getScriptProperties(),id=p.getProperty('MASTER_ID'),hk=p.getProperty('ACCESS_KEY'),pk=p.getProperty('PARTICIPANT_KEY');
  if(!id||!hk||hk.length<16||!pk||pk.length<8||eq_(hk,pk))return out_({ok:false,error:'Host harus menyiapkan MASTER_ID, ACCESS_KEY dan PARTICIPANT_KEY yang berbeda.'});
  const host=eq_(String(b.key||''),hk),register=b.action==='register'&&eq_(String(b.key||''),pk),token=String(b.token||'');
  if(!host&&!register&&!/^[a-f0-9-]{72}$/i.test(token))return out_({ok:false,error:'Akses ditolak.'});
  lock=LockService.getScriptLock();lock.waitLock(15000);
  const wp=b.wp||'kradenan';if(!Object.prototype.hasOwnProperty.call(CONFIG,wp))return out_({ok:false,error:'WP tidak valid.'});let cfg=CONFIG[wp];const ss=SpreadsheetApp.openById(id),sh=ss.getSheetByName(cfg.tab);
  // No user data or spreadsheet details returned before authorization.
  let people=ss.getSheetByName(PEOPLE),pr=people?rows_(people,PHEAD.length):[],pi=-1;
  if(!host&&!register){const digest=hash_(token);pi=pr.findIndex(r=>eq_(r[1],digest));if(pi<0||Date.now()-Date.parse(pr[pi][5])>12*3600000)return out_({ok:false,error:'Sesi peserta tidak valid/kedaluwarsa. Masuk kembali.'});}
  authorized=true;
  if(wp==='ngawen'&&sh&&JSON.stringify(sh.getRange(5,7,1,24).getDisplayValues()[0])===JSON.stringify(NGAWEN_LEGACY_ZONES))cfg={...cfg,zones:NGAWEN_LEGACY_ZONES};
  people=tab_(ss,PEOPLE,PHEAD);const q=tab_(ss,cfg.queue,QHEAD);
  let open=p.getProperty('KP2_OPEN')==='yes', now=new Date().toISOString();
  let version=(p.getProperty(cfg.version)||'0')+(wp==='ngawen'?':'+cfg.zones.length:'');
  if(register&&!host){
   if(!open)return out_({ok:false,error:'Sesi pengisian belum dibuka oleh host.'});
   const name=clean_(b.name,100),role=clean_(b.role,100),org=clean_(b.org,140);if(!name||!role||!org||b.consent!==true)throw Error('Identitas dan persetujuan wajib.');
   if(pr.length>=3000)throw Error('Batas pendaftaran tercapai. Hubungi host.');
   const t=Utilities.getUuid()+Utilities.getUuid(),pid=Utilities.getUuid();
   put_(people,people.getLastRow()+1,1,[pid,hash_(t),name,role,org,now,now]);return out_({ok:true,version:5,token:t,participant:pid,open});
  }
  if(!host){put_(people,pi+2,7,[now]);}
  const person=host?['HOST','',clean_(b.name||'Host',100),'Host','Administrator']:pr[pi];
  if(b.action==='session'){
   if(!host)throw Error('Khusus host.');open=b.open===true;p.setProperty('KP2_OPEN',open?'yes':'no');return out_({ok:true,open});
  }
  if(b.action==='read'||b.action==='status'){
   const qr=rows_(q,QHEAD.length);
   const result={ok:true,version:5,role:host?'host':'participant',wp,multiWP:true,open,matrixVersion:version,history:qr.filter(r=>host||r[2]===person[0]).map(item_)};
   if(host){const other=ss.getSheetByName(CONFIG[wp==='kradenan'?'ngawen':'kradenan'].queue);const otherRows=other?rows_(other,QHEAD.length):[];result.otherCount=otherRows.filter(r=>['pending','applying'].includes(r[13])).length;}
   if(host)result.people=pr.map(r=>({id:r[0],name:r[2],role:r[3],org:r[4],joined:r[5],seen:r[6]}));
   if(b.action==='read')Object.assign(result,(({zones,rows})=>({zones,rows}))(matrix_(sh,cfg)));
   return out_(result);
  }
  if(b.action==='submit'){
   if(!host&&!open)throw Error('Sesi pengisian ditutup.');
   const h=b.change||{},uid=String(h.uid||'');
   if(!/^[a-f0-9-]{36}$/i.test(uid))throw Error('ID usulan tidak valid.');
   const prev=rows_(q,QHEAD.length).find(r=>r[0]===uid);
   if(prev){if(prev[2]!==person[0])throw Error('ID usulan tidak valid.');return out_({ok:true,item:item_(prev)});}
   const m=matrix_(sh,cfg),ri=m.rows.findIndex(r=>r.id===String(h.id)),zi=cfg.zones.indexOf(String(h.zone)),after=String(h.after||''),before=String(h.before||'').replace(/\s+/g,''),reason=clean_(h.reason,700);
   if(ri<0||zi<0||m.rows[ri].kbli!==String(h.kbli)||!valid_(after)||!reason||before===after)throw Error('Usulan belum valid.');
   if(m.rows[ri].values[zi]!==before)throw Error('Nilai master berubah. Muat ulang dan ajukan kembali.');
   const entry=[uid,now,person[0],m.rows[ri].id,m.rows[ri].kbli,clean_(m.raw[ri][5],300),cfg.zones[zi],clean_(before,100),after,reason,person[2],person[3],person[4],'pending','','',''];
   put_(q,q.getLastRow()+1,1,entry);return out_({ok:true,item:item_(entry)});
  }
  if(b.action==='decide'){
   if(!host)throw Error('Khusus host.');const qr=rows_(q,QHEAD.length),i=qr.findIndex(r=>r[0]===String(b.uid));if(i<0)throw Error('Usulan tidak ditemukan.');
   const r=qr[i],note=clean_(b.note,700),who=person[2];if(!['approve','reject'].includes(b.decision))throw Error('Keputusan tidak valid.');
   if(!['pending','applying'].includes(r[13]))return out_({ok:true,item:item_(r)});
   if(b.decision==='reject'){if(r[13]==='applying')throw Error('Penulisan sebelumnya belum terverifikasi. Ulangi persetujuan, atau cek master manual.');put_(q,i+2,14,['rejected',now,who,note]);}
   else{
    const m=matrix_(sh,cfg),ri=m.rows.findIndex(x=>x.id===r[3]&&x.kbli===r[4]),zi=cfg.zones.indexOf(r[6]);if(ri<0||zi<0||!valid_(r[8]))throw Error('Data usulan tidak valid.');
    const current=m.rows[ri].values[zi];
    if(current!==r[7]&&!(r[13]==='applying'&&current===r[8])){put_(q,i+2,14,['conflict',now,who,'Master saat ini: '+current]);}
    else{
     // Journal then write: retry can safely finish if interrupted after master write.
     put_(q,i+2,14,['applying',now,who,note]);SpreadsheetApp.flush();
     if(current!==r[8])sh.getRange(ri+cfg.start,zi+7).setValue(r[8]);
     SpreadsheetApp.flush();p.setProperty(cfg.version,Utilities.getUuid());put_(q,i+2,14,['approved',now,who,note]);
    }
   }
   SpreadsheetApp.flush();return out_({ok:true,item:item_(q.getRange(i+2,1,1,QHEAD.length).getDisplayValues()[0])});
  }
  throw Error('Aksi tidak valid. Gunakan dashboard KP II; penulisan langsung dinonaktifkan.');
 }catch(err){return out_({ok:false,error:authorized?String(err.message||err):'Akses gagal. Periksa konfigurasi atau coba lagi.'})}
 finally{if(lock&&lock.hasLock())lock.releaseLock()}
}

// Jalankan sekali dari editor Apps Script setelah mengimpor tab baru dan menutup sesi.
// Tidak dapat dipanggil lewat Web App. Tidak menghapus tab, peserta, usulan, atau keputusan.
function migrasiMasterNgawen(){
 const p=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 lock.waitLock(30000);
 try{
  if(p.getProperty('KP2_OPEN')==='yes')throw Error('Tutup sesi pengisian melalui dashboard host terlebih dahulu.');
  const ss=SpreadsheetApp.openById(p.getProperty('MASTER_ID')),cfg=CONFIG.ngawen,
   lama=ss.getSheetByName(cfg.tab),baru=ss.getSheetByName('ITBX WP Ngawen Baru');
  if(!lama||!baru)throw Error('Pastikan ada tab ITBX WP Ngawen dan ITBX WP Ngawen Baru.');
  const q=ss.getSheetByName(cfg.queue);
  if(q&&rows_(q,QHEAD.length).some(r=>r[13]==='applying'))throw Error('Ada usulan berstatus Perlu verifikasi. Selesaikan dahulu sebelum migrasi.');
  const a=matrix_(lama,{...cfg,zones:NGAWEN_LEGACY_ZONES}),b=matrix_(baru,cfg);
  if(a.rows.some((r,i)=>r.id!==b.rows[i].id||r.kbli!==b.rows[i].kbli))throw Error('ID atau KBLI tidak cocok. Tidak ada data master yang diganti.');
  const ix=new Map(a.zones.map((z,i)=>[z,i]));
  const merged=b.rows.map((r,i)=>b.zones.map((z,j)=>ix.has(z)?a.rows[i].values[ix.get(z)]:r.values[j]));
  // Semua 24 kolom lama, termasuk hasil persetujuan host, dipertahankan. Hanya dua kolom RTH baru diambil dari Excel.
  baru.getRange(cfg.start,7,N,cfg.zones.length).setValues(merged);
  SpreadsheetApp.flush();
  const check=matrix_(baru,cfg);
  if(check.rows.some((r,i)=>r.values.some((v,j)=>v!==merged[i][j])))throw Error('Verifikasi nilai hasil salin gagal; master lama tetap aktif.');
  const archive='Arsip ITBX Ngawen '+Utilities.formatDate(new Date(),ss.getSpreadsheetTimeZone(),'yyyyMMdd_HHmmss');
  if(ss.getSheetByName(archive))throw Error('Nama arsip sudah ada. Coba lagi.');
  lama.setName(archive);
  try{baru.setName(cfg.tab)}catch(err){lama.setName(cfg.tab);throw err}
  p.setProperty(cfg.version,Utilities.getUuid());SpreadsheetApp.flush();
  Logger.log('BERHASIL: 1.559 KBLI × 26 subzona. 24 kolom lama dipertahankan. Arsip: '+archive);
 }finally{lock.releaseLock()}
}
