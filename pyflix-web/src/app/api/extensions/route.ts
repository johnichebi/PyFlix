import { NextResponse } from 'next/server';
import type { SenpwaiExtension } from '@/lib/types';

const REPO_RAW = 'https://raw.githubusercontent.com/Devil-May-Code/senpwai-extensions/main';

type RawIndex = {
  extensions?: {
    id: string;
    name: string;
    version: string;
    apiVersion: number;
    path: string;
  }[];
};

export async function GET() {
  try {
    const res = await fetch(`${REPO_RAW}/index.json`, { next: { revalidate: 3600 } });
    if (!res.ok) return NextResponse.json({ error: `HTTP ${res.status}` }, { status: 502 });
    const data = (await res.json()) as RawIndex;
    const extensions: SenpwaiExtension[] = (data.extensions || []).map((ext) => ({
      id: ext.id,
      name: ext.name,
      version: ext.version,
      apiVersion: ext.apiVersion,
      path: ext.path,
      iconUrl: `${REPO_RAW}/${ext.path}/icon.png`
    }));
    return NextResponse.json({ extensions });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load Senpwai registry' },
      { status: 502 }
    );
  }
}
