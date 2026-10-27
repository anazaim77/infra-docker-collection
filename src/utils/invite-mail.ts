import type { Core } from '@strapi/strapi';

// Strapi CE only shows the invite link in the admin UI; mail it too (cms M2.5). The UI link stays as fallback.
async function sendInvite(strapi: Core.Strapi, user: any) {
  // Only pending invitations: first admin / SSO / already-active users have no token or are active.
  if (!user?.registrationToken || user.isActive) return;
  // Needs an explicit public URL (ADMIN_URL absolute, or PUBLIC_URL); a host:port guess would mail a dead link.
  if (!strapi.config.get('server.url') && !/^https?:\/\//.test(strapi.config.get('admin.url') as string)) {
    strapi.log.warn(`Invitation mail to ${user.email} not sent: set ADMIN_URL or PUBLIC_URL`);
    return;
  }
  try {
    // Same base as the password-reset mail.
    const url = `${strapi.config.get('admin.absoluteUrl')}/auth/register?registrationToken=${user.registrationToken}`;
    await strapi.plugin('email').service('email').send({
      to: user.email,
      subject: 'دعوة إلى Motmaina CMS / Invitation to Motmaina CMS',
      text: `تمت دعوتك إلى لوحة تحكم Motmaina CMS. أكمل التسجيل من الرابط:\n${url}\n\nYou have been invited to Motmaina CMS. Complete your registration:\n${url}`,
      html: `<p dir="rtl">تمت دعوتك إلى لوحة تحكم Motmaina CMS. أكمل التسجيل من الرابط:<br><a href="${url}">${url}</a></p><p>You have been invited to Motmaina CMS. Complete your registration:<br><a href="${url}">${url}</a></p>`,
    });
  } catch (err) {
    strapi.log.error(`Invitation mail to ${user.email} failed: ${(err as Error).message}`);
  }
}

export function registerInviteMail(strapi: Core.Strapi) {
  strapi.db.lifecycles.subscribe({
    models: ['admin::user'],
    afterCreate: (e) => sendInvite(strapi, e.result),
    // Regenerated invitation = token changed on an update. Registration clears it (null) -> skipped.
    beforeUpdate: async (e) => {
      if (e.params?.data?.registrationToken) {
        e.state.prev = (await strapi.db.query('admin::user').findOne({ where: e.params.where }))?.registrationToken;
      }
    },
    afterUpdate: (e) =>
      e.params?.data?.registrationToken && e.result?.registrationToken !== e.state.prev
        ? sendInvite(strapi, e.result)
        : undefined,
  });
}
