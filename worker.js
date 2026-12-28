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

      const response = await fetch(targetUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });

      let finalUrl = response.url || targetUrl;
      let resolvedUrl = finalUrl;

      if (finalUrl.indexOf('photos.app.goo.gl') !== -1 || finalUrl.indexOf('photos.google.com') !== -1) {
        const html = await response.text();
        const match = html.match(/https:\/\/video-downloads\.googleusercontent\.com\/[^"'\s]+/) ||
                      html.match(/https:\/\/lh3\.googleusercontent\.com\/[^"'\s]+/);
        if (match) {
          resolvedUrl = match[0].replace(/\\u003d/g, '=').replace(/\\u0026/g, '&');
        }
      }

      if (finalUrl.indexOf('drive.google.com') !== -1) {
        const idMatch = finalUrl.match(/[-\w]{25,}/);
        if (idMatch) {
          resolvedUrl = 'https://drive.usercontent.google.com/download?id=' + idMatch[0] + '&export=download&confirm=t';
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
