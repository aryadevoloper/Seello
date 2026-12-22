const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const app = express();
const DB = path.join(__dirname, 'database');
for (const f of ['users.json','transactions.json','withdrawals.json','ledger.json']) {
  const p = path.join(DB, f);
  if (!fs.existsSync(p)) fs.writeFileSync(p, '[]');
}
function read(name) { return JSON.parse(fs.readFileSync(path.join(DB,name),'utf8')); }
function write(name, data) {
  const target = path.join(DB,name), temp = target+'.tmp';
  fs.writeFileSync(temp, JSON.stringify(data,null,2));
  fs.renameSync(temp,target);
}
function id() { return crypto.randomUUID(); }
function addLedger(userId, type, amount, ref, note) {
  const rows=read('ledger.json');
  if (rows.some(x=>x.ref===ref)) return false;
  rows.push({id:id(),userId,type,amount,ref,note,createdAt:new Date().toISOString()});
  write('ledger.json',rows); return true;
}
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'1mb'}));
app.use(session({secret:config.SESSION_SECRET,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:86400000}}));
app.use(express.static(path.join(__dirname,'public')));
function auth(req,res,next){if(!req.session.userId)return res.status(401).json({error:'Silakan login.'});next();}
function admin(req,res,next){if(req.headers['x-admin-key']!==config.ADMIN_KEY)return res.status(401).json({error:'Admin key salah.'});next();}

