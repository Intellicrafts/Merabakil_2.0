/**
 * The shared vocabulary for matching a client's case to advocates: the practice
 * areas and courts advocates choose from on their profile, with Hindi labels.
 * Mirrors backend lawyer-marketplace app/application/taxonomy.py — a backend
 * test keeps the two lists identical.
 */

export const PRACTICE_AREAS = [
  "Criminal",
  "Property",
  "Family",
  "Labour",
  "Consumer",
  "Cyber crime & online fraud",
  "Banking & money recovery",
  "Civil disputes",
  "Motor accident claims",
  "Service matters",
  "Corporate",
  "Tax",
  "Intellectual Property",
  "Constitutional",
] as const;

export type PracticeArea = (typeof PRACTICE_AREAS)[number];

const PRACTICE_AREAS_HI: Record<PracticeArea, string> = {
  Criminal: "आपराधिक",
  Property: "प्रॉपर्टी और किराया",
  Family: "परिवार और शादी",
  Labour: "नौकरी और सैलरी",
  Consumer: "उपभोक्ता",
  "Cyber crime & online fraud": "साइबर अपराध और ऑनलाइन धोखाधड़ी",
  "Banking & money recovery": "बैंकिंग और पैसों की वसूली",
  "Civil disputes": "दीवानी विवाद",
  "Motor accident claims": "सड़क दुर्घटना क्लेम",
  "Service matters": "सरकारी सेवा मामले",
  Corporate: "कंपनी मामले",
  Tax: "टैक्स",
  "Intellectual Property": "बौद्धिक संपदा",
  Constitutional: "संवैधानिक",
};

export const SUPREME_COURT = "Supreme Court of India";
export const DISTRICT_COURTS = "District & sessions courts";
export const CONSUMER_COMMISSIONS = "Consumer commissions";
export const TRIBUNALS = "Tribunals";

export const HIGH_COURTS = [
  "Allahabad High Court",
  "Delhi High Court",
  "Bombay High Court",
  "Madras High Court",
  "Calcutta High Court",
  "Karnataka High Court",
  "Punjab and Haryana High Court",
  "Gujarat High Court",
  "Rajasthan High Court",
  "Hyderabad High Court",
  "Kerala High Court",
  "Patna High Court",
  "Madhya Pradesh High Court",
  "Orissa High Court",
  "Gauhati High Court",
  "Himachal Pradesh High Court",
  "Uttarakhand High Court",
  "Jammu & Kashmir and Ladakh High Court",
] as const;

/** Courts an advocate can list: the Supreme Court, every High Court, and the court types below them. */
export const COURTS = [SUPREME_COURT, ...HIGH_COURTS, DISTRICT_COURTS, CONSUMER_COMMISSIONS, TRIBUNALS] as const;

const COURTS_HI: Record<string, string> = {
  [SUPREME_COURT]: "सुप्रीम कोर्ट",
  [DISTRICT_COURTS]: "ज़िला और सत्र न्यायालय",
  [CONSUMER_COMMISSIONS]: "उपभोक्ता आयोग",
  [TRIBUNALS]: "ट्रिब्यूनल",
};

export const LANGUAGES_HI: Record<string, string> = {
  English: "अंग्रेज़ी",
  Hindi: "हिंदी",
  Marathi: "मराठी",
  Punjabi: "पंजाबी",
  Gujarati: "गुजराती",
  Bengali: "बांग्ला",
  Tamil: "तमिल",
  Telugu: "तेलुगु",
  Kannada: "कन्नड़",
  Malayalam: "मलयालम",
  Urdu: "उर्दू",
  Odia: "ओड़िया",
};

export function practiceAreaLabel(area: string, lang: string): string {
  return lang === "hi" ? (PRACTICE_AREAS_HI[area as PracticeArea] ?? area) : area;
}

export function courtLabel(court: string, lang: string): string {
  if (lang !== "hi") return court;
  return COURTS_HI[court] ?? court.replace(/ High Court$/, " हाई कोर्ट");
}

export function languageLabel(language: string, lang: string): string {
  return lang === "hi" ? (LANGUAGES_HI[language] ?? language) : language;
}
