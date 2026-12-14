/* Check-in de eventos — núcleo compartilhado (BFLAB)
 * Camada de dados: nesta versão de teste os dados ficam no localStorage do navegador.
 * Todas as funções de CK.store são assíncronas para que a troca pelo Supabase
 * não exija mudar as telas: basta reescrever CK.store com as mesmas funções.
 */
(() => {
const CK = window.CK = {};

/* ---------- constantes ---------- */
CK.KEY = 'bflab_checkin_v1';
CK.SENHA_ADMIN_DEMO = 'bflab2026';
CK.CAMPOS = [{k:'nome',l:'Nome completo'},{k:'cpf',l:'CPF'},{k:'email',l:'E-mail'},{k:'cargo',l:'Cargo'},{k:'empresa',l:'Empresa'},{k:'setor',l:'Setor'},{k:'idade',l:'Faixa etária'}];
CK.FAIXAS = ['18 a 24','25 a 34','35 a 44','45 a 54','55 a 64','65 ou mais'];
CK.ETQ = {'90x50':{w:90,h:50,l:'90 × 50 mm'},'100x60':{w:100,h:60,l:'100 × 60 mm'},'62x29':{w:62,h:29,l:'62 × 29 mm (Brother QL)'}};
CK.MODO = {nome:'Nome/CPF',qr:'QR code',facial:'Rosto',balcao:'Balcão'};
CK.LIB_JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
CK.LIB_FACE = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js';
CK.MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';
CK.LIMIAR = 0.5; // distância máxima entre rostos para considerar a mesma pessoa

/* ---------- utilitários ---------- */
CK.$ = s => document.querySelector(s);
CK.$$ = s => [...document.querySelectorAll(s)];
CK.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
CK.norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
CK.uid = () => Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4);
CK.codigo = () => { const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s=''; for(let i=0;i<8;i++) s+=a[Math.floor(Math.random()*a.length)]; return s; };
CK.pin = () => String(Math.floor(1000 + Math.random()*9000));
CK.slug = s => CK.norm(s).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48) || 'evento';
CK.hora = ts => new Date(ts).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
CK.dataHora = ts => new Date(ts).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
CK.hoje = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
CK.dataBR = s => { if(!s) return ''; const [y,m,d]=s.split('-'); return d+'/'+m+'/'+y; };
CK.soDig = s => String(s ?? '').replace(/\D/g,'');
CK.fmtCPF = s => CK.soDig(s).slice(0,11).replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2');
CK.cpfOK = s => { const c=CK.soDig(s); if(c.length!==11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9,10]) { let sum=0; for(let i=0;i<t;i++) sum+=+c[i]*(t+1-i); if((sum*10)%11%10 !== +c[t]) return false; } return true; };
CK.cpfFake = () => { const n=[]; for(let i=0;i<9;i++) n.push(Math.floor(Math.random()*10));
  for (const t of [9,10]) { let sum=0; for(let i=0;i<t;i++) sum+=n[i]*(t+1-i); n.push((sum*10)%11%10); } return n.join(''); };
CK.param = k => new URLSearchParams(location.search).get(k);
CK.link = (pagina, ev) => new URL(pagina + '?e=' + encodeURIComponent(ev.slug), location.href).href;
CK.nomeCracha = n => { const w=String(n||'').trim().split(/\s+/); return w.length>1 ? w[0]+' '+w[w.length-1] : (w[0]||''); };
CK.toast = t => { let el=CK.$('#toast'); if(!el){ el=document.createElement('div'); el.id='toast'; el.setAttribute('role','status'); document.body.appendChild(el); }
  el.textContent=t; el.hidden=false; clearTimeout(CK.toast.t); CK.toast.t=setTimeout(()=>el.hidden=true,2800); };
CK.loadScript = src => new Promise((ok,no) => {
  const ja=[...document.scripts].find(s=>s.src===src); if(ja && ja.dataset.ok){ ok(); return; }
  const s=document.createElement('script'); s.src=src; s.onload=()=>{ s.dataset.ok=1; ok(); }; s.onerror=()=>no(new Error('Falha ao carregar '+src)); document.head.appendChild(s); });
CK.copiar = async (txt) => { try { await navigator.clipboard.writeText(txt); CK.toast('Link copiado'); }
  catch(e){ const i=document.createElement('textarea'); i.value=txt; document.body.appendChild(i); i.select(); try{ document.execCommand('copy'); CK.toast('Link copiado'); }catch(_){ CK.toast('Copie manualmente'); } i.remove(); } };
CK.baixar = (nome, txt, tipo) => { const b=new Blob([txt],{type:tipo}), a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=nome; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },800); };

