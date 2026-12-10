// Public, isolated STAGING configuration (omsaze-staging / cbklbucvidcutshhmwjy). No production credentials.
// Shares the same proven exam engine (university-client.js) as University Cognitive
// Skills, pointed at the separate 'university-iq-preparation' question bank via examTag.
//
// Disabled 2026-12-10 by the automated hourly QA run: the shared university-challenge
// edge function has a single hardcoded policy (DOMAINS = the 7 cognitive-skills domains,
// PER_DOMAIN = 10, questionCount = 70) that is NOT aware of examTag. For
// university-iq-preparation (an 8-domain bank that also includes 'critical'), this means
// a live session would silently drop the 'critical' domain entirely and serve 70
// questions instead of the intended structure. Content-wise the iq-preparation bank is
// ready (1800+ verified questions across all 8 domains, all with legacy_id set), but the
// serving policy itself needs a real per-examTag DOMAINS/PER_DOMAIN/questionCount config
// in supabase/functions/university-challenge/index.ts before this can go live again.
// Re-enable only after that policy fix is deployed and Mohamed has verified a live
// round trip himself, the same discipline used for university-challenge's own flag.
window.OMSAZE_ADVANCED70_CONFIG = Object.freeze({
  enabled: false,
  apiBase: "https://cbklbucvidcutshhmwjy.supabase.co/functions/v1",
  publishableKey: "sb_publishable_Xg48L8YEyp6wLSgDo4_7ww_ljIgB3H_",
  examTag: "university-iq-preparation"
});
