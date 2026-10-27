import type { Core } from '@strapi/strapi';

// Strapi CE only shows the invite link in the admin UI; mail it too (cms M2.5). The UI link stays as fallback.
async function sendInvite(strapi: Core.Strapi, user: any) {
  // Only pending invitations: first admin / SSO / already-active users have no token or are active.
  if (!user?.registrationToken || user.isActive) return;
  try {
    // Same base as the password-reset mail (ADMIN_URL / PUBLIC_URL, else derived from host:port).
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
    // Token set/changed on an update = regenerated invitation. Registration clears it (null) -> skipped.
    afterUpdate: (e) => (e.params?.data?.registrationToken ? sendInvite(strapi, e.result) : undefined),
  });
}
