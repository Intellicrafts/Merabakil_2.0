"""The shared vocabulary for matching a client's case to advocates.

Practice areas and courts are the fixed lists advocates choose from on their
profile (frontend: src/lib/legal-taxonomy.ts — kept in sync by a test).
Everyday words a client uses (English, Hindi, Hinglish) map onto them, and
place names are normalised so "Gurgaon", "Gurugram" and "गुरुग्राम" are one place.
"""

from __future__ import annotations

import re

# ── Practice areas ───────────────────────────────────────────────────────────

PRACTICE_AREAS: tuple[str, ...] = (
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
)

# Checked in this order: the more specific areas first, so "online fraud" is
# Cyber rather than Criminal and "cheque bounce" is Banking rather than Criminal.
_AREA_WORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("Cyber crime & online fraud", (
        "cyber", "online fraud", "upi", "otp", "phishing", "digital arrest", "hacked", "hack",
        "sextortion", "task scam", "online scam", "fake call", "साइबर", "ऑनलाइन धोखा", "ठगी",
    )),
    ("Motor accident claims", (
        "motor accident", "road accident", "accident claim", "mact", "accident", "दुर्घटना", "एक्सीडेंट",
    )),
    ("Banking & money recovery", (
        "cheque", "check bounce", "loan", "emi", "recovery agent", "debt", "money recovery",
        "credit card", "bank", "udhaar", "udhar", "karz", "उधार", "चेक", "लोन", "कर्ज़", "कर्ज",
    )),
    ("Consumer", (
        "consumer", "refund", "defective", "warranty", "e-commerce", "online shopping", "insurance",
        "claim rejected", "airline", "flight", "builder delay", "उपभोक्ता", "रिफंड", "बीमा",
    )),
    ("Service matters", (
        "government job", "govt job", "service matter", "transfer order", "promotion", "departmental",
        "suspension", "सरकारी नौकरी",
    )),
    ("Labour", (
        "labour", "labor", "employment", "employer", "salary", "wages", "terminated", "termination",
        "fired", "layoff", "provident fund", "pf", "gratuity", "posh", "workplace",
        "full & final", "full and final", "relieving", "naukri", "नौकरी", "सैलरी", "वेतन", "मज़दूर",
    )),
    ("Family", (
        "family", "divorce", "marriage", "custody", "maintenance", "alimony", "dowry",
        "domestic violence", "talaq", "sasural", "in-laws", "शादी", "तलाक", "दहेज", "गुज़ारा",
        "गुजारा", "भरण-पोषण", "ससुराल", "परिवार",
    )),
    ("Property", (
        "property", "land", "plot", "flat", "house", "tenant", "landlord", "rent", "deposit",
        "eviction", "builder", "rera", "possession", "partition", "inheritance", "will deed",
        "wasiyat", "succession", "mutation", "zameen", "jameen", "makaan", "kiraya", "ज़मीन", "जमीन",
        "मकान", "किराय", "प्रॉपर्टी", "संपत्ति", "वसीयत",
    )),
    ("Tax", ("income tax", "gst", "tax", "टैक्स", "कर विभाग")),
    ("Intellectual Property", ("trademark", "copyright", "patent", "brand name", "ट्रेडमार्क")),
    ("Corporate", ("company", "startup", "shareholder", "director", "corporate", "llp", "कंपनी")),
    ("Constitutional", ("writ", "fundamental right", "pil", "public interest", "article 21", "constitution")),
    ("Criminal", (
        "criminal", "crime", "fir", "bail", "anticipatory", "arrest", "police", "chargesheet", "theft",
        "assault", "murder", "cheating", "fraud", "jamanat", "एफआईआर", "जमानत", "ज़मानत", "गिरफ्तार",
        "पुलिस", "अपराध",
    )),
    ("Civil disputes", (
        "civil", "injunction", "contract", "agreement", "breach", "defamation", "neighbour",
        "neighbor", "boundary", "दीवानी",
    )),
)

