import { z } from 'zod';

// zod probes `new Function('')` when the first z.object is built. Under the production
// CSP (script-src 'self', no 'unsafe-eval') the browser blocks that probe and reports a
// violation, even though zod catches the error and falls back to non-JIT parsing. Turn
// JIT off up front so the probe never runs. Parsing behaviour is identical.
z.config({ jitless: true });
