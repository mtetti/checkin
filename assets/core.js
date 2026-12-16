/* Tô na Lista — núcleo compartilhado (BFLAB)
 * Camada de dados: sem config.js os dados ficam no navegador (demo);
 * com config.js preenchido, tudo vai para o Supabase (supabase/schema.sql).
 */
(() => {
const CK = window.CK = {};

/* ---------- constantes ---------- */
CK.KEY = 'bflab_checkin_v1';
CK.SENHA_ADMIN_DEMO = 'bflab2026';
CK.CAMPOS = [{k:'nome',l:'Nome completo'},{k:'cpf',l:'CPF'},{k:'email',l:'E-mail'},{k:'cargo',l:'Cargo'},{k:'empresa',l:'Empresa'},{k:'setor',l:'Setor'},{k:'cidade',l:'Cidade'},{k:'uf',l:'Estado (UF)'},{k:'idade',l:'Faixa etária'}];
CK.UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
CK.FAIXAS = ['18 a 24','25 a 34','35 a 44','45 a 54','55 a 64','65 ou mais'];
CK.ETQ = {'90x50':{w:90,h:50,l:'90 × 50 mm'},'100x60':{w:100,h:60,l:'100 × 60 mm'},'62x29':{w:62,h:29,l:'62 × 29 mm (Brother QL)'}};
CK.MODO = {nome:'Nome/CPF',qr:'QR code',facial:'Rosto',balcao:'Balcão'};
CK.ORIGEM = {pre:'Pré-cadastro', balcao:'Na hora', lista:'Lista importada'};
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
          modos:{nome:true,qr:true,facial:true}, etq:'90x50', ret:30, pin:CK.pin(), num_etq:true, ci_seq:0, criado:Date.now()};
};
CK.vazio = () => ({nome:'',cpf:'',email:'',cargo:'',empresa:'',setor:'',cidade:'',uf:'',idade:''});
// eventos criados antes de um campo existir: o campo novo vem desligado
CK.ajustarEvento = e => { if(!e || typeof e !== 'object') return e; e.campos = e.campos || {};
  CK.CAMPOS.forEach(f => { if(!e.campos[f.k]) e.campos[f.k] = {ex:false, ob:false, et:false}; });
  if(e.num_etq === undefined) e.num_etq = true; return e; };
const ajustar = x => Array.isArray(x) ? x.map(CK.ajustarEvento) : CK.ajustarEvento(x);

function seed(){
  const ev = CK.novoEvento('Encontro Regional de Fornecedores');
  ev.slug = 'encontro-fornecedores'; ev.pin = '1234'; ev.local = 'Centro de Convenções (exemplo)';
  const pick = a => a[Math.floor(Math.random()*a.length)];
  const nomes=['Ana','Bruno','Carla','Danilo','Eduarda','Fábio','Gabriela','Henrique','Isabela','João','Karina','Lucas','Mariana','Nicolas','Olívia','Paulo','Rafaela','Sérgio','Tatiane','Vinícius','Yasmin','Rodrigo','Letícia','Marcos','Fernanda','Gustavo','Juliana','André','Camila','Otávio'];
  const sobren=['Almeida','Barbosa','Cardoso','Duarte','Esteves','Ferraz','Gomes','Lima','Moreira','Nogueira','Oliveira','Pereira','Queiroz','Ribeiro','Santos','Teixeira','Vasconcelos','Zanetti'];
  const emps=['Metalúrgica Alvorada','Logística Horizonte','Tecnova Sistemas','Agro Campos Verdes','Grupo Ventura','Construtora Pilar'];
  const sets=['Comercial','Financeiro','Operações','RH','TI','Marketing','Diretoria'];
  const cars=['Analista','Assistente','Coordenador(a)','Supervisor(a)','Gerente','Especialista','Diretor(a)'];
  const cids=[['Campinas','SP'],['Campinas','SP'],['Campinas','SP'],['Valinhos','SP'],['Vinhedo','SP'],['Jundiaí','SP'],['Sumaré','SP'],['Indaiatuba','SP'],['São Paulo','SP'],['São Paulo','SP'],['Belo Horizonte','MG'],['Curitiba','PR']];
  const p = nomes.map((n,i) => { const sn=pick(sobren), [cid,uf]=pick(cids);
    const x={id:CK.uid(), ev:ev.id, cod:CK.codigo(), nome:n+' '+sn, cpf:CK.cpfFake(), email:CK.norm(n+'.'+sn)+'@exemplo.com', cargo:pick(cars), empresa:pick(emps), setor:pick(sets), cidade:cid, uf,
      idade:CK.FAIXAS[Math.min(5,Math.floor(Math.random()*5.4))], origem:i>26?'balcao':'pre', em:Date.now()-86400000*(3+i%5), lgpd:{priv:Date.now()-86400000*3,bio:null}, face:null, ci:null};
    if (i<18 || x.origem==='balcao') x.ci = {ts:Date.now()-Math.floor(5+Math.random()*150)*60000, modo:x.origem==='balcao'?'balcao':(Math.random()<.6?'qr':'nome'), por:pick(['Recepção 1','Recepção 2'])};
    return x; });
  // número de chegada na ordem dos check-ins
  p.filter(x=>x.ci).sort((a,b)=>a.ci.ts-b.ci.ts).forEach((x,i)=>x.ci.n=i+1); ev.ci_seq=p.filter(x=>x.ci).length;
  return {v:1, ev:[ev], p, log:[{ts:Date.now(), ev:ev.id, quem:'Sistema', acao:'Dados de exemplo criados'}]};
}