# When nobody in the client's state handles the exact area, these are the
# closest areas whose advocates commonly take such cases.
AREA_FALLBACKS: dict[str, tuple[str, ...]] = {
    "Cyber crime & online fraud": ("Criminal",),
    "Banking & money recovery": ("Civil disputes", "Criminal"),
    "Consumer": ("Civil disputes",),
    "Motor accident claims": ("Civil disputes",),
    "Service matters": ("Labour", "Constitutional"),
    "Labour": ("Service matters",),
    "Property": ("Civil disputes",),
    "Civil disputes": ("Property",),
    "Tax": ("Corporate",),
    "Intellectual Property": ("Corporate",),
    "Corporate": ("Civil disputes",),
}


def _mentions(text: str, word: str) -> bool:
    # Whole words for English ("rent" must not match "current"); plain substrings for Devanagari.
    if word.isascii():
        return re.search(rf"(?<![a-z0-9]){re.escape(word)}(?![a-z0-9])", text) is not None
    return word in text


def normalize_practice_area(text: str | None) -> str | None:
    """A practice area from the fixed list, from a label or everyday words. None if unclear."""
    if not text or not text.strip():
        return None
    raw = text.strip().lower()
    for area in PRACTICE_AREAS:
        if raw == area.lower():
            return area
    for area, words in _AREA_WORDS:
        if any(_mentions(raw, w) for w in words):
            return area
    return None


# ── Courts ───────────────────────────────────────────────────────────────────

SUPREME_COURT = "Supreme Court of India"
DISTRICT_COURTS = "District & sessions courts"
CONSUMER_COMMISSIONS = "Consumer commissions"
TRIBUNALS = "Tribunals"

HIGH_COURTS: tuple[str, ...] = (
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
)

COURTS: tuple[str, ...] = (SUPREME_COURT, *HIGH_COURTS, DISTRICT_COURTS, CONSUMER_COMMISSIONS, TRIBUNALS)

FORUMS: tuple[str, ...] = ("district", "high_court", "supreme_court", "consumer", "tribunal", "police")


# ── Places ───────────────────────────────────────────────────────────────────

STATES: tuple[str, ...] = (
    "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar",
    "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa",
    "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka",
    "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
    "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
    "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
)

_STATE_ALIASES: dict[str, str] = {
    "new delhi": "Delhi", "nct of delhi": "Delhi", "delhi ncr": "Delhi", "ncr": "Delhi", "दिल्ली": "Delhi",
    "up": "Uttar Pradesh", "u.p.": "Uttar Pradesh", "उत्तर प्रदेश": "Uttar Pradesh",
    "mp": "Madhya Pradesh", "m.p.": "Madhya Pradesh", "मध्य प्रदेश": "Madhya Pradesh",
    "orissa": "Odisha", "ओडिशा": "Odisha", "pondicherry": "Puducherry",
    "j&k": "Jammu and Kashmir", "jammu & kashmir": "Jammu and Kashmir", "kashmir": "Jammu and Kashmir",
    "हरियाणा": "Haryana", "पंजाब": "Punjab", "राजस्थान": "Rajasthan", "महाराष्ट्र": "Maharashtra",
    "बिहार": "Bihar", "गुजरात": "Gujarat", "कर्नाटक": "Karnataka", "तमिलनाडु": "Tamil Nadu",
    "तमिल नाडु": "Tamil Nadu", "पश्चिम बंगाल": "West Bengal", "बंगाल": "West Bengal",
    "उत्तराखंड": "Uttarakhand", "झारखंड": "Jharkhand", "छत्तीसगढ़": "Chhattisgarh",
    "हिमाचल प्रदेश": "Himachal Pradesh", "चंडीगढ़": "Chandigarh", "केरल": "Kerala",
    "तेलंगाना": "Telangana", "आंध्र प्रदेश": "Andhra Pradesh", "असम": "Assam", "गोवा": "Goa",
}

