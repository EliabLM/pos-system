import { apiInternalUrl, forwardToApi } from '@/lib/api/forward';

export const dynamic = 'force-dynamic';

const forward = (request: Request): Promise<Response> => forwardToApi(request, { apiUrl: apiInternalUrl() });

export const GET = forward;
export const HEAD = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
export const OPTIONS = forward;
