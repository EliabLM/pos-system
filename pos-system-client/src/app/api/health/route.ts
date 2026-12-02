import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Liveness: the process answers. Does not touch the database, so Docker/Coolify
// does not restart the container when Postgres is down (that is /api/ready).
export function GET() {
  return NextResponse.json({ status: 'ok' });
}
