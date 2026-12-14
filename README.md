# Check-in de eventos · BFLAB + Mtetti

Sistema web de check-in e credenciamento para eventos: cadastro público, recepção com 3 modos de check-in (nome/CPF, QR code e reconhecimento facial), impressão de etiqueta e relatórios.

> **Versão de teste.** Os dados são fictícios e ficam salvos só no navegador (localStorage). Ainda não há servidor nem banco de dados.

## Páginas

| Página | Para quem | Acesso |
|---|---|---|
| `cadastro.html?e=<evento>` | Participante | Público, só o formulário |
| `recepcao.html?e=<evento>` | Recepcionista | PIN do evento + nome |
| `admin.html` | Organizador | Senha (teste: `bflab2026`) |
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
assets/core.js    camada de dados (CK.store), CPF, etiqueta, impressão, câmera e rosto
assets/style.css  estilos compartilhados
```

## Próximo passo: Supabase

Todas as funções de `CK.store` em `assets/core.js` são assíncronas. Para ligar o Supabase basta reescrever esse objeto com as mesmas funções (`eventos`, `evento`, `salvarEvento`, `participantes`, `inscrever`, `checkin`, `remover`, `apagarBiometrias`, `anonimizar`, `registrar`, `logs`), sem mexer nas telas.

Regras de acesso previstas (RLS):

- **Público:** só insere a própria inscrição, nunca lê as outras.
- **Recepção:** lê e faz check-in só no evento dela.
- **Cliente:** acessa só os próprios eventos.
- Chave `service_role` **nunca** vai para este repositório.

## Bibliotecas (CDN)

- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4: gerar QR code
- [jsQR](https://github.com/cozmo/jsQR) 1.4.0: ler QR pela câmera
- [@vladmandic/face-api](https://github.com/vladmandic/face-api) 1.7.15: detecção e reconhecimento facial no navegador

## LGPD

- Aceite de privacidade e confirmação de maioridade no cadastro.
- Biometria facial opcional, com consentimento separado. Guarda só o vetor numérico (128 números), nunca a foto.
- A recepcionista sempre confirma o reconhecimento facial antes do check-in.
- Apagar biometrias e anonimizar participantes pelo Admin; registro de ações.

---
BFLAB · protótipo de teste
