// cms M2.8: GET /api/preview/:type/:documentId?token=... (no Strapi auth: the signed token is the auth)
export default {
  type: 'content-api',
  routes: [
    { method: 'GET', path: '/preview/:type/:documentId', handler: 'preview.render', config: { auth: false, policies: [], middlewares: [] } },
  ],
};