/* ---------- camada de dados ----------
 * Duas implementações com as mesmas funções:
 *  - demo: localStorage do navegador (sem config.js)
 *  - supabase: banco na nuvem, tudo via funções RPC (config.js preenchido)
 * Público: eventoPublico, inscrever | Recepção (PIN): recEntrar, recParticipantes, recRostos, recCheckin, recDesfazer, recInscrever, recRegistrar
 * Admin: admSessao, admLogin, admCriarConta, admSair, eventos, salvarEvento, participantes, importarLista, remover, apagarBiometrias, anonimizar, registrar, logs
 */
const semPin = ev => { if(!ev) return null; const x={...ev}; delete x.pin; return x; };

/* ----- demo (localStorage) ----- */
const raw = {
  ler(){ try { const s=localStorage.getItem(CK.KEY); if(s){ const d=JSON.parse(s); if(d && Array.isArray(d.ev) && Array.isArray(d.p)) return d; } } catch(e){} return null; },
  gravar(d){ try { localStorage.setItem(CK.KEY, JSON.stringify(d)); } catch(e){ CK.toast('Não foi possível salvar neste navegador'); throw e; } }
};
const db = () => { let d=raw.ler(); if(!d){ d=seed(); raw.gravar(d); } d.log=d.log||[];
  // dados salvos antes do número de chegada: numera os check-ins que faltam, na ordem
  d.ev.forEach(e => { const sem = d.p.filter(x => x.ev===e.id && x.ci && !x.ci.n); if(!sem.length) return;
    let n = Math.max(e.ci_seq||0, ...d.p.filter(x => x.ev===e.id && x.ci && x.ci.n).map(x => x.ci.n));
    sem.sort((a,b) => a.ci.ts-b.ci.ts).forEach(x => x.ci.n = ++n); e.ci_seq = n; raw.gravar(d); });
  return d; };
