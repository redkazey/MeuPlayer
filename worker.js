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
      // ================= MODO PROXY (stream de vídeo com Range/seek) =================
      if (isProxy) {
        // Só hosts de mídia do Google: evita que terceiros usem o Worker como proxy aberto
        const t = new URL(targetUrl);
        const ok = t.protocol === 'https:' && (t.hostname === 'drive.google.com' ||
          t.hostname === 'drive.usercontent.google.com' || t.hostname.endsWith('.googleusercontent.com'));
        if (!ok) return errorResponse('Destino não permitido no proxy', 403, corsHeaders);

        const range = request.headers.get('Range');
        const headers = {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Referer': 'https://photos.google.com/',
          'Origin': 'https://photos.google.com',
        };
        if (range) headers['Range'] = range;

        const upstream = await fetch(targetUrl, {
          method: request.method === 'HEAD' ? 'HEAD' : 'GET',
          headers,
          redirect: 'follow',
        });

        const newHeaders = new Headers(upstream.headers);
        newHeaders.set('Access-Control-Allow-Origin', '*');
        newHeaders.set(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, Content-Type'
        );

        return new Response(request.method === 'HEAD' ? null : upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: newHeaders,
        });
      }

      // ================= MODO RESOLVER =================
      return await resolve(targetUrl, corsHeaders, 0);
    } catch (error) {
      return errorResponse(error.message, 500, corsHeaders);
    }
  },
};

