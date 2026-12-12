import { NextResponse } from 'next/server';
import { prisma } from '@pos/core/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: 'ready' });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  }
}