/* ---------- modelos ---------- */
CK.novoEvento = nome => {
  const c={}; CK.CAMPOS.forEach(f => c[f.k] = {ex:true, ob:['nome','email','cpf'].includes(f.k), et:['nome','empresa','cargo'].includes(f.k)});
  return {id:CK.uid(), slug:CK.slug(nome)+'-'+Math.random().toString(36).slice(2,6), nome, data:CK.hoje(), local:'', campos:c,
          modos:{nome:true,qr:true,facial:true}, etq:'90x50', ret:30, pin:CK.pin(), criado:Date.now()};
};
CK.vazio = () => ({nome:'',cpf:'',email:'',cargo:'',empresa:'',setor:'',idade:''});

function seed(){
  const ev = CK.novoEvento('Encontro Regional de Fornecedores');
  ev.slug = 'encontro-fornecedores'; ev.pin = '1234'; ev.local = 'Centro de Convenções (exemplo)';
  const pick = a => a[Math.floor(Math.random()*a.length)];
  const nomes=['Ana','Bruno','Carla','Danilo','Eduarda','Fábio','Gabriela','Henrique','Isabela','João','Karina','Lucas','Mariana','Nicolas','Olívia','Paulo','Rafaela','Sérgio','Tatiane','Vinícius','Yasmin','Rodrigo','Letícia','Marcos','Fernanda','Gustavo','Juliana','André','Camila','Otávio'];
  const sobren=['Almeida','Barbosa','Cardoso','Duarte','Esteves','Ferraz','Gomes','Lima','Moreira','Nogueira','Oliveira','Pereira','Queiroz','Ribeiro','Santos','Teixeira','Vasconcelos','Zanetti'];
  const emps=['Metalúrgica Alvorada','Logística Horizonte','Tecnova Sistemas','Agro Campos Verdes','Grupo Ventura','Construtora Pilar'];
  const sets=['Comercial','Financeiro','Operações','RH','TI','Marketing','Diretoria'];
  const cars=['Analista','Assistente','Coordenador(a)','Supervisor(a)','Gerente','Especialista','Diretor(a)'];
  const p = nomes.map((n,i) => { const sn=pick(sobren);
    const x={id:CK.uid(), ev:ev.id, cod:CK.codigo(), nome:n+' '+sn, cpf:CK.cpfFake(), email:CK.norm(n+'.'+sn)+'@exemplo.com', cargo:pick(cars), empresa:pick(emps), setor:pick(sets),
      idade:CK.FAIXAS[Math.min(5,Math.floor(Math.random()*5.4))], origem:i>26?'balcao':'pre', em:Date.now()-86400000*(3+i%5), lgpd:{priv:Date.now()-86400000*3,bio:null}, face:null, ci:null};
    if (i<18 || x.origem==='balcao') x.ci = {ts:Date.now()-Math.floor(5+Math.random()*150)*60000, modo:x.origem==='balcao'?'balcao':(Math.random()<.6?'qr':'nome'), por:pick(['Recepção 1','Recepção 2'])};
    return x; });
  return {v:1, ev:[ev], p, log:[{ts:Date.now(), ev:ev.id, quem:'Sistema', acao:'Dados de exemplo criados'}]};
}

/* ---------- camada de dados (demo: localStorage) ---------- */
const raw = {
  ler(){ try { const s=localStorage.getItem(CK.KEY); if(s){ const d=JSON.parse(s); if(d && Array.isArray(d.ev) && Array.isArray(d.p)) return d; } } catch(e){} return null; },
  gravar(d){ try { localStorage.setItem(CK.KEY, JSON.stringify(d)); } catch(e){ CK.toast('Não foi possível salvar neste navegador'); throw e; } }
};
const db = () => { let d=raw.ler(); if(!d){ d=seed(); raw.gravar(d); } d.log=d.log||[]; return d; };
const registrar = (d, evId, quem, acao) => { d.log.unshift({ts:Date.now(), ev:evId, quem:quem||'Sistema', acao}); if(d.log.length>1000) d.log.length=1000; };