function errorResponse(msg, status, corsHeaders) {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function resolve(targetUrl, corsHeaders, depth) {
      const response = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
      });

      const finalUrl = response.url || targetUrl;
      const contentType = (response.headers.get('content-type') || '').toLowerCase();

      // Se já for mídia direta (não HTML), devolve sem consumir o corpo
      if (contentType.startsWith('video/') || contentType.includes('mpegurl') || contentType.includes('dash+xml') || contentType.includes('octet-stream')) {
        if (response.body) response.body.cancel().catch(() => {});
        return jsonResponse({
          resolvedUrl: finalUrl,
          originalUrl: finalUrl,
          contentType,
          format: detectFormat(finalUrl, contentType),
          isAlbum: false,
          items: [{ title: getTitleFromUrl(finalUrl), url: finalUrl, format: detectFormat(finalUrl, contentType) }],
        }, corsHeaders);
      }

      if (finalUrl.includes('accounts.google.com')) {
        return errorResponse('Arquivo privado. Compartilhe como "Qualquer pessoa com o link".', 403, corsHeaders);
      }
      // YouTube: o player usa o incorporador oficial
      if (/^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(finalUrl)) {
        return jsonResponse({ resolvedUrl: finalUrl, items: [] }, corsHeaders);
      }

      // Se for Google Drive
      if (finalUrl.includes('drive.google.com')) {
        const idMatch = finalUrl.match(/[-\w]{25,}/);
        if (idMatch) {
          const direct = `https://drive.usercontent.google.com/download?id=${idMatch[0]}&export=download&confirm=t`;
          if (response.body) response.body.cancel().catch(() => {});
          return jsonResponse({
            resolvedUrl: direct,
            originalUrl: finalUrl,
            contentType: 'video/mp4',
            format: 'native',
            isAlbum: false,
            items: [{ title: 'Google Drive ' + idMatch[0].slice(0, 8), url: direct, format: 'native' }],
          }, corsHeaders);
        }
      }

      let html = '';
      if (contentType.includes('text/html') || contentType.includes('text/plain') || contentType === '') {
        html = await response.text();
      } else {
        if (response.body) response.body.cancel().catch(() => {});
      }

      // Extrai URLs de vídeo (Google Fotos / álbuns / encurtadores)
      const videos = extractVideosFromHtml(html, finalUrl);
      const metaRedirect = extractMetaOrJsRedirect(html);

      // Se for redirecionamento JS/meta de encurtador
      if (videos.length === 0 && metaRedirect && depth < 5) {
        return resolve(metaRedirect, corsHeaders, depth + 1);
      }

      if (videos.length > 0) {
        const primary = videos[0];
        const format = detectFormat(primary.url, primary.contentType || '');
        return jsonResponse({
          resolvedUrl: primary.url,
          originalUrl: finalUrl,
          contentType: primary.contentType || '',
          format,
          isAlbum: videos.length > 1 || finalUrl.includes('/share/'),
          items: videos.map((v) => ({
            title: v.title || getTitleFromUrl(v.url),
            url: v.url,
            format: detectFormat(v.url, v.contentType || ''),
            contentType: v.contentType || '',
          })),
        }, corsHeaders);
      }

      // Se não achou vídeo direto, verifica se é miniatura/foto do Google Fotos
      const thumbMatch = html.match(/https:\/\/lh3\.googleusercontent\.com\/[^"'\s<>\\]+/);
      if (thumbMatch) {
        const cleaned = decodeEscapedUrl(thumbMatch[0]);
        // Tenta forçar =dv (download de vídeo)
        const baseNoParams = cleaned.split('=')[0];
        const candidate = baseNoParams + '=dv';
        return jsonResponse({
          resolvedUrl: candidate,
          originalUrl: finalUrl,
          contentType: '',
          format: 'native',
          isAlbum: false,
          warning: 'Página sem vídeo explícito; usando candidato =dv. Se for álbum só com fotos, não haverá vídeo.',
          items: [{ title: getTitleFromUrl(candidate), url: candidate, format: 'native' }],
        }, corsHeaders);
      }

      if (contentType.includes('text/html')) {
        return new Response(JSON.stringify({ error: 'Nenhum vídeo encontrado nesta página.', embedUrl: finalUrl }), {
          status: 422,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return jsonResponse({
        resolvedUrl: finalUrl,
        originalUrl: finalUrl,
        contentType,
        format: detectFormat(finalUrl, contentType),
        isAlbum: false,
        items: [{ title: getTitleFromUrl(finalUrl), url: finalUrl, format: detectFormat(finalUrl, contentType) }],
      }, corsHeaders);
}

function jsonResponse(obj, corsHeaders) {
  return new Response(JSON.stringify(obj), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function decodeEscapedUrl(u) {
  return u
    .replace(/\\u003d/gi, '=')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');
}

function extractVideosFromHtml(html, finalUrl) {
  if (!html) return [];
  const decoded = decodeEscapedUrl(html);
  const results = [];
  const seen = new Set();

  const pushUrl = (raw, title, contentType) => {
    const url = decodeEscapedUrl(raw).replace(/[),.;]+$/, '');
    if (!url.startsWith('http')) return;
    if (url.includes('=w') && url.includes('-h') && !url.includes('=dv')) return; // ignora miniaturas
    if (seen.has(url)) return;
    seen.add(url);
    results.push({ url, title: title || '', contentType: contentType || '' });
  };

  // 0. Google Fotos: og:video vem como .../pw/XXX=w600-h315-k-no-m18; pede o MP4 (m18)
  const og = decoded.match(/<meta[^>]+property=["']og:video(?::secure_url)?["'][^>]+content=["'](https:\/\/lh3\.googleusercontent\.com\/[^"'=]+)=[^"']*m(?:18|22|37)["']/i);
  if (og) pushUrl(og[1] + '=m18', '', 'video/mp4');

  // 1. video-downloads.googleusercontent.com (prioridade máxima — vídeo real do Google Fotos)
  const vdRegex = /https:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>\\]+/gi;
  let m;
  while ((m = vdRegex.exec(decoded)) !== null) {
    pushUrl(m[0], '', 'video/mp4');
  }

  // 2. lh3.googleusercontent.com com parâmetros de vídeo (=dv, =m18, =m22, =m37, =m38)
  const lh3VideoRegex = /https:\/\/lh3\.googleusercontent\.com\/[^\s"'<>\\]+(?:=dv|=m18|=m22|=m37|=m38)[^\s"'<>\\]*/gi;
  while ((m = lh3VideoRegex.exec(decoded)) !== null) {
    pushUrl(m[0], '', 'video/mp4');
  }

  // 3. Links diretos de vídeo com extensões conhecidas em qualquer lugar do HTML
  const extRegex = /https?:\/\/[^\s"'<>\\]+\.(?:m3u8|mpd|ts|m2ts|mts|flv|mp4|m4v|mkv|webm|mov|avi|wmv|mpg|mpeg|vob|ogv|3gp)(?![a-z0-9])(?:\?[^\s"'<>\\]*)?/gi;
  while ((m = extRegex.exec(decoded)) !== null) {
    pushUrl(m[0], '', guessMime(m[0]));
  }

  // 4. Se for álbum do Google Fotos, tenta pegar títulos próximos ou numerar
  return results.map((item, idx) => ({
    ...item,
    title: item.title || `Vídeo ${idx + 1} (${getTitleFromUrl(item.url)})`,
  }));
}

function extractMetaOrJsRedirect(html) {
  if (!html) return '';
  const decoded = decodeEscapedUrl(html);
  const tag = decoded.match(/<meta[^>]*http-equiv=["']?refresh[^>]*>/i);
  const meta = tag && tag[0].match(/url=([^"'>\s]+)/i);
  if (meta && meta[1].startsWith('http')) return meta[1];
  const js = decoded.match(/location\.(?:href|replace)\s*\(?\s*["']([^"']+)["']/i);
  if (js && js[1].startsWith('http')) return js[1];
  return '';
}

function guessMime(url) {
  const lower = url.split('?')[0].toLowerCase();
  if (lower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (lower.endsWith('.mpd')) return 'application/dash+xml';
  if (lower.endsWith('.ts') || lower.endsWith('.m2ts') || lower.endsWith('.mts')) return 'video/mp2t';
  if (lower.endsWith('.flv')) return 'video/x-flv';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  return 'video/mp4';
}

function detectFormat(url, contentType) {
  const lower = (url || '').split('?')[0].toLowerCase();
  const ct = (contentType || '').toLowerCase();
  if (lower.endsWith('.m3u8') || ct.includes('mpegurl')) return 'hls';
  if (lower.endsWith('.mpd') || ct.includes('dash+xml')) return 'dash';
  if (lower.endsWith('.ts') || lower.endsWith('.m2ts') || lower.endsWith('.mts') || ct.includes('mp2t')) return 'mpegts';
  if (lower.endsWith('.flv') || ct.includes('x-flv')) return 'flv';
  return 'native';
}

function getTitleFromUrl(url) {
  try {
    const u = new URL(url);
    const name = decodeURIComponent((u.pathname.split('/').pop() || '').split('?')[0]);
    if (name && name.length < 60 && !/^[A-Za-z0-9_-]{25,}$/.test(name)) {
      return name.replace(/\.[^.]+$/, '');
    }
  } catch (e) {}
  return 'Vídeo';
}
