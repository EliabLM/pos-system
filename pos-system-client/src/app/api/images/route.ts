import { NextResponse } from 'next/server';
import { MembershipRole } from '@pos/core/prisma/client';
import { actorErrorResponse, requireActor } from '@/lib/auth/actor';
import { handleProductImageUpload, type UploadAccess } from '@/lib/images/upload-product-image';
import { getStorage } from '@/lib/storage';

export const runtime = 'nodejs';

/** Session actor (OWNER only) in the shape the upload handler expects. */
async function getAdminActor(): Promise<UploadAccess> {
  try {
    const { organizationId, role } = await requireActor({ roles: [MembershipRole.OWNER] });
    return { actor: { organizationId, role } };
  } catch (error) {
    const denied = actorErrorResponse(error);
    if (denied) return { status: denied.status };
    console.error('Error authorizing image upload:', error);
    return { status: 500 };
  }
}

// Upload a product image (multipart, field `file`). OWNER only.
export async function POST(request: Request) {
  const result = await handleProductImageUpload(request, {
    getActor: getAdminActor,
    storage: getStorage,
  });
  return NextResponse.json(result.body, { status: result.status, headers: result.headers });
}
