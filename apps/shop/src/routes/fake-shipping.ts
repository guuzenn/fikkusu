// Stand-in for a third-party delivery API. FAKE_SHIPPING_MODE makes it misbehave so we can
// check that upstream failures are triaged as "infra" and never sent to the fixing agent.
import { setTimeout as sleep } from 'node:timers/promises';
import { Router } from 'express';
import type { FakeShippingMode } from '../config.ts';

const BASE_FEE = 5_000;
const FEE_PER_EXTRA_ITEM = 2_500;
const SLOW_RESPONSE_MS = 15_000;

export function fakeShippingRouter(mode: FakeShippingMode): Router {
  const router = Router();

  router.post('/quote', async (req, res) => {
    if (mode === 'error') {
      res.status(500).json({ error: 'upstream exploded' });
      return;
    }
    if (mode === 'slow') await sleep(SLOW_RESPONSE_MS);

    const itemCount = Number(req.body?.itemCount) || 1;
    res.json({
      fee: BASE_FEE + FEE_PER_EXTRA_ITEM * Math.max(0, itemCount - 1),
      etaMinutes: 30,
      service: 'Instant handover',
    });
  });

  return router;
}