const registrar = (d, evId, quem, acao) => { d.log.unshift({ts:Date.now(), ev:evId, quem:quem||'Sistema', acao}); if(d.log.length>1000) d.log.length=1000; };
const evPorPin = (d, slug, pin) => { const e=d.ev.find(x=>x.slug===slug); if(!e) throw new Error('Evento não encontrado'); if(String(e.pin)!==String(pin||'').trim()) throw new Error('PIN incorreto'); return e; };
const inserir = (d, e, dados, origem, quem) => {
  const nome=String(dados.nome||'').trim(); if(!nome) throw new Error('Preencha o nome completo');
  const cpf=CK.soDig(dados.cpf);
  if(cpf && d.p.some(x=>x.ev===e.id && x.cpf===cpf)) throw new Error('Este CPF já está inscrito neste evento');
  const face = e.modos.facial && origem==='pre' && Array.isArray(dados.face) && dados.face.length===128 ? dados.face : null;
  const p={id:CK.uid(), ev:e.id, cod:CK.codigo(), ...CK.vazio(), ...dados, nome, cpf, origem, em:Date.now(), lgpd:{priv:Date.now(), bio:face?Date.now():null}, face, ci:null};
  d.p.push(p); registrar(d, e.id, quem, (origem==='balcao'?'Cadastro na recepção: ':'Inscrição: ')+nome+(face?' (com rosto)':'')); return p;
};
// importar lista: mesmas regras do banco (ck_adm_importar)
const chaveNome = s => CK.norm(s).trim().replace(/\s+/g, ' ');
const importarDemo = (d, e, lista, pular, quem) => { let ok = 0; const ign = [], nomes = new Set(d.p.filter(x => x.ev === e.id).map(x => chaveNome(x.nome)));
  lista.forEach((x, i) => { const l = x.l || i + 1, nome = String(x.nome || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    if(!nome){ ign.push({l, m:'sem nome'}); return; }
    let cpf = CK.soDig(x.cpf); if(cpf.length !== 11) cpf = '';
    if(pular && ((cpf && d.p.some(p => p.ev === e.id && p.cpf === cpf)) || (!cpf && nomes.has(chaveNome(nome))))){ ign.push({l, m:'já estava na lista'}); return; }
    if(cpf && d.p.some(p => p.ev === e.id && p.cpf === cpf)){ ign.push({l, m:'CPF repetido'}); return; }
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x.email || '').trim()) ? String(x.email).trim() : '';
    d.p.push({id:CK.uid(), ev:e.id, cod:CK.codigo(), ...CK.vazio(), nome, cpf, email, cargo:String(x.cargo || '').trim(), empresa:String(x.empresa || '').trim(), setor:String(x.setor || '').trim(),
      cidade:String(x.cidade || '').trim(), uf:CK.UFS.includes(String(x.uf || '').toUpperCase()) ? String(x.uf).toUpperCase() : '', idade:CK.FAIXAS.includes(x.idade) ? x.idade : '',
      origem:'lista', em:Date.now(), lgpd:{lista:Date.now()}, face:null, ci:null});
    nomes.add(chaveNome(nome)); ok++; });
  registrar(d, e.id, quem, `Lista importada: ${ok} pessoa(s)` + (ign.length ? `, ${ign.length} linha(s) pulada(s)` : '')); return {ok, ign}; };
const storeDemo = {
  modo: 'demo',
  async eventoPublico(slug){ return ajustar(semPin(db().ev.find(e=>e.slug===slug))); },
  async inscrever(slug, dados){ const d=db(); const e=d.ev.find(x=>x.slug===slug); if(!e) throw new Error('Evento não encontrado');
    const p=inserir(d, e, dados, 'pre', 'Participante'); raw.gravar(d); return {id:p.id, cod:p.cod, nome:p.nome, face:!!p.face}; },
  async recEntrar(slug, pin, quem){ const d=db(); const e=evPorPin(d, slug, pin); registrar(d, e.id, quem||'Recepção', 'Entrou na recepção'); raw.gravar(d); return ajustar(semPin(e)); },
  async recParticipantes(slug, pin){ const d=db(); const e=evPorPin(d, slug, pin); return d.p.filter(x=>x.ev===e.id); },
  async recCheckin(slug, pin, id, modo, por){ const d=db(); const e=evPorPin(d, slug, pin); const p=d.p.find(x=>x.id===id && x.ev===e.id); if(!p) throw new Error('Participante não encontrado');
    if(p.ci) return {p, ja:true};
    e.ci_seq=(e.ci_seq||0)+1; p.ci={ts:Date.now(), modo, por:por||'Recepção', n:e.ci_seq}; registrar(d, e.id, por, `Check-in de ${p.nome} (${CK.MODO[modo]}) · nº ${e.ci_seq}`); raw.gravar(d); return {p, ja:false}; },
  async recDesfazer(slug, pin, id, por){ const d=db(); const e=evPorPin(d, slug, pin); const p=d.p.find(x=>x.id===id && x.ev===e.id); if(!p) throw new Error('Participante não encontrado');
    if(p.ci){ registrar(d, e.id, por, `Check-in desfeito: ${p.nome}` + (p.ci.n ? ` · nº ${p.ci.n}` : '')); p.ci=null; raw.gravar(d); } return p; },
  async recInscrever(slug, pin, dados, por){ const d=db(); const e=evPorPin(d, slug, pin); const p=inserir(d, e, dados, 'balcao', por||'Recepção'); raw.gravar(d); return p; },
  async recRostos(){}, // na demo os rostos já vêm junto
  async recRegistrar(slug, pin, quem, acao){ const d=db(); const e=evPorPin(d, slug, pin); registrar(d, e.id, quem, acao); raw.gravar(d); },
  async admSessao(){ return sessionStorage.getItem('ck_admin')==='1' ? {admin:true, email:'Admin'} : null; },
  async admLogin(email, senha){ if(senha!==CK.SENHA_ADMIN_DEMO) throw new Error('Senha incorreta'); sessionStorage.setItem('ck_admin','1'); return {admin:true, email:'Admin'}; },
  async admCriarConta(){ throw new Error('Na versão sem servidor use a senha de teste'); },
  async admSair(){ sessionStorage.removeItem('ck_admin'); },
  async eventos(){ return ajustar(db().ev.slice().sort((a,b)=>(b.criado||0)-(a.criado||0))); },
  async salvarEvento(ev, quem){ const d=db(); const i=d.ev.findIndex(x=>x.id===ev.id);
    if(i<0){ if(d.ev.some(x=>x.slug===ev.slug)) ev.slug += '-' + Math.random().toString(36).slice(2,5); d.ev.push(ev); registrar(d,ev.id,quem,'Evento criado: '+ev.nome); }
    else { ev.ci_seq=d.ev[i].ci_seq||0; d.ev[i]=ev; registrar(d,ev.id,quem,'Evento alterado'); }
    raw.gravar(d); return ajustar(ev); },
  async participantes(evId){ return db().p.filter(x=>x.ev===evId); },
  async importarLista(evId, lista, pular, quem){ const d=db(); const e=d.ev.find(x=>x.id===evId); if(!e) throw new Error('Evento não encontrado'); const r=importarDemo(d, e, lista, pular, quem); raw.gravar(d); return r; },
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

/* ----- Supabase (nuvem) ----- */
function storeSupabase(cfg){
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const msg = m => /fetch|network|load failed/i.test(m||'') ? 'Sem conexão com o servidor. Confira a internet.' : (m||'Erro no servidor');
  const rpc = async (fn, args) => { let r; try { r = await sb.rpc(fn, args||{}); } catch(e){ throw new Error(msg(e.message)); }
    if(r.error) throw new Error(msg(r.error.message)); return r.data; };
  const eu = () => rpc('ck_adm_eu');
  /* lista local: baixa tudo uma vez e depois só o que mudou (ck_rec_sync / ck_adm_sync).
   * Se o banco ainda não tiver as funções novas, volta para a lista completa. */
  const listas = new Map();
  let semSync = false;
  const semFuncao = e => /could not find the function|PGRST202/i.test(e.message || '');
  async function sincronizar(chave, chamar, antigo){
    if(semSync) return antigo();
    let L = listas.get(chave); if(!L){ L = {v:0, m:new Map(), rostos:new Map()}; listas.set(chave, L); }
    for(let tent = 0; tent < 2; tent++){
      let r; try { r = await chamar(L.v); } catch(e){ if(semFuncao(e)){ semSync = true; return antigo(); } throw e; }
      if(r.tudo) L.m.clear();
      for(const p of r.p){ if(p.f && L.rostos.has(p.id)) p.face = L.rostos.get(p.id); else if(p.f === false) L.rostos.delete(p.id); L.m.set(p.id, p); }
      for(const id of r.rm){ L.m.delete(id); L.rostos.delete(id); }
      L.v = r.v;
      if(r.tudo || L.m.size === r.n) break;
      L.v = 0; // a conta não bateu com o servidor: baixa tudo de novo
    }
    return [...L.m.values()];
  }
  return {
    modo: 'supabase',
    eventoPublico: slug => rpc('ck_evento_publico', {p_slug:slug}).then(ajustar),
    inscrever: (slug, dados) => rpc('ck_inscrever', {p_slug:slug, p_dados:dados}),
    recEntrar: (slug, pin, quem) => rpc('ck_rec_entrar', {p_slug:slug, p_pin:pin, p_quem:quem}).then(ajustar),
    recParticipantes: (slug, pin) => sincronizar('rec:' + slug, v => rpc('ck_rec_sync', {p_slug:slug, p_pin:pin, p_desde:v}),
                                                   () => rpc('ck_rec_participantes', {p_slug:slug, p_pin:pin})),
    // rostos só para quem abre o modo Rosto, e só os que ainda faltam
    async recRostos(slug, pin){
      const L = listas.get('rec:' + slug); if(!L) return;
      const faltam = [...L.m.values()].filter(p => p.f && !L.rostos.has(p.id)).map(p => p.id);
      for(let i = 0; i < faltam.length; i += 400){
        const r = await rpc('ck_rec_rostos', {p_slug:slug, p_pin:pin, p_ids:faltam.slice(i, i + 400)}) || {};
        for(const id in r){ L.rostos.set(id, r[id]); const p = L.m.get(id); if(p) p.face = r[id]; }
      }
    },
    recCheckin: (slug, pin, id, modo, por) => rpc('ck_rec_checkin', {p_slug:slug, p_pin:pin, p_id:id, p_modo:modo, p_por:por}),
    recDesfazer: (slug, pin, id, por) => rpc('ck_rec_desfazer', {p_slug:slug, p_pin:pin, p_id:id, p_por:por}),
    recInscrever: (slug, pin, dados, por) => rpc('ck_rec_inscrever', {p_slug:slug, p_pin:pin, p_dados:dados, p_por:por}),
    recRegistrar: (slug, pin, quem, acao) => rpc('ck_rec_registrar', {p_slug:slug, p_pin:pin, p_quem:quem, p_acao:acao}),
    async admSessao(){ const {data} = await sb.auth.getSession(); return data && data.session ? eu() : null; },
    async admLogin(email, senha){ const {error} = await sb.auth.signInWithPassword({email, password:senha});
      if(error) throw new Error(/invalid login/i.test(error.message) ? 'E-mail ou senha incorretos' : /not confirmed/i.test(error.message) ? 'Confirme o e-mail antes de entrar (veja sua caixa de entrada)' : msg(error.message));
      return eu(); },
    async admCriarConta(email, senha){ const {data, error} = await sb.auth.signUp({email, password:senha, options:{emailRedirectTo: location.href.split('?')[0]}});
      if(error) throw new Error(msg(error.message)); return data && data.session ? eu() : {confirmar:true}; },
    admSair: () => sb.auth.signOut(),
    eventos: () => rpc('ck_adm_eventos').then(ajustar),
    salvarEvento: ev => { const x={...ev}; if(!/^[0-9a-f-]{36}$/.test(x.id||'')) delete x.id; return rpc('ck_adm_salvar_evento', {p_ev:x}).then(ajustar); },
    participantes: evId => sincronizar('adm:' + evId, v => rpc('ck_adm_sync', {p_ev:evId, p_desde:v}),
                                       () => rpc('ck_adm_participantes', {p_ev:evId})),
    importarLista: (evId, lista, pular) => rpc('ck_adm_importar', {p_ev:evId, p_lista:lista, p_pular:pular}),
    remover: id => rpc('ck_adm_remover', {p_id:id}),
    apagarBiometrias: evId => rpc('ck_adm_apagar_bio', {p_ev:evId}),
    anonimizar: evId => rpc('ck_adm_anonimizar', {p_ev:evId}),
    registrar: (evId, quem, acao) => rpc('ck_adm_registrar', {p_ev:evId, p_acao:acao}),
    logs: evId => rpc('ck_adm_logs', {p_ev:evId})
  };
}

const CFG = window.CK_CONFIG || {};
const configurado = !!(CFG.supabaseUrl && CFG.supabaseKey);
if(configurado && window.supabase && window.supabase.createClient) CK.store = storeSupabase(CFG);
else if(configurado){ const falha = async () => { throw new Error('Não foi possível carregar a conexão com o servidor. Recarregue a página.'); };
  CK.store = new Proxy({modo:'supabase'}, {get:(t,k) => k in t ? t[k] : falha}); }
else CK.store = storeDemo;

/* avisa a página quando os dados mudarem: outra aba (demo) ou a cada 5 s (nuvem) */
CK.aoMudar = fn => {
  if(CK.store.modo === 'demo') window.addEventListener('storage', e => { if(e.key===CK.KEY) fn(); });
  else { setInterval(() => { if(!document.hidden) fn(); }, 5000); document.addEventListener('visibilitychange', () => { if(!document.hidden) fn(); }); }
};
document.addEventListener('DOMContentLoaded', () => { if(CK.store.modo !== 'demo') CK.$$('.demo').forEach(d => d.textContent = 'Versão de teste · dados no servidor (Supabase), compartilhados entre aparelhos.'); });

/* ---------- QR, etiqueta e impressão ---------- */
CK.qrSvg = txt => { if(typeof qrcode!=='function') return '<svg viewBox="0 0 10 10"><text x="1" y="6" font-size="3">QR</text></svg>';
  const q=qrcode(0,'M'); q.addData(txt); q.make(); return q.createSvgTag({cellSize:2, margin:0, scalable:true}); };
CK.qrTxt = p => 'CK:' + p.cod;
CK.labelHTML = (p, ev) => { const e=CK.ETQ[ev.etq]||CK.ETQ['90x50'], c=ev.campos, esc=CK.esc;
  const fs=Math.min(e.h*0.3, e.w*0.088), nm=CK.nomeCracha(p.nome), size=nm.length>16 ? fs*0.82 : fs;
  return `<div class="label" style="width:${e.w}mm;height:${e.h}mm;font-size:${size}mm"><div class="lt"><div class="ln">${esc(nm)}</div>`+
    (c.empresa.et&&p.empresa?`<div class="le">${esc(p.empresa)}</div>`:'')+(c.cargo.et&&p.cargo?`<div class="lc">${esc(p.cargo)}</div>`:'')+(c.setor.et&&p.setor?`<div class="lc">${esc(p.setor)}</div>`:'')+
    ((c.cidade.et&&p.cidade)||(c.uf.et&&p.uf)?`<div class="lc">${esc([c.cidade.et?p.cidade:'', c.uf.et?p.uf:''].filter(Boolean).join(' - '))}</div>`:'')+
    (ev.num_etq&&p.ci&&p.ci.n?`<div class="lnum">nº ${p.ci.n}</div>`:'')+ // número de chegada, para o sorteio
    (e.h>=40?`<div class="lv">${esc(ev.nome)}</div>`:'')+`</div><div class="lq" style="height:${Math.min(e.h-6,e.w*0.34)}mm">${CK.qrSvg(CK.qrTxt(p))}</div></div>`; };
function areaImpressao(){ let a=CK.$('#print-area'); if(!a){ a=document.createElement('div'); a.id='print-area'; document.body.appendChild(a); }
  let s=CK.$('#page-style'); if(!s){ s=document.createElement('style'); s.id='page-style'; document.head.appendChild(s); } return [a,s]; }
CK.imprimir = (html, page, cls) => { const [a,s]=areaImpressao(); s.textContent=page; a.innerHTML=html; document.body.classList.add(cls);
  // espera as imagens (logo do cartaz) carregarem antes de abrir a impressão
  const imgs=[...a.querySelectorAll('img')].map(i => i.complete ? 0 : new Promise(r => { i.onload=i.onerror=r; setTimeout(r,2000); }));
  Promise.all(imgs).then(() => setTimeout(()=>{ try{ window.print(); }catch(e){ CK.toast('Impressão indisponível aqui'); } },60)); };
window.addEventListener('afterprint', () => { document.body.classList.remove('print-label','print-report'); const a=CK.$('#print-area'); if(a) a.innerHTML=''; });
CK.imprimirEtiqueta = (p, ev) => { const e=CK.ETQ[ev.etq]||CK.ETQ['90x50']; CK.imprimir(CK.labelHTML(p,ev), `@page{size:${e.w}mm ${e.h}mm;margin:0}`, 'print-label'); };

/* ---------- câmera e reconhecimento facial ---------- */
const streams = new Set();
CK.abrirCam = async (video, facing) => {
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Câmera indisponível. Use o Chrome em um endereço https.');
  // pede exatamente a câmera escolhida (frontal/traseira); se o aparelho não souber dizer, aceita a que houver
  const pedir = f => navigator.mediaDevices.getUserMedia({video:{facingMode:f, width:{ideal:640}, height:{ideal:480}}, audio:false});
  let s; try { try { s = await pedir({exact:facing}); } catch(e){ if(e.name==='NotAllowedError') throw e; s = await pedir({ideal:facing}); } }
  catch(e){ throw new Error(e.name==='NotAllowedError' ? 'Permissão da câmera negada. Libere no cadeado ao lado do endereço.' : 'Não foi possível abrir a câmera.'); }
  streams.add(s); video.srcObject=s; await video.play(); return s; };
// quantas câmeras o aparelho tem (o botão de virar só aparece com mais de uma)
CK.contarCams = async () => { try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').length; } catch(e){ return 0; } };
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
  if(f.k==='uf') return `<label class="fld">${lb}<select id="${id}" autocomplete="address-level1"><option value="">Selecione</option>${CK.UFS.map(x=>`<option>${x}</option>`).join('')}</select></label>`;
  const t=f.k==='email'?'email':'text', ex=f.k==='cpf'?' inputmode="numeric" maxlength="14" placeholder="000.000.000-00"':f.k==='cidade'?' maxlength="80"':'', ac=f.k==='nome'?' autocomplete="name"':f.k==='email'?' autocomplete="email"':f.k==='empresa'?' autocomplete="organization"':f.k==='cidade'?' autocomplete="address-level2"':'';
  return `<label class="fld">${lb}<input id="${id}" type="${t}"${ex}${ac}></label>`; }).join('');
