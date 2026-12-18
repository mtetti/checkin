<img src="assets/logo/logo.svg" alt="Tô na Lista" height="56">

# Tô na Lista · BFLAB + Mtetti

Sistema web de check-in e credenciamento para eventos: cadastro público, recepção com 3 modos de check-in (nome/CPF, QR code e reconhecimento facial), impressão de etiqueta e relatórios.

**No ar:** https://tonalista.events/ (o antigo https://tonalista.github.io/checkin/ redireciona para cá; `tonalista.net.br` também aponta para o mesmo site).

> **Versão de teste** com dados fictícios. Com o `config.js` preenchido os dados ficam no **Supabase** (projeto `checkin`, organização Mtetti) e são compartilhados entre aparelhos. Com o `config.js` vazio, tudo roda só no navegador.

## Páginas

| Página | Para quem | Acesso |
|---|---|---|
| `cadastro.html?e=<evento>` | Participante | Público, só o formulário |
| `recepcao.html?e=<evento>` | Recepcionista | PIN do evento + nome |
| `admin.html` | Organizador | E-mail e senha (a primeira conta criada vira administradora) |
| `telao.html` | Telão de LED do sorteio | Aberta pelo admin (Sorteio › Telão de LED), no mesmo computador |
| `relatorio.html` | Organizador | Relatório completo de presença no visual do painel, pronto para salvar em PDF (aberto pelo botão em Relatórios) |
| `index.html` | Público | Tela "em construção" com link para o painel |
| `testes.html` | Testes | Lista os eventos de exemplo com os 3 links (não aparece em buscadores) |

Evento de exemplo: `encontro-fornecedores`, PIN `1234`.

## Como testar

1. Abra `testes.html` (GitHub Pages ou servidor local, a câmera só funciona em `https` ou `localhost`).
2. Abra o **Cadastro** numa aba e a **Recepção** em outra. As inscrições aparecem na recepção na hora.
3. Facial: no cadastro, marque a autorização e tire a selfie. Na recepção, use a aba **Rosto**.
4. No **Admin**: painel, relatórios com filtros (Excel e PDF), links e QR do evento, configuração de campos, modos e etiqueta, e a aba de LGPD.

Servidor local: `python3 -m http.server` na pasta do projeto e abra `http://localhost:8000`.

## Estrutura

```
index.html        tela "em construção" (página inicial do domínio)
testes.html       página de testes
cadastro.html     inscrição do participante (+ selfie opcional)
recepcao.html     check-in: nome/CPF, QR code, rosto, cadastro rápido
admin.html        painel, relatórios (filtros, resumo por grupo, importar lista), sorteio, links, configuração, LGPD
relatorio.html    relatório completo de presença (PDF)
telao.html        2ª tela do sorteio para telão de LED (tamanho e posição em pixels)
assets/core.js    camada de dados (demo ou Supabase), CPF, etiqueta, impressão, câmera e rosto
config.js         conexão com o Supabase
supabase/schema.sql  banco: tabelas, regras de acesso e funções
supabase/sincronizacao.sql  atualização de dez/2026 para bancos já criados
supabase/cidade-sorteio.sql  cidade/UF e número de chegada (rodar depois do sincronizacao.sql)
supabase/desfazer.sql  desfazer check-in na recepção (rodar depois do cidade-sorteio.sql)
assets/style.css  estilos compartilhados
```

## Banco de dados (Supabase)

