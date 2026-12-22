const $=id=>document.getElementById(id);let registering=false,currentTx=null;
async function api(url,body){const r=await fetch(url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw Error(d.error||'Terjadi kesalahan');return d}
function msg(t){$('authMsg').textContent=t}
function showAuth(){ $('auth').hidden=false;$('dashboard').hidden=true;}
function showDash(d){$('auth').hidden=true;$('dashboard').hidden=false;$('balance').textContent='Rp'+Number(d.balance).toLocaleString('id-ID');$('history').innerHTML=(d.transactions||[]).map(t=>`<p>${t.type} · Rp${Number(t.amount).toLocaleString('id-ID')} · ${t.status}</p>`).join('')||'Belum ada transaksi.'}
async function refresh(){try{showDash(await api('/api/me'))}catch{showAuth()}}
$('switch').onclick=e=>{e.preventDefault();registering=!registering;$('authTitle').textContent=registering?'Daftar QPay':'Masuk QPay';$('authBtn').textContent=registering?'Daftar':'Masuk';$('switch').textContent=registering?'Sudah punya akun? Masuk':'Belum punya akun? Daftar';msg('')};
$('authBtn').onclick=async()=>{try{const d=await api(registering?'/api/register':'/api/login',{username:$('username').value,pin:$('pin').value});showDash({balance:d.user.balance,transactions:[]})}catch(e){msg(e.message)}};
$('logout').onclick=async()=>{await api('/api/logout',{});showAuth()};
$('deposit').onclick=async()=>{try{const d=await api('/api/deposit/qr',{amount:Number($('depositAmount').value)});currentTx=d.transaction.id;$('qrbox').innerHTML=`<p>${d.note}</p><img src="${d.qr}"><button id="demoPay">Simulasikan pembayaran</button>`;$('demoPay').onclick=async()=>{await api('/api/demo/pay/'+currentTx,{});await refresh();$('qrbox').innerHTML='Pembayaran demo berhasil.'}}catch(e){alert(e.message)}};
$('withdraw').onclick=async()=>{try{await api('/api/withdraw',{amount:Number($('wdAmount').value)});await refresh();alert('Permintaan WD dikirim ke admin.')}catch(e){alert(e.message)}};
api('/api/config').then(d=>$('mode').textContent=d.demo?'MODE DEMO — QR bukan pembayaran sungguhan':'QPay').catch(()=>{});
refresh();