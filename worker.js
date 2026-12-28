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
      // MODO PROXY: transmite o vídeo com suporte a Range
      if (isProxy) {
        const range = request.headers.get('Range');
        const headers = { 'User-Agent': 'Mozilla/5.0' };
        if (range) headers['Range'] = range;

        const upstream = await fetch(targetUrl, { headers, redirect: 'follow' });
        const newHeaders = new Headers(upstream.headers);
        newHeaders.set('Access-Control-Allow-Origin', '*');
        newHeaders.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');

        return new Response(upstream.body, {
          status: upstream.status,
          headers: newHeaders,
        });
      }

      // MODO RESOLVER: segue redirecionamentos e extrai o link real do vídeo
      const response = await fetch(targetUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });

      const finalUrl = response.url || targetUrl;
      let resolvedUrl = finalUrl;

      // Se a página final for HTML (Google Fotos, encurtadores com meta refresh etc.)
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        const html = await response.text();

        // 1. Tenta achar URL de vídeo direta do Google Fotos (termina em =dv)
        const dvMatch = html.match(/https:\/\/lh3\.googleusercontent\.com\/[^\s"'<>]+=dv/);
        if (dvMatch) {
          resolvedUrl = dvMatch[0];
        } else {
          // 2. Tenta achar URL base do Google Fotos e adicionar =dv
          const baseMatch = html.match(/https:\/\/lh3\.googleusercontent\.com\/[^\s"'<>]+/);
          if (baseMatch && !baseMatch[0].includes('=w') && !baseMatch[0].includes('=s')) {
            resolvedUrl = baseMatch[0] + '=dv';
          } else {
            // 3. Tenta achar URL de video-downloads
            const vdMatch = html.match(/https:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>]+/);
            if (vdMatch) {
              resolvedUrl = vdMatch[0];
            } else {
              // 4. Fallback: meta refresh ou location.href
              const metaMatch = html.match(/url=([^"'>\s]+)/i);
              const jsMatch = html.match(/location\.(?:href|replace)\s*\(?\s*["']([^"']+)["']/i);
              if (metaMatch && metaMatch[1].startsWith('http')) {
                resolvedUrl = metaMatch[1];
              } else if (jsMatch && jsMatch[1].startsWith('http')) {
                resolvedUrl = jsMatch[1];
              }
            }
          }
        }
      } else {
        // Se não for HTML, já pode ser o vídeo direto
        resolvedUrl = finalUrl;
      }

      // Ajuste para Google Drive (mantém o comportamento anterior)
      if (finalUrl.includes('drive.google.com')) {
        const idMatch = finalUrl.match(/[-\w]{25,}/);
        if (idMatch) {
          resolvedUrl = `https://drive.usercontent.google.com/download?id=${idMatch[0]}&export=download&confirm=t`;
        }
      }

      if (response.body) response.body.cancel().catch(() => {});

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
