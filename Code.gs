// Konektor master ITBX WP Kradenan. Pasang sebagai bound script Google Sheets.
// Script properties: MASTER_ID (ID spreadsheet), ACCESS_KEY (kunci akses kuat).
const TAB = 'ITBX WP Kradenan';
const LOG = 'Riwayat Dashboard';
const N = 1559;
const ZONES = ['BA','PS','RTH-3','RTH-4','RTH-5','RTH-7','RTH-8','BJ','HP','P-1','P-2','P-3','P-4','KPI','W','R-2','R-3','R-4','K-2','K-3','SPU-2','SPU-3','SPU-4','KT','HK'];
const HEAD = ['UID','Waktu','No','KBLI','Kegiatan','Subzona','Semula','Usulan','Alasan','Nama','Jabatan','Instansi','Status'];
function out_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function doGet() { return out_({ok:false,error:'Gunakan dashboard dengan kunci akses.'}); }
function checkValue_(v) { return /^(I|X|PV|(?:T[1-5]|B(?:1[01]|[1-9]))(?:,(?:T[1-5]|B(?:1[01]|[1-9])))*)$/.test(v); }
function clean_(v,n) { let s=String(v == null?'':v).trim().slice(0,n);return /^[=+\-@]/.test(s)?"'"+s:s; }
function keyEqual_(x,y){if(!x||!y||x.length!==y.length)return false;let r=0;for(let i=0;i<x.length;i++)r|=x.charCodeAt(i)^y.charCodeAt(i);return r===0}
function doPost(e) {
 let lock;
 try {
  let props=PropertiesService.getScriptProperties(), key=props.getProperty('ACCESS_KEY'), id=props.getProperty('MASTER_ID');
  let body=JSON.parse(e.postData.contents||'{}');
  if(!id||!key||key.length<16||!keyEqual_(String(body.key||''),key)) return out_({ok:false,error:'Akses ditolak atau konfigurasi belum lengkap.'});
  if(!['read','write'].includes(body.action))return out_({ok:false,error:'Aksi tidak valid.'});
  lock=LockService.getScriptLock();lock.waitLock(30000);
  const ss=SpreadsheetApp.openById(id), sh=ss.getSheetByName(TAB);
  if(!sh) throw new Error('Tab master tidak ditemukan.');
  let zones=sh.getRange(4,7,1,25).getDisplayValues()[0];
  if(JSON.stringify(zones)!==JSON.stringify(ZONES))throw new Error('Kode atau urutan subzona master tidak cocok.');
  let values=sh.getRange(5,1,N,31).getDisplayValues();
  let rows=values.map(r=>({id:String(r[0]),kbli:String(r[4]),values:r.slice(6,31).map(v=>String(v).replace(/\s+/g,''))}));
  if(new Set(rows.map(r=>r.id)).size!==N||rows.some(r=>!r.id||!r.kbli))throw Error('ID baris master harus unik dan lengkap.');
  let log=ss.getSheetByName(LOG);
  if(!log){log=ss.insertSheet(LOG); log.appendRow(HEAD);log.setFrozenRows(1);}
  let raw=log.getLastRow()>1?log.getRange(2,1,log.getLastRow()-1,HEAD.length).getDisplayValues():[];
  if(body.action==='read') return out_({ok:true,zones,rows,history:raw.filter(r=>r[12]==='synced').map(r=>({uid:r[0],time:r[1],id:r[2],kbli:r[3],activity:r[4],zone:r[5],before:r[6],after:r[7],reason:r[8],name:r[9],role:r[10],org:r[11],status:r[12]}))});
  if(!Array.isArray(body.changes)||body.changes.length>500) return out_({ok:false,error:'Maksimal 500 usulan per pengiriman.'});
  const seen=new Set(raw.map(r=>r[0])), lookup=new Map(rows.map((r,i)=>[r.id,i])), results=[];
  for(let h of body.changes){
   const uid=String(h.uid||'').slice(0,100), ri=lookup.get(String(h.id)), zi=zones.indexOf(String(h.zone)), after=String(h.after||''), before=String(h.before||'').replace(/\s+/g,'');
   if(!uid||ri===undefined||zi<0||rows[ri].kbli!==String(h.kbli)||!checkValue_(after)||!String(h.reason||'').trim()||!String(h.name||'').trim()||!String(h.role||'').trim()||!String(h.org||'').trim()){results.push({uid,status:'invalid'});continue}
   if(seen.has(uid)){results.push({uid,status:'duplicate'});continue}
   if(rows[ri].values[zi]!==before){results.push({uid,status:'conflict',current:rows[ri].values[zi]});continue}
   // Store master value and audit log; IDs prevent duplicate application after a successful operation.
   sh.getRange(ri+5,zi+7).setValue(after);rows[ri].values[zi]=after;
   const entry=[uid,new Date().toISOString(),rows[ri].id,rows[ri].kbli,clean_(values[ri][5],300),zones[zi],clean_(before,100),after,clean_(h.reason,700),clean_(h.name,100),clean_(h.role,100),clean_(h.org,140),'synced'];
   const target=log.getRange(log.getLastRow()+1,1,1,HEAD.length);target.setNumberFormat('@');target.setValues([entry]);seen.add(uid);results.push({uid,status:'applied'});
  }
  SpreadsheetApp.flush();return out_({ok:true,results});
 } catch(err){return out_({ok:false,error:String(err.message||err)});} finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
