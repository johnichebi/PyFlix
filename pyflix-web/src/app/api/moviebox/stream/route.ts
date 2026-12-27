import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_HOST_SUFFIXES = ['hakunaymatata.com', 'pdkvzojivp.xyz'];

function isAllowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return ALLOWED_HOST_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`));
}

function safeFilename(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._ -]/g, '').trim() || 'pyflix-video';
  return cleaned.endsWith('.mp4') || cleaned.endsWith('.mkv') ? cleaned : `${cleaned}.mp4`;
}

/**
 * Thin streaming relay for MovieBox CDN URLs that reject browser User-Agent strings (HTTP 428).
 * Strictly allowlisted to known media CDN hosts and forwards Range headers for HTTP 206 resume.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const target = searchParams.get('url')?.trim() || '';
  const name = safeFilename(searchParams.get('name') || 'pyflix-video.mp4');

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return NextResponse.json({ error: 'Invalid url' }, { status: 400 });
  }

  if (parsed.protocol !== 'https:' || !isAllowedHost(parsed.hostname)) {
    return NextResponse.json({ error: 'Host not allowed' }, { status: 403 });
  }

  const upstreamHeaders = new Headers();
  upstreamHeaders.set('User-Agent', 'PyFlix/2.0');
  const range = req.headers.get('range');
  if (range) upstreamHeaders.set('Range', range);

  try {
    const upstream = await fetch(parsed.toString(), {
      method: 'GET',
      headers: upstreamHeaders,
      redirect: 'follow'
    });

    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json(
        { error: `Upstream returned HTTP ${upstream.status}` },
        { status: upstream.status }
      );
    }

    const resHeaders = new Headers();
    const ct = upstream.headers.get('content-type') || 'video/mp4';
    resHeaders.set('Content-Type', ct);
    resHeaders.set('Content-Disposition', `attachment; filename="${name}"`);
    resHeaders.set('Accept-Ranges', 'bytes');

    const len = upstream.headers.get('content-length');
    if (len) resHeaders.set('Content-Length', len);
    const cr = upstream.headers.get('content-range');
    if (cr) resHeaders.set('Content-Range', cr);

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: resHeaders
    });
  } catch {
    return NextResponse.json({ error: 'Failed to stream media' }, { status: 502 });
  }
}
