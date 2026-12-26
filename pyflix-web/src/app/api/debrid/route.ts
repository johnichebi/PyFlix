import { NextRequest, NextResponse } from 'next/server';

const RD_BASE = 'https://api.real-debrid.com/rest/1.0';

async function rdFetch(path: string, apiKey: string, init?: RequestInit): Promise<Response> {
  return fetch(`${RD_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(init?.headers || {})
    }
  });
}

/**
 * Converts a magnet URI into a direct HTTPS download link via the user's own Real-Debrid token.
 * The token is used strictly for this single request and is never logged or stored server-side.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { magnetUrl?: string; apiKey?: string };
    const magnetUrl = body.magnetUrl?.trim() || '';
    const apiKey = body.apiKey?.trim() || '';

    if (!apiKey) {
      return NextResponse.json({ error: 'Add your Real-Debrid API token in Settings first.' }, { status: 400 });
    }
    if (!magnetUrl.startsWith('magnet:?')) {
      return NextResponse.json({ error: 'Invalid magnet URL.' }, { status: 400 });
    }

    // 1. Add magnet
    const addRes = await rdFetch('/torrents/addMagnet', apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ magnet: magnetUrl }).toString()
    });
    if (!addRes.ok) {
      const errText = await addRes.text().catch(() => '');
      return NextResponse.json(
        { error: `Real-Debrid rejected magnet (HTTP ${addRes.status}). ${errText.slice(0, 120)}` },
        { status: addRes.status === 401 ? 401 : 502 }
      );
    }
    const added = (await addRes.json()) as { id?: string };
    if (!added.id) {
      return NextResponse.json({ error: 'Real-Debrid did not return a torrent ID.' }, { status: 502 });
    }

    // 2. Select all files
    await rdFetch(`/torrents/selectFiles/${encodeURIComponent(added.id)}`, apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ files: 'all' }).toString()
    });

    // 3. Poll torrent info briefly to see if cached/ready
    const infoRes = await rdFetch(`/torrents/info/${encodeURIComponent(added.id)}`, apiKey);
    if (!infoRes.ok) {
      return NextResponse.json({ error: 'Could not read Real-Debrid torrent info.' }, { status: 502 });
    }
    const info = (await infoRes.json()) as {
      status?: string;
      progress?: number;
      links?: string[];
      filename?: string;
    };

    if (!info.links || info.links.length === 0) {
      return NextResponse.json({
        ready: false,
        torrentId: added.id,
        status: info.status || 'downloading',
        progress: info.progress ?? 0,
        message: 'Queued on Real-Debrid. Wait briefly and click Direct Download again once cached.'
      });
    }

    // 4. Unrestrict the primary link to get a direct HTTPS download URL
    const unrestrictRes = await rdFetch('/unrestrict/link', apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ link: info.links[0] }).toString()
    });
    if (!unrestrictRes.ok) {
      return NextResponse.json({ error: 'Failed to unrestrict download link.' }, { status: 502 });
    }
    const unrestricted = (await unrestrictRes.json()) as {
      download?: string;
      filename?: string;
      filesize?: number;
    };

    return NextResponse.json({
      ready: true,
      downloadUrl: unrestricted.download || null,
      filename: unrestricted.filename || info.filename || 'download',
      filesize: unrestricted.filesize || null
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Real-Debrid request failed.' },
      { status: 502 }
    );
  }
}
