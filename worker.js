export default {
  async fetch(request) {
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Range',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    const urlObj = new URL(request.url);
    const targetUrl = urlObj.searchParams.get('url');
    const isProxy = urlObj.searchParams.get('proxy') === '1';

    if (!targetUrl) {
      return new Response(JSON.stringify({ error: 'Parametro url ausente' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    try {
      // Modo Proxy: transmite o vídeo com suporte a Range (seek/pause/retomar)
      if (isProxy) {
        const range = request.headers.get('Range');
        const proxyHeaders = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        };
        if (range) proxyHeaders['Range'] = range;

        const upstream = await fetch(targetUrl, {
          method: request.method,
          headers: proxyHeaders,
          redirect: 'follow',
        });

        const newHeaders = new Headers(upstream.headers);
        newHeaders.set('Access-Control-Allow-Origin', '*');
        newHeaders.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, Content-Type');

        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: newHeaders,
        });
      }

      // Modo Resolver: segue encurtadores e extrai links diretos do Google Drive/Fotos
      const response = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        },
      });

      let finalUrl = response.url || targetUrl;
      let resolvedUrl = finalUrl;

      // Google Fotos
      if (finalUrl.indexOf('photos.app.goo.gl') !== -1 || finalUrl.indexOf('photos.google.com') !== -1) {
        const html = await response.text();
        const match =
          html.match(/https:\/\/video-downloads\.googleusercontent\.com\/[^"'\s\\]+/) ||
          html.match(/https:\/\/lh3\.googleusercontent\.com\/[^"'\s\\]+/);
        if (match) {
          resolvedUrl = match[0]
            .replace(/\\u003d/g, '=')
            .replace(/\\u0026/g, '&')
            .replace(/\\\//g, '/');
        }
      }

      // Google Drive
      if (finalUrl.indexOf('drive.google.com') !== -1) {
        const idMatch = finalUrl.match(/[-\w]{25,}/);
        if (idMatch) {
          const fileId = idMatch[0];
          resolvedUrl = 'https://drive.usercontent.google.com/download?id=' + fileId + '&export=download&confirm=t';
        }
      }

      // Encurtadores que redirecionam via HTML meta refresh / JS
      if (finalUrl === targetUrl) {
        const contentType = response.headers.get('content-type') || '';
        if (contentType.indexOf('text/html') !== -1) {
          const html = await response.text();
          const metaMatch = html.match(/url=([^"'>\s]+)/i);
          const jsMatch = html.match(/location\.(?:href|replace)\s*\(?\s*["']([^"']+)["']/i);
          if (metaMatch && metaMatch[1].indexOf('http') === 0) {
            resolvedUrl = metaMatch[1];
          } else if (jsMatch && jsMatch[1].indexOf('http') === 0) {
            resolvedUrl = jsMatch[1];
          }
        }
      }

      if (response.body) {
        response.body.cancel().catch(() => {});
      }

      return new Response(JSON.stringify({
        resolvedUrl: resolvedUrl,
        originalUrl: finalUrl,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  },
};
