# Check-in de eventos · BFLAB + Mtetti

Sistema web de check-in e credenciamento para eventos: cadastro público, recepção com 3 modos de check-in (nome/CPF, QR code e reconhecimento facial), impressão de etiqueta e relatórios.

> **Versão de teste** com dados fictícios. Com o `config.js` preenchido os dados ficam no **Supabase** (projeto `checkin`, organização Mtetti) e são compartilhados entre aparelhos. Com o `config.js` vazio, tudo roda só no navegador.

## Páginas

| Página | Para quem | Acesso |
|---|---|---|
| `cadastro.html?e=<evento>` | Participante | Público, só o formulário |
| `recepcao.html?e=<evento>` | Recepcionista | PIN do evento + nome |
| `admin.html` | Organizador | E-mail e senha (a primeira conta criada vira administradora) |
| `index.html` | Testes | Lista os eventos com os 3 links |

Evento de exemplo: `encontro-fornecedores`, PIN `1234`.

## Como testar

1. Abra `index.html` (GitHub Pages ou servidor local, a câmera só funciona em `https` ou `localhost`).
2. Abra o **Cadastro** numa aba e a **Recepção** em outra. As inscrições aparecem na recepção na hora.
3. Facial: no cadastro, marque a autorização e tire a selfie. Na recepção, use a aba **Rosto**.
4. No **Admin**: painel, relatórios com filtros (Excel e PDF), links e QR do evento, configuração de campos, modos e etiqueta, e a aba de LGPD.

Servidor local: `python3 -m http.server` na pasta do projeto e abra `http://localhost:8000`.

## Estrutura

```
index.html        página de testes
cadastro.html     inscrição do participante (+ selfie opcional)
recepcao.html     check-in: nome/CPF, QR code, rosto, cadastro rápido
admin.html        painel, relatórios, links, configuração, LGPD
assets/core.js    camada de dados (demo ou Supabase), CPF, etiqueta, impressão, câmera e rosto
config.js         conexão com o Supabase
supabase/schema.sql  banco: tabelas, regras de acesso e funções
assets/style.css  estilos compartilhados
```

## Banco de dados (Supabase)

- `supabase/schema.sql`: tabelas, regras de acesso, funções e dados de exemplo. Cole no SQL Editor e rode (pode rodar de novo sem perder dados).
- `config.js`: URL do projeto e chave **publishable** (pública por natureza). A chave secreta **nunca** vai para este repositório.
- As tabelas ficam fechadas (RLS ligado, sem políticas). Tudo passa por funções:
  - **Público:** `ck_evento_publico` (sem PIN) e `ck_inscrever`
  - **Recepção:** `ck_rec_*`, sempre conferindo o PIN do evento
  - **Admin:** `ck_adm_*`, só para quem está logado e na tabela `ck_admins`
- O primeiro usuário criado pelo `admin.html` vira administrador (gatilho `ck_primeiro_admin`). Outros admins: `insert into ck_admins(user_id, email) select id, email from auth.users where email = '...';`
- Recepção e painel atualizam a cada 5 segundos.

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