# Old names, spellings and Hindi names → the name India Post uses.
_CITY_ALIASES: dict[str, str] = {
    "gurgaon": "Gurugram", "गुड़गांव": "Gurugram", "गुरुग्राम": "Gurugram",
    "bombay": "Mumbai", "मुंबई": "Mumbai", "bangalore": "Bengaluru", "बेंगलुरु": "Bengaluru",
    "madras": "Chennai", "चेन्नई": "Chennai", "calcutta": "Kolkata", "कोलकाता": "Kolkata",
    "allahabad": "Prayagraj", "प्रयागराज": "Prayagraj", "poona": "Pune", "पुणे": "Pune",
    "baroda": "Vadodara", "cochin": "Kochi", "trivandrum": "Thiruvananthapuram",
    "mysore": "Mysuru", "banaras": "Varanasi", "benares": "Varanasi", "वाराणसी": "Varanasi",
    "new delhi": "Delhi", "नई दिल्ली": "Delhi", "दिल्ली": "Delhi",
    "noida": "Noida", "नोएडा": "Noida", "greater noida": "Noida", "gautam buddha nagar": "Noida",
    "ropar": "Rupnagar", "mohali": "Mohali", "sas nagar": "Mohali",
    "लखनऊ": "Lucknow", "जयपुर": "Jaipur", "पटना": "Patna", "भोपाल": "Bhopal", "इंदौर": "Indore",
    "चंडीगढ़": "Chandigarh", "हैदराबाद": "Hyderabad", "अहमदाबाद": "Ahmedabad", "कानपुर": "Kanpur",
    "गाज़ियाबाद": "Ghaziabad", "गाजियाबाद": "Ghaziabad", "फरीदाबाद": "Faridabad",
}

_CITY_STATE: dict[str, str] = {
    "Delhi": "Delhi", "Gurugram": "Haryana", "Faridabad": "Haryana", "Panipat": "Haryana",
    "Ambala": "Haryana", "Hisar": "Haryana", "Rohtak": "Haryana", "Sonipat": "Haryana",
    "Noida": "Uttar Pradesh", "Ghaziabad": "Uttar Pradesh", "Lucknow": "Uttar Pradesh",
    "Kanpur": "Uttar Pradesh", "Prayagraj": "Uttar Pradesh", "Varanasi": "Uttar Pradesh",
    "Agra": "Uttar Pradesh", "Meerut": "Uttar Pradesh", "Mumbai": "Maharashtra",
    "Pune": "Maharashtra", "Nagpur": "Maharashtra", "Nashik": "Maharashtra", "Thane": "Maharashtra",
    "Bengaluru": "Karnataka", "Mysuru": "Karnataka", "Chennai": "Tamil Nadu",
    "Coimbatore": "Tamil Nadu", "Madurai": "Tamil Nadu", "Kolkata": "West Bengal",
    "Hyderabad": "Telangana", "Visakhapatnam": "Andhra Pradesh", "Vijayawada": "Andhra Pradesh",
    "Ahmedabad": "Gujarat", "Surat": "Gujarat", "Vadodara": "Gujarat", "Rajkot": "Gujarat",
    "Jaipur": "Rajasthan", "Jodhpur": "Rajasthan", "Udaipur": "Rajasthan", "Kota": "Rajasthan",
    "Chandigarh": "Chandigarh", "Mohali": "Punjab", "Ludhiana": "Punjab", "Amritsar": "Punjab",
    "Jalandhar": "Punjab", "Patiala": "Punjab", "Rupnagar": "Punjab", "Patna": "Bihar",
    "Ranchi": "Jharkhand", "Bhopal": "Madhya Pradesh", "Indore": "Madhya Pradesh",
    "Gwalior": "Madhya Pradesh", "Jabalpur": "Madhya Pradesh", "Raipur": "Chhattisgarh",
    "Bhubaneswar": "Odisha", "Cuttack": "Odisha", "Guwahati": "Assam", "Dehradun": "Uttarakhand",
    "Shimla": "Himachal Pradesh", "Srinagar": "Jammu and Kashmir", "Jammu": "Jammu and Kashmir",
    "Kochi": "Kerala", "Thiruvananthapuram": "Kerala", "Panaji": "Goa",
}

