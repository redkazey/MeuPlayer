# Player Universal (TV & Mobile)

Aplicação web para reproduzir vídeos do Google Drive, Google Fotos, links encurtados, `.ts`, `.m3u8`, MKV/MP4, dual áudio e legendas, com histórico local e suporte a Android TV e celular.

## Estrutura
- `index.html`: Frontend hospedado no GitHub Pages.
- `worker.js`: Cloudflare Worker que resolve redirecionamentos e faz proxy de mídia Google.
- `wrangler.toml`: Configuração para deploy do Worker via GitHub.

## Como publicar
1. Suba estes arquivos no GitHub.
2. Ative o GitHub Pages em **Settings > Pages > Branch: main / (root)**.
3. Conecte o repositório na Cloudflare em **Workers & Pages > Create > Import a repository**.
4. Para gerar o APK na Android TV/celular, use o repositório `shiaho777/web-to-app` apontando para a URL do seu GitHub Pages.
