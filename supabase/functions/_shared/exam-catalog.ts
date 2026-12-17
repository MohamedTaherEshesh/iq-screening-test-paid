const CATALOG: Record<string,{en:string;ar:string}> = {
  "junior-reasoning-score": {
    "en": "Junior — MindProof Reasoning Score",
    "ar": "مؤشر MindProof للاستدلال للناشئين"
  },
  "junior-cognitive-assessment": {
    "en": "Junior — Cognitive Assessment",
    "ar": "التقييم المعرفي للناشئين"
  },
  "university-iq-preparation": {
    "en": "Tertiary Education — MindProof Reasoning Score",
    "ar": "مؤشر MindProof للاستدلال — التعليم الجامعي وما بعد الجامعي"
  },
  "university-cognitive-skills": {
    "en": "Tertiary Education — Cognitive Assessment",
    "ar": "التقييم المعرفي — التعليم الجامعي وما بعد الجامعي"
  },
  "manager-reasoning-score": {
    "en": "Manager — MindProof Reasoning Score",
    "ar": "مؤشر MindProof للاستدلال للمديرين"
  },
  "manager-cognitive-assessment": {
    "en": "Manager — Cognitive Assessment",
    "ar": "التقييم المعرفي للمديرين"
  },
  "senior-manager-reasoning-score": {
    "en": "Senior Manager — MindProof Reasoning Score",
    "ar": "مؤشر MindProof للاستدلال لكبار المديرين"
  },
  "senior-manager-cognitive-assessment": {
    "en": "Senior Manager — Cognitive Assessment",
    "ar": "التقييم المعرفي لكبار المديرين"
  },
  "c-level-reasoning-score": {
    "en": "C-Level — MindProof Reasoning Score",
    "ar": "مؤشر MindProof للاستدلال للإدارة العليا"
  },
  "c-level-cognitive-assessment": {
    "en": "C-Level — Cognitive Assessment",
    "ar": "التقييم المعرفي للإدارة العليا"
  }
};

export function examName(tag: string | null | undefined, lang: "en" | "ar" = "en"): string {
  return (tag ? CATALOG[tag]?.[lang] : undefined) ?? (lang === "ar" ? "تقييم MindProof" : "MindProof assessment");
}