CK.lerCampos = (ev, pref, root) => { const d={}, erros=[];
  root.querySelectorAll('.fld').forEach(f=>f.classList.remove('bad'));
  for(const f of CK.CAMPOS){ const c=ev.campos[f.k]; if(!c.ex) continue; const el=document.getElementById(pref+f.k); const v=(el?el.value:'').trim(); d[f.k]=v;
    let e=''; if(c.ob && !v) e='Preencha '+f.l.toLowerCase(); else if(f.k==='cpf' && v && !CK.cpfOK(v)) e='CPF inválido'; else if(f.k==='email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) e='E-mail inválido';
    if(e){ erros.push(e); el && el.closest('.fld').classList.add('bad'); } }
  if(d.cpf) d.cpf=CK.soDig(d.cpf); return {d, erros}; };
CK.mascaraCPF = root => root.addEventListener('input', e => { if(e.target.id && e.target.id.endsWith('cpf')) e.target.value=CK.fmtCPF(e.target.value); });

/* ---------- ler planilha para importar (sem biblioteca: o .xlsx é um zip de XML) ---------- */
CK.UF_NOMES = {acre:'AC', alagoas:'AL', amapa:'AP', amazonas:'AM', bahia:'BA', ceara:'CE', 'distrito federal':'DF', 'espirito santo':'ES', goias:'GO', maranhao:'MA',
  'mato grosso':'MT', 'mato grosso do sul':'MS', 'minas gerais':'MG', para:'PA', paraiba:'PB', parana:'PR', pernambuco:'PE', piaui:'PI', 'rio de janeiro':'RJ',
  'rio grande do norte':'RN', 'rio grande do sul':'RS', rondonia:'RO', roraima:'RR', 'santa catarina':'SC', 'sao paulo':'SP', sergipe:'SE', tocantins:'TO'};
CK.ufDe = s => { const t = String(s ?? '').trim(); return CK.UFS.includes(t.toUpperCase()) ? t.toUpperCase() : CK.UF_NOMES[CK.norm(t)] || ''; };
CK.lerPlanilha = async file => {
  if(/\.xls$/i.test(file.name || '')) throw new Error('O formato antigo .xls não é lido. No Excel, use Salvar como › Pasta de Trabalho do Excel (.xlsx) ou CSV.');
  const buf = new Uint8Array(await file.arrayBuffer());
  if(buf[0] === 0x50 && buf[1] === 0x4b) return lerXlsx(buf);
  let txt; try { txt = new TextDecoder('utf-8', {fatal:true}).decode(buf); } catch(e){ txt = new TextDecoder('windows-1252').decode(buf); } // CSV do Excel em português
  return CK.linhasDeTexto(txt);
};
// texto colado ou CSV: separa por tabulação (colado do Excel), ponto e vírgula ou vírgula; um nome por linha também vale
CK.linhasDeTexto = txt => {
  txt = String(txt || '').replace(/^﻿/, '');
  const amostra = txt.split(/\r?\n/).slice(0, 30).join('\n'), conta = s => amostra.split(s).length - 1;
  const sep = ['\t', ';', ','].reduce((a, b) => conta(b) > conta(a) ? b : a);
  if(!conta(sep)) return txt.split(/\r?\n/).map(l => [l]);
  const linhas = []; let lin = [], cel = '', aspas = false;
  for(let i = 0; i < txt.length; i++){ const ch = txt[i];
    if(aspas){ if(ch === '"'){ if(txt[i + 1] === '"'){ cel += '"'; i++; } else aspas = false; } else cel += ch; continue; }
    if(ch === '"' && cel === ''){ aspas = true; continue; }
    if(ch === sep){ lin.push(cel); cel = ''; continue; }
    if(ch === '\n' || ch === '\r'){ if(ch === '\r' && txt[i + 1] === '\n') i++; lin.push(cel); linhas.push(lin); lin = []; cel = ''; continue; }
    cel += ch; }
  if(cel !== '' || lin.length){ lin.push(cel); linhas.push(lin); }
  return linhas;
};
async function lerXlsx(buf){
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), td = new TextDecoder();
  let fim = -1; for(let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if(dv.getUint32(i, true) === 0x06054b50){ fim = i; break; }
  if(fim < 0) throw new Error('Esse arquivo não parece uma planilha .xlsx');
  const arqs = {}; let p = dv.getUint32(fim + 16, true);
  for(let k = dv.getUint16(fim + 10, true); k > 0 && dv.getUint32(p, true) === 0x02014b50; k--){
    const nl = dv.getUint16(p + 28, true);
    arqs[td.decode(buf.subarray(p + 46, p + 46 + nl))] = {met:dv.getUint16(p + 10, true), tam:dv.getUint32(p + 20, true), off:dv.getUint32(p + 42, true)};
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true); }
  const abrir = async nome => { const a = arqs[nome]; if(!a) return null;
    const ini = a.off + 30 + dv.getUint16(a.off + 26, true) + dv.getUint16(a.off + 28, true), dados = buf.subarray(ini, ini + a.tam);
    if(a.met === 0) return td.decode(dados);
    if(a.met !== 8 || typeof DecompressionStream === 'undefined') throw new Error('Este navegador não abre a planilha. Salve como CSV ou atualize o Chrome.');
    return new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
  const xml = t => new DOMParser().parseFromString(t, 'application/xml'), tags = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  let alvo = 'xl/worksheets/sheet1.xml'; // primeira aba da planilha
  const wb = await abrir('xl/workbook.xml'), rels = await abrir('xl/_rels/workbook.xml.rels');
  if(wb && rels){ const s = tags(xml(wb), 'sheet')[0], rid = s && (s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    const r = rid && tags(xml(rels), 'Relationship').find(x => x.getAttribute('Id') === rid);
    if(r){ const t = r.getAttribute('Target').replace(/^\//, ''); alvo = t.startsWith('xl/') ? t : 'xl/' + t; } }
  const ss = await abrir('xl/sharedStrings.xml'), textos = ss ? tags(xml(ss), 'si').map(si => tags(si, 't').map(t => t.textContent).join('')) : [];
  const sh = await abrir(alvo); if(!sh) throw new Error('Não achei a primeira aba da planilha');
  const col = r => { let n = 0; for(const ch of r.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const linhas = [];
  for(const row of tags(xml(sh), 'row')){ const lin = [];
    for(const c of tags(row, 'c')){ const t = c.getAttribute('t'), v = tags(c, 'v')[0], r = c.getAttribute('r');
      const val = t === 's' ? textos[+(v && v.textContent)] : t === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('') : v ? v.textContent : '';
      lin[r ? col(r) : lin.length] = val ?? ''; }
    const n = +row.getAttribute('r'); linhas[n ? n - 1 : linhas.length] = Array.from(lin, x => x ?? ''); }
  return Array.from(linhas, l => l || []);
}

/* ---------- topo padrão ---------- */
CK.aviso = '<div class="demo">Versão de teste com dados fictícios, salvos só neste navegador.</div>';
})();
