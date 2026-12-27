import { NextResponse } from 'next/server';

const APK_URL = 'https://github.com/johnichebi/PyFlix/releases/download/latest/PyFlix-Android.apk';

/**
 * Direct APK download endpoint.
 * Streams/redirects directly to the raw APK binary so users never land on a GitHub webpage.
 */
export async function GET() {
  try {
    const upstream = await fetch(APK_URL, { redirect: 'follow' });
    if (upstream.ok && upstream.body) {
      const headers = new Headers();
      headers.set('Content-Type', 'application/vnd.android.package-archive');
      headers.set('Content-Disposition', 'attachment; filename="PyFlix-Android.apk"');
      const len = upstream.headers.get('content-length');
      if (len) headers.set('Content-Length', len);
      return new NextResponse(upstream.body, { status: 200, headers });
    }
  } catch {
    // Fall back to direct binary redirect below.
  }
  return NextResponse.redirect(APK_URL, { status: 302 });
}
