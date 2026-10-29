import type { Core } from '@strapi/strapi';
import { scheduledVisibility } from '../utils/publish-rules';

export default (_config: unknown, { strapi }: { strapi: Core.Strapi }) => scheduledVisibility(strapi);