CK.store = {
  modo: 'demo',
  async eventos(){ return db().ev.slice().sort((a,b)=>(b.criado||0)-(a.criado||0)); },
  async evento(slugOuId){ return db().ev.find(e => e.slug===slugOuId || e.id===slugOuId) || null; },
  async salvarEvento(ev, quem){ const d=db(); const i=d.ev.findIndex(x=>x.id===ev.id);
    if(i<0){ if(d.ev.some(x=>x.slug===ev.slug)) ev.slug += '-' + Math.random().toString(36).slice(2,5); d.ev.push(ev); registrar(d,ev.id,quem,'Evento criado: '+ev.nome); }
    else { d.ev[i]=ev; registrar(d,ev.id,quem,'Evento alterado'); }
    raw.gravar(d); return ev; },
  async participantes(evId){ return db().p.filter(x=>x.ev===evId); },
  async inscrever(p, quem){ const d=db();
    if(p.cpf && d.p.some(x=>x.ev===p.ev && x.cpf===p.cpf)) throw new Error('Este CPF já está inscrito neste evento');
    d.p.push(p); registrar(d,p.ev,quem||'Participante',(p.origem==='balcao'?'Cadastro na recepção: ':'Inscrição: ')+p.nome+(p.face?' (com rosto)':'')); raw.gravar(d); return p; },
  async checkin(id, modo, por){ const d=db(); const p=d.p.find(x=>x.id===id); if(!p) throw new Error('Participante não encontrado');
    if(p.ci) return {p, ja:true};
    p.ci={ts:Date.now(), modo, por:por||'Recepção'}; registrar(d,p.ev,por,`Check-in de ${p.nome} (${CK.MODO[modo]})`); raw.gravar(d); return {p, ja:false}; },
  async remover(id, quem){ const d=db(); const p=d.p.find(x=>x.id===id); if(!p) return; d.p=d.p.filter(x=>x!==p); registrar(d,p.ev,quem,'Participante excluído: '+p.nome); raw.gravar(d); },
  async apagarBiometrias(evId, quem){ const d=db(); let n=0; d.p.forEach(x=>{ if(x.ev===evId && x.face){ x.face=null; n++; } }); registrar(d,evId,quem,`Biometrias apagadas (${n})`); raw.gravar(d); return n; },
  async anonimizar(evId, quem){ const d=db(); let i=0; d.p.forEach(x=>{ if(x.ev===evId){ x.nome='Participante '+(++i); x.cpf=''; x.email=''; x.face=null; } }); registrar(d,evId,quem,'Participantes anonimizados'); raw.gravar(d); },
  async registrar(evId, quem, acao){ const d=db(); registrar(d,evId,quem,acao); raw.gravar(d); },
  async logs(evId){ return db().log.filter(l=>!evId || l.ev===evId); },
  async exportar(){ return db(); },
  async importar(d){ if(!d || !Array.isArray(d.ev) || !Array.isArray(d.p)) throw new Error('Arquivo de backup inválido'); d.log=d.log||[]; raw.gravar(d); },
  async recriarDemo(){ raw.gravar(seed()); },
  async apagarTudo(){ raw.gravar({v:1, ev:[], p:[], log:[{ts:Date.now(), ev:null, quem:'Admin', acao:'Tudo apagado'}]}); }
};
/* avisa a página quando outra aba (cadastro, recepção, admin) mudar os dados */
CK.aoMudar = fn => window.addEventListener('storage', e => { if(e.key===CK.KEY) fn(); });

/* ---------- QR, etiqueta e impressão ---------- */
CK.qrSvg = txt => { if(typeof qrcode!=='function') return '<svg viewBox="0 0 10 10"><text x="1" y="6" font-size="3">QR</text></svg>';
  const q=qrcode(0,'M'); q.addData(txt); q.make(); return q.createSvgTag({cellSize:2, margin:0, scalable:true}); };
CK.qrTxt = p => 'CK:' + p.cod;
CK.labelHTML = (p, ev) => { const e=CK.ETQ[ev.etq]||CK.ETQ['90x50'], c=ev.campos, esc=CK.esc;
  const fs=Math.min(e.h*0.3, e.w*0.088), nm=CK.nomeCracha(p.nome), size=nm.length>16 ? fs*0.82 : fs;
  return `<div class="label" style="width:${e.w}mm;height:${e.h}mm;font-size:${size}mm"><div class="lt"><div class="ln">${esc(nm)}</div>`+
    (c.empresa.et&&p.empresa?`<div class="le">${esc(p.empresa)}</div>`:'')+(c.cargo.et&&p.cargo?`<div class="lc">${esc(p.cargo)}</div>`:'')+(c.setor.et&&p.setor?`<div class="lc">${esc(p.setor)}</div>`:'')+
    (e.h>=40?`<div class="lv">${esc(ev.nome)}</div>`:'')+`</div><div class="lq" style="height:${Math.min(e.h-6,e.w*0.34)}mm">${CK.qrSvg(CK.qrTxt(p))}</div></div>`; };
function areaImpressao(){ let a=CK.$('#print-area'); if(!a){ a=document.createElement('div'); a.id='print-area'; document.body.appendChild(a); }
  let s=CK.$('#page-style'); if(!s){ s=document.createElement('style'); s.id='page-style'; document.head.appendChild(s); } return [a,s]; }
