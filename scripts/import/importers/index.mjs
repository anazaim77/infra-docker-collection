// Import order (plan §5): site -> categories -> publisher -> ... M4.4 appends its importers here, in plan order.
// An importer is { name, sites?: ['motmaina','dr_tariq'] (default both), run(ctx) }, ctx = see run.mjs.
import site from './site.mjs';
import categories from './categories.mjs';
import publisher from './publisher.mjs';

export default [site, ...categories, publisher];
