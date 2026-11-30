import { z } from 'zod';

// Use Zod's interpreter so validation works under the production CSP without
// runtime code generation or even a caught eval capability probe.
z.config({ jitless: true });
