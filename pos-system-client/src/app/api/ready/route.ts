import { NextResponse } from 'next/server';
import { apiInternalUrl } from '@/lib/api/forward';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const API_READY_TIMEOUT_MS = 3000;

export async function GET() {
  const apiUrl = apiInternalUrl();
  if (!apiUrl) return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  try {
    const res = await fetch(new URL('/api/v1/ready', apiUrl), {
      cache: 'no-store',
      signal: AbortSignal.timeout(API_READY_TIMEOUT_MS),
    });
    return res.ok ? NextResponse.json({ status: 'ready' }) : NextResponse.json({ status: 'unavailable' }, { status: 503 });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  }
}
