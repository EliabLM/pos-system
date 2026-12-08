import { Router } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { ActorResolver } from '@pos/core/actor';
import { getActorProfile } from '@pos/core/actor-profile';

export function createMeRouter(actors: ActorResolver) {
  const router = Router();

  router.get('/me', async (req, res) => {
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    res.set('cache-control', 'no-store').json(await getActorProfile(actor));
  });

  return router;
}
