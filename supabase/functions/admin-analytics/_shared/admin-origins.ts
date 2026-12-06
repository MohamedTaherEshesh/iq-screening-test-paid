// OMS-MND-261201-61: one origin rule for every admin function (admin-analytics, commerce-admin, exam-settings, corporate-q2c).
// Before: each function had its own list, two of them only allowed dev/preview, and admin-analytics had per-deployment
// Vercel URLs added by hand, so every new DEV preview of the admin page failed with a CORS error (OPTIONS 403).
// Allowed: the four OMSAZE site addresses, plus preview deployments of the OMSAZE corporate Vercel project only
// (per-deployment URL or per-branch alias). Sign-in and the admin token are still required for every admin action.
const SITE_ORIGINS = new Set([
  'https://dev.omsaze.com',
  'https://preview.omsaze.com',
  'https://omsaze.com',
  'https://www.omsaze.com',
]);
const PROJECT_PREVIEW = /^https:\/\/omsaze-corporate-navy-preview-(?:[a-z0-9]{9}|git-[a-z0-9-]{1,80})-distressed-units\.vercel\.app$/;

export function originAllowed(origin: string | null | undefined): boolean {
  if (!origin || origin.length > 200) return false;
  return SITE_ORIGINS.has(origin) || PROJECT_PREVIEW.test(origin);
}