_STATE_HIGH_COURT: tuple[tuple[tuple[str, ...], str], ...] = (
    (("Uttar Pradesh",), "Allahabad High Court"),
    (("Uttarakhand",), "Uttarakhand High Court"),
    (("Delhi",), "Delhi High Court"),
    (("Andhra Pradesh", "Telangana"), "Hyderabad High Court"),
    (("Rajasthan",), "Rajasthan High Court"),
    (("Maharashtra", "Goa", "Dadra and Nagar Haveli and Daman and Diu"), "Bombay High Court"),
    (("Karnataka",), "Karnataka High Court"),
    (("Tamil Nadu", "Puducherry"), "Madras High Court"),
    (("West Bengal", "Andaman and Nicobar Islands"), "Calcutta High Court"),
    (("Kerala", "Lakshadweep"), "Kerala High Court"),
    (("Gujarat",), "Gujarat High Court"),
    (("Punjab", "Haryana", "Chandigarh"), "Punjab and Haryana High Court"),
    (("Himachal Pradesh",), "Himachal Pradesh High Court"),
    (("Bihar", "Jharkhand"), "Patna High Court"),
    (("Madhya Pradesh", "Chhattisgarh"), "Madhya Pradesh High Court"),
    (("Odisha",), "Orissa High Court"),
    (("Assam", "Manipur", "Meghalaya", "Nagaland", "Mizoram", "Arunachal Pradesh", "Tripura", "Sikkim"),
     "Gauhati High Court"),
    (("Jammu and Kashmir", "Ladakh"), "Jammu & Kashmir and Ladakh High Court"),
)


def _clean(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def normalize_state(text: str | None) -> str | None:
    raw = _clean(text)
    if not raw:
        return None
    low = raw.lower()
    for state in STATES:
        if low == state.lower():
            return state
    if low in _STATE_ALIASES or raw in _STATE_ALIASES:
        return _STATE_ALIASES.get(low) or _STATE_ALIASES[raw]
    return None


def normalize_city(text: str | None) -> str | None:
    raw = _clean(text)
    if not raw:
        return None
    low = raw.lower()
    if low in _CITY_ALIASES or raw in _CITY_ALIASES:
        return _CITY_ALIASES.get(low) or _CITY_ALIASES[raw]
    # India Post districts: "South Delhi", "Mumbai Suburban" → the city clients name.
    if low.endswith(" delhi") or low == "delhi":
        return "Delhi"
    if low.startswith("mumbai"):
        return "Mumbai"
    return raw.title() if raw.isascii() else raw


def state_for_city(city: str | None) -> str | None:
    return _CITY_STATE.get(normalize_city(city) or "")


def high_courts_for_state(state: str | None) -> list[str]:
    for states, court in _STATE_HIGH_COURT:
        if state in states:
            return [court]
    return []


def court_for_forum(forum: str | None, state: str | None) -> list[str]:
    """The court an advocate lists on their profile for this kind of forum."""
    if forum == "district":
        return [DISTRICT_COURTS]
    if forum == "consumer":
        return [CONSUMER_COMMISSIONS]
    if forum == "tribunal":
        return [TRIBUNALS]
    if forum == "supreme_court":
        return [SUPREME_COURT]
    if forum == "high_court":
        return high_courts_for_state(state)
    return []


# ── Languages ────────────────────────────────────────────────────────────────

_LANGUAGES: dict[str, str] = {
    "en": "English", "english": "English", "अंग्रेज़ी": "English", "अंग्रेजी": "English",
    "hi": "Hindi", "hindi": "Hindi", "हिंदी": "Hindi", "हिन्दी": "Hindi", "hinglish": "Hindi",
    "mr": "Marathi", "marathi": "Marathi", "pa": "Punjabi", "punjabi": "Punjabi",
    "gu": "Gujarati", "gujarati": "Gujarati", "bn": "Bengali", "bengali": "Bengali", "bangla": "Bengali",
    "ta": "Tamil", "tamil": "Tamil", "te": "Telugu", "telugu": "Telugu", "kn": "Kannada",
    "kannada": "Kannada", "ml": "Malayalam", "malayalam": "Malayalam", "ur": "Urdu", "urdu": "Urdu",
    "or": "Odia", "odia": "Odia", "oriya": "Odia",
}


def normalize_language(text: str | None) -> str | None:
    raw = _clean(text)
    if not raw:
        return None
    return _LANGUAGES.get(raw.lower()) or _LANGUAGES.get(raw) or None