CK.imprimir = (html, page, cls) => { const [a,s]=areaImpressao(); s.textContent=page; a.innerHTML=html; document.body.classList.add(cls);
  setTimeout(()=>{ try{ window.print(); }catch(e){ CK.toast('Impressão indisponível aqui'); } },60); };
window.addEventListener('afterprint', () => { document.body.classList.remove('print-label','print-report'); const a=CK.$('#print-area'); if(a) a.innerHTML=''; });
CK.imprimirEtiqueta = (p, ev) => { const e=CK.ETQ[ev.etq]||CK.ETQ['90x50']; CK.imprimir(CK.labelHTML(p,ev), `@page{size:${e.w}mm ${e.h}mm;margin:0}`, 'print-label'); };

/* ---------- câmera e reconhecimento facial ---------- */
const streams = new Set();
CK.abrirCam = async (video, facing) => {
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Câmera indisponível. Use o Chrome em um endereço https.');
  let s; try { s = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing}, width:{ideal:640}, height:{ideal:480}}, audio:false}); }
  catch(e){ throw new Error(e.name==='NotAllowedError' ? 'Permissão da câmera negada. Libere no cadeado ao lado do endereço.' : 'Não foi possível abrir a câmera.'); }
  streams.add(s); video.srcObject=s; await video.play(); return s; };
CK.fecharCam = video => { const s=video.srcObject; if(s){ s.getTracks().forEach(t=>t.stop()); streams.delete(s); } video.srcObject=null; };
let faceReady = null;
CK.carregarFace = () => { if(faceReady) return faceReady;
  faceReady = (async () => { await CK.loadScript(CK.LIB_FACE); await faceapi.tf.ready();
    await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(CK.MODELS), faceapi.nets.faceLandmark68Net.loadFromUri(CK.MODELS), faceapi.nets.faceRecognitionNet.loadFromUri(CK.MODELS)]); })();
  faceReady.catch(()=>{ faceReady=null; }); return faceReady; };
CK.detectar = video => faceapi.detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({inputSize:320, scoreThreshold:.5})).withFaceLandmarks().withFaceDescriptors();
CK.dist = (a,b) => { let s=0; for(let i=0;i<a.length;i++){ const d=a[i]-b[i]; s+=d*d; } return Math.sqrt(s); };

/* ---------- formulário de participante (cadastro e balcão) ---------- */
CK.camposHTML = (ev, pref) => CK.CAMPOS.filter(f=>ev.campos[f.k].ex).map(f => {
  const ob=ev.campos[f.k].ob, id=pref+f.k, lb=`<span>${f.l}${ob?' <em>*</em>':''}</span>`;
  if(f.k==='idade') return `<label class="fld">${lb}<select id="${id}"><option value="">Selecione</option>${CK.FAIXAS.map(x=>`<option>${x}</option>`).join('')}</select><small>Pedimos a faixa, não a idade exata.</small></label>`;
  const t=f.k==='email'?'email':'text', ex=f.k==='cpf'?' inputmode="numeric" maxlength="14" placeholder="000.000.000-00"':'', ac=f.k==='nome'?' autocomplete="name"':f.k==='email'?' autocomplete="email"':f.k==='empresa'?' autocomplete="organization"':'';
  return `<label class="fld">${lb}<input id="${id}" type="${t}"${ex}${ac}></label>`; }).join('');
CK.lerCampos = (ev, pref, root) => { const d={}, erros=[];
  root.querySelectorAll('.fld').forEach(f=>f.classList.remove('bad'));
  for(const f of CK.CAMPOS){ const c=ev.campos[f.k]; if(!c.ex) continue; const el=document.getElementById(pref+f.k); const v=(el?el.value:'').trim(); d[f.k]=v;
    let e=''; if(c.ob && !v) e='Preencha '+f.l.toLowerCase(); else if(f.k==='cpf' && v && !CK.cpfOK(v)) e='CPF inválido'; else if(f.k==='email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) e='E-mail inválido';
    if(e){ erros.push(e); el && el.closest('.fld').classList.add('bad'); } }
  if(d.cpf) d.cpf=CK.soDig(d.cpf); return {d, erros}; };
CK.mascaraCPF = root => root.addEventListener('input', e => { if(e.target.id && e.target.id.endsWith('cpf')) e.target.value=CK.fmtCPF(e.target.value); });

/* ---------- topo padrão ---------- */
CK.aviso = '<div class="demo">Versão de teste com dados fictícios, salvos só neste navegador.</div>';
})();
