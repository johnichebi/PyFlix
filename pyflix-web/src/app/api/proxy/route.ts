import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_METHODS = new Set(['GET', 'POST', 'HEAD']);
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '0.0.0.0' || h === '::' || h === '::1' || h.endsWith('.local')) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^0\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^169\.254\./.test(h) || /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(h)) return true;
  // IPv6 private / link-local / mapped loopback
  if (/^(fc|fd|fe80:)/i.test(h) || h.includes('127.0.0.1')) return true;
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json()) as {
      url?: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    };

    if (!payload.url) {
      return NextResponse.json({ error: 'Missing url' }, { status: 400 });
    }

    const parsed = new URL(payload.url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return NextResponse.json({ error: 'Only http/https URLs are allowed' }, { status: 400 });
    }
    if (isBlockedHost(parsed.hostname)) {
      return NextResponse.json({ error: 'Private/local hosts are blocked' }, { status: 403 });
    }

    const method = (payload.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      return NextResponse.json({ error: 'Unsupported HTTP method' }, { status: 405 });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(parsed.toString(), {
      method,
      headers: payload.headers,
      body: method === 'POST' ? payload.body : undefined,
      redirect: 'manual',
      signal: controller.signal
    }).finally(() => clearTimeout(timer));

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Upstream response exceeds 2 MB limit' }, { status: 413 });
    }

    const raw = await res.text();
    const body = raw.length > MAX_BODY_BYTES ? raw.slice(0, MAX_BODY_BYTES) : raw;
    return NextResponse.json({
      status: res.status,
      ok: res.ok,
      url: res.url || parsed.toString(),
      contentType: res.headers.get('content-type') || 'text/plain',
      location: res.headers.get('location') || null,
      truncated: raw.length > MAX_BODY_BYTES,
      body
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Proxy request failed' },
      { status: 502 }
    );
  }
}
