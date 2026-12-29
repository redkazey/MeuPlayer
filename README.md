# Player Universal

<img src="logo.svg" width="96" alt="Logo do Player Universal">

Player de vídeo para celular e Android TV, publicado no GitHub Pages, com um Cloudflare Worker (`resolver-links`) para resolver links.

## Recursos

- MP4, WebM, HLS (.m3u8), DASH (.mpd), TS e FLV. MKV depende do navegador e dos codecs.
- Google Fotos, Google Drive e links encurtados.
- YouTube, Vimeo, Dailymotion e código `<iframe>`.
- Encurtador preenchido automaticamente: digite só o final (ex.: `hp01`).
- Retoma de onde parou; botão **Do início**.
- Botão de qualidade quando o vídeo oferece mais de uma versão.
- Tela cheia automática, rotação no celular e controle remoto.
- Relógio com data e hora (pode ser desativado).
- Legendas externas .srt, .vtt, .ass e .ssa (.ass perde o estilo).
- Histórico de exibição.

## Arquivos

| Arquivo | Função |
|---|---|
| `index.html` | Player |
| `worker.js` | Resolve links e repassa mídia do Google |
| `wrangler.toml` | Configuração do Worker |
| `logo.svg`, `icon-192.png`, `icon-512.png`, `manifest.json` | Logo e ícone de tela inicial |

## Publicação

**Player (GitHub Pages):** Settings > Pages > Deploy from a branch > `main` > `/ (root)`.

**Worker (Cloudflare):** conecte o repositório ao Worker `resolver-links`:

- Ramificação de produção: `main`
- Comando de implantação: `npx wrangler deploy`
- Diretório raiz: `/`

Cada commit na `main` publica o Worker. Não é preciso usar GitHub Actions.

Se o endereço do Worker mudar, atualize-o no `index.html`.

## Controle remoto (tela cheia)

| Tecla | Ação |
|---|---|
| OK | Pausar ou continuar |
| ◀ ▶ | Voltar ou avançar 10 s |
| ▲ | Selecionar qualidade (se houver) ou aumentar o volume |
| ▼ | Diminuir o volume |
| Teclas de mídia | Play, pausa, parar e saltar 30 s |

As teclas variam conforme a TV e o aplicativo.

## Limitações

- Vídeos com DRM (Netflix, Prime etc.) não tocam.
- Alguns sites proíbem incorporação.
- Vídeos incorporados mantêm os anúncios e controles do site de origem, sem retomada.
- O YouTube pode pedir login (verificação contra robôs).
- No Google Drive, o arquivo precisa estar como "Qualquer pessoa com o link".
- Histórico e posição ficam salvos apenas no aparelho.
- 