app.get('/api/config',(req,res)=>res.json({name:config.SERVICE_NAME,demo:config.DEMO_MODE}));
app.post('/api/register',async(req,res)=>{
  const username=String(req.body.username||'').trim().toLowerCase(), pin=String(req.body.pin||'');
  if(!/^[a-z0-9_]{3,20}$/.test(username)||!/^\d{6}$/.test(pin)) return res.status(400).json({error:'Username 3-20 karakter (huruf/angka/_), PIN harus 6 digit.'});
  const users=read('users.json'); if(users.some(u=>u.username===username))return res.status(409).json({error:'Username sudah dipakai.'});
  const user={id:id(),username,pinHash:await bcrypt.hash(pin,12),balance:0,createdAt:new Date().toISOString()};
  users.push(user);write('users.json',users);req.session.userId=user.id;
  res.json({ok:true,user:{username,balance:0}});
});
app.post('/api/login',async(req,res)=>{
  const username=String(req.body.username||'').trim().toLowerCase(),pin=String(req.body.pin||'');
  const user=read('users.json').find(u=>u.username===username);
  if(!user||!(await bcrypt.compare(pin,user.pinHash)))return res.status(401).json({error:'Username atau PIN salah.'});
  req.session.userId=user.id;res.json({ok:true,user:{username,balance:user.balance}});
});
app.post('/api/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/me',auth,(req,res)=>{
  const u=read('users.json').find(x=>x.id===req.session.userId);if(!u)return res.status(401).json({error:'Akun tidak ditemukan.'});
  res.json({username:u.username,balance:u.balance,transactions:read('transactions.json').filter(t=>t.userId===u.id).slice(-30).reverse()});
});
app.post('/api/deposit/qr',auth,async(req,res)=>{
  const amount=Number(req.body.amount);
  if(!Number.isInteger(amount)||amount<10000||amount>10000000)return res.status(400).json({error:'Nominal Rp10.000–Rp10.000.000.'});
  if(!config.DEMO_MODE)return res.status(501).json({error:'Integrasi QRIS live belum dikonfigurasi. Isi config dan webhook provider terlebih dahulu.'});
  const tx={id:id(),userId:req.session.userId,type:'deposit',amount,status:'PENDING_DEMO',createdAt:new Date().toISOString()};
  const txs=read('transactions.json');txs.push(tx);write('transactions.json',txs);
  const qr=await QRCode.toDataURL('QPAY-DEMO-NOT-A-REAL-PAYMENT:'+tx.id);
  res.json({transaction:tx,qr,note:'QR DEMO — bukan QRIS dan tidak menerima transfer.'});
});
app.post('/api/demo/pay/:id',auth,(req,res)=>{
  if(!config.DEMO_MODE)return res.status(403).json({error:'Mode demo nonaktif.'});
  const txs=read('transactions.json'),tx=txs.find(x=>x.id===req.params.id&&x.userId===req.session.userId);
  if(!tx||tx.status!=='PENDING_DEMO')return res.status(404).json({error:'Transaksi tidak ditemukan/selesai.'});
  const users=read('users.json'),u=users.find(x=>x.id===tx.userId);if(!u)return res.status(404).json({error:'User tidak ditemukan.'});
  const ref='demo:'+tx.id;if(!addLedger(u.id,'credit',tx.amount,ref,'Simulasi deposit'))return res.status(409).json({error:'Sudah diproses.'});
  u.balance+=tx.amount;tx.status='PAID_DEMO';tx.paidAt=new Date().toISOString();write('users.json',users);write('transactions.json',txs);
  res.json({ok:true,balance:u.balance});
});
app.post('/api/withdraw',auth,(req,res)=>{
  const amount=Number(req.body.amount);if(!Number.isInteger(amount)||amount<10000)return res.status(400).json({error:'Minimal WD Rp10.000.'});
  const users=read('users.json'),u=users.find(x=>x.id===req.session.userId);if(!u||u.balance<amount)return res.status(400).json({error:'Saldo tidak cukup.'});
  u.balance-=amount;write('users.json',users);
  const w={id:id(),userId:u.id,amount,status:'PENDING',createdAt:new Date().toISOString()};
  const ws=read('withdrawals.json');ws.push(w);write('withdrawals.json',ws);addLedger(u.id,'debit',amount,'wd:'+w.id,'Permintaan penarikan');
  res.json({ok:true,withdrawal:w,balance:u.balance});
});
app.get('/admin.html',(req,res)=>res.sendFile(path.join(__dirname,'public','admin.html')));
app.get('/api/admin/overview',admin,(req,res)=>res.json({users:read('users.json').map(({pinHash,...u})=>u),transactions:read('transactions.json'),withdrawals:read('withdrawals.json')}));
app.post('/api/admin/withdraw/:id/:action',admin,(req,res)=>{
  if(!['approve','reject'].includes(req.params.action))return res.status(400).json({error:'Aksi tidak valid.'});
  const ws=read('withdrawals.json'),w=ws.find(x=>x.id===req.params.id&&x.status==='PENDING');if(!w)return res.status(404).json({error:'WD tidak ditemukan.'});
  w.status=req.params.action==='approve'?'APPROVED':'REJECTED';w.updatedAt=new Date().toISOString();
  if(w.status==='REJECTED'){const us=read('users.json'),u=us.find(x=>x.id===w.userId);u.balance+=w.amount;write('users.json',us);addLedger(u.id,'credit',w.amount,'wd-refund:'+w.id,'Refund WD ditolak');}
  write('withdrawals.json',ws);res.json({ok:true});
});

// Endpoint webhook contoh. Verifikasi signature/token dan pemetaan event wajib disesuaikan
// dengan dokumentasi provider sebelum DEMO_MODE=false.
app.post('/api/webhooks/xendit',(req,res)=>{
  const token=req.headers['x-callback-token'];
  if(!config.XENDIT_WEBHOOK_TOKEN||token!==config.XENDIT_WEBHOOK_TOKEN)return res.status(401).send('Invalid callback token');
  if(config.DEMO_MODE)return res.status(200).json({received:true,demo:true});
  return res.status(501).json({error:'Webhook handler live belum diaktifkan.'});
});
app.listen(config.PORT,()=>console.log(`QPay running on port ${config.PORT} | DEMO_MODE=${config.DEMO_MODE}`));
