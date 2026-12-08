import { NextResponse } from 'next/server';
import { prisma } from '@pos/core/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Readiness: the app can serve traffic, which needs the database. `SELECT 1`
// (cheap, no schema access) answers 200, or 503 when it cannot reach Postgres.
// Never leak the driver error: it carries host/port/credentials hints.
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: 'ready' });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  }
}