- `supabase/schema.sql`: tabelas, regras de acesso, funções e dados de exemplo. Cole no SQL Editor e rode (pode rodar de novo sem perder dados).
- `supabase/sincronizacao.sql`: para bancos criados antes de dez/2026. Acrescenta a sincronização por mudanças (só acrescenta; as páginas antigas continuam funcionando).
- `supabase/cidade-sorteio.sql`: depois do anterior. Campos Cidade e Estado (UF) e o número de chegada: cada check-in recebe 1, 2, 3… por evento (contador `ci_seq` travado na transação, sem repetir nem pular com várias mesas), guardado em `ci.n`, impresso na etiqueta (opção `num_etq`) e usado no sorteio. Numera também os check-ins que já existiam. Traz ainda `ck_adm_importar`: importa até 1000 pessoas por chamada de uma planilha (origem `lista`; só o nome é obrigatório; pula quem já está no evento).
- `supabase/desfazer.sql`: função `ck_rec_desfazer`, usada pelo botão **Desfazer** da recepção (se marcou a pessoa errada). Pede o PIN, volta a pessoa para "aguardando" e registra no histórico. O número de chegada não é reaproveitado.
- `config.js`: URL do projeto e chave **publishable** (pública por natureza). A chave secreta **nunca** vai para este repositório.
- As tabelas ficam fechadas (RLS ligado, sem políticas). Tudo passa por funções:
  - **Público:** `ck_evento_publico` (sem PIN) e `ck_inscrever`
  - **Recepção:** `ck_rec_*`, sempre conferindo o PIN do evento
  - **Admin:** `ck_adm_*`, só para quem está logado e na tabela `ck_admins`
- O primeiro usuário criado pelo `admin.html` vira administrador (gatilho `ck_primeiro_admin`). Outros admins: `insert into ck_admins(user_id, email) select id, email from auth.users where email = '...';`
- Recepção e painel atualizam a cada 5 segundos, mas só baixam o que mudou: a lista inteira vem uma vez (`ck_rec_sync` / `ck_adm_sync` com `p_desde = 0`) e depois só as linhas alteradas e as excluídas. A recepção recebe uma linha enxuta (sem e-mail, LGPD nem rosto); os rostos vêm uma vez, só quando alguém abre o modo Rosto (`ck_rec_rostos`). Os dados do evento são relidos a cada 60 s.

## Importar lista

No admin, Relatórios › Importar lista: planilha do Excel (.xlsx), CSV (ponto e vírgula ou vírgula, UTF-8 ou o padrão do Excel em português) ou colar as colunas direto do Excel. O .xlsx é lido no navegador, sem biblioteca (é um zip de XML; usa `DecompressionStream`). As colunas são reconhecidas pelos títulos (Nome, CPF, E-mail, Empresa, Cargo, Setor, Cidade, UF/Estado, Faixa etária) e podem ser trocadas antes de importar. CPF que o Excel guardou como número volta com os zeros da frente; estado por extenso vira UF.

## Bibliotecas (CDN)

- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4: gerar QR code
- [jsQR](https://github.com/cozmo/jsQR) 1.4.0: ler QR pela câmera
- [@vladmandic/face-api](https://github.com/vladmandic/face-api) 1.7.15: detecção e reconhecimento facial no navegador
- [@supabase/supabase-js](https://github.com/supabase/supabase-js) 2.120.0: conexão com o banco

## LGPD

- Aceite de privacidade e confirmação de maioridade no cadastro.
- Biometria facial opcional, com consentimento separado. Guarda só o vetor numérico (128 números), nunca a foto.
- A recepcionista sempre confirma o reconhecimento facial antes do check-in.
- Apagar biometrias e anonimizar participantes pelo Admin; registro de ações.

---
BFLAB · protótipo de teste

## Marca

- Nome: **Tô na Lista** (sempre separado e com acento). Domínios escolhidos: `tonalista.events` e `tonalista.net.br`.
- Cores: petróleo `#0F3D3E` e laranja `#F97316` (cores da Mtetti), creme `#FFEDD5` de apoio.
- Logo: crachá pendurado num cordão em forma de check. Arquivos em `assets/logo/`, com o texto já convertido em curvas (não depende de fonte instalada):
  - `logo.svg` (fundo claro) e `logo-branco.svg` (fundo escuro)
  - `icone.svg` e `icone-branco.svg` (só o crachá)
  - `app-icone.svg`, `favicon.svg`, `apple-touch-icon.png`, `icone-192.png`, `icone-512.png`
  - `og.png`: prévia do link no WhatsApp e redes (1200×630)
- Fonte do logo: Bricolage Grotesque (SIL Open Font License). A interface usa Inter.

