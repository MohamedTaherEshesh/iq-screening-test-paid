export const LEGACY_STAGING_ORIGIN='https://omsaze-release-control.omar-team-8436.chatgpt.site';
export const CUSTOM_STAGING_ORIGIN='https://test.omsaze.com';
export const CUSTOM_STAGING_ORIGIN_2='https://staging.omsaze.com';
export const DEV_ASSESSMENT_ORIGIN='https://dev.omsaze.com';
export function isKnownStagingOrigin(origin:string|null|undefined):origin is string {
 return origin===LEGACY_STAGING_ORIGIN||origin===CUSTOM_STAGING_ORIGIN||origin===CUSTOM_STAGING_ORIGIN_2;
}
export const SITE_ORIGINS=['https://omsaze.com','https://www.omsaze.com'];
export function isSiteOrigin(origin:string|null|undefined):boolean {
 const v=String(origin??'');
 return SITE_ORIGINS.includes(v)||(v.startsWith('https://')&&v.endsWith('-distressed-units.vercel.app'));
}
export function isAllowedAssessmentOrigin(origin:string|null|undefined):origin is string {
 return origin===DEV_ASSESSMENT_ORIGIN||isSiteOrigin(origin)||isKnownStagingOrigin(origin);
}
export function allowedStagingOrigin(origin:string|null|undefined):string|null {
 const configured=Deno.env.get('OMSAZE_EMAIL_VERIFICATION_ORIGIN');
 return isKnownStagingOrigin(configured)&&isAllowedAssessmentOrigin(origin)?origin:null;
}
