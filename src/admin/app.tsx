import type { StrapiApp } from '@strapi/strapi/admin';
import Logo from './extensions/motmaina-logo.png';

// Admin branding: replace user-facing "Strapi" with "Motmaina CMS".
// ponytail: browser tab suffix "| Strapi" is hard-coded in @strapi/admin (PageHelpers), not configurable; patch-package if it matters.
export default {
  config: {
    auth: { logo: Logo },
    menu: { logo: Logo },
    head: { favicon: Logo },
    translations: {
      en: {
        'Auth.form.welcome.title': 'Welcome to Motmaina CMS!',
        'Auth.form.welcome.subtitle': 'Log in to your Motmaina CMS account',
        'Auth.form.register.subtitle':
          'Credentials are only used to authenticate in Motmaina CMS. All saved data will be stored in your database.',
        'app.components.LeftMenu.navbrand.title': 'Motmaina CMS',
        'Settings.permissions.users.listview.header.subtitle': 'All the users who have access to the Motmaina CMS admin panel',
      },
    },
  },
  bootstrap(_app: StrapiApp) {},
};
