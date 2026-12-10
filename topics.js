// Every built-in topic. Colours are derived from a hue so new topics need only a name.
// key: [name, hue]
const LIST = {
  art: ["Art", 350], sculpture: ["Sculpture & architecture", 30], music: ["Music", 280], film: ["Film & photography", 220],
  literature: ["Literature & poetry", 15], books: ["Great books", 25], mythology: ["Mythology & religion", 45], philosophy: ["Philosophy", 260],
  history: ["History", 35], ancient: ["Ancient ingenuity", 28], archaeology: ["Archaeology", 40], military: ["Military history & strategy", 0],
  biography: ["Remarkable people", 330], inventions: ["Inventions", 190], space: ["Space & astronomy", 230], physics: ["Physics", 210],
  chemistry: ["Chemistry", 170], biology: ["Biology", 140], animals: ["Animals & nature", 110], oceans: ["Oceans", 200],
  geology: ["Earth & geology", 30], climate: ["Weather & climate", 195], science: ["Science oddities", 175], math: ["Mathematics", 250],
  statistics: ["Statistics & data", 240], tech: ["Technology", 205], computing: ["Computer science & programming", 215], ai: ["AI & prompting", 265],
  security: ["Security & privacy", 45], engineering: ["Engineering", 25], energy: ["Energy", 55], materials: ["Materials", 20],
  transport: ["Cars, planes & trains", 210], cities: ["Cities & urbanism", 225], geo: ["Geography", 200], cultures: ["Cultures & travel", 15],
  language: ["Language & syntax", 270], linguistics: ["Languages of the world", 290], writing: ["Writing well", 300], communication: ["Communication & persuasion", 320],
  negotiation: ["Negotiation", 340], psychology: ["Psychology", 300], biases: ["Thinking & cognitive biases", 275], ethics: ["Ethics", 255],
  law: ["Law", 150], politics: ["Politics & government", 5], economics: ["Economics", 160], business: ["Business & entrepreneurship", 185],
  marketing: ["Marketing", 330], leadership: ["Leadership & management", 235], productivity: ["Productivity & habits", 165], accounting: ["Accounting", 210],
  money: ["Money management", 145], invest: ["Investing", 135], realestate: ["Real estate", 35], medicine: ["Medicine", 355],
  health: ["Health & the body", 0], nutrition: ["Food & nutrition", 30], cooking: ["Cooking & cuisine", 20], fitness: ["Fitness & sport science", 15],
  sleep: ["Sleep & the brain", 245], mental: ["Mental health", 185], agri: ["Agriculture", 95], gardening: ["Gardening & plants", 105],
  diy: ["Home, DIY & repair", 30], crafts: ["Crafts & making", 40], design: ["Design", 320], fashion: ["Fashion & textiles", 335],
  survival: ["Survival & first aid", 10], games: ["Games, puzzles & chess", 60], sport: ["Sport", 120], space_ex: ["Space exploration", 225],
};
const SEED_HUES = { art: 350, space: 230, science: 175, tech: 205, ancient: 28, language: 270, law: 150, accounting: 210, ai: 265, agri: 95, geo: 200, security: 45, money: 145, invest: 135, books: 25 };

export function hueOf(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export function colours(h) { return { c: `hsl(${h} 45% 15%)`, h: `hsl(${h} 70% 82%)`, a: `hsl(${h} 85% 66%)` }; }

export const TOPICS = Object.fromEntries(Object.entries(LIST).map(([k, [n, h]]) => [k, { n, ...colours(SEED_HUES[k] ?? h) }]));
export const GROUPS = [
  ["Arts & culture", ["art", "sculpture", "music", "film", "literature", "books", "mythology", "philosophy", "design", "fashion", "cultures"]],
  ["History", ["history", "ancient", "archaeology", "military", "biography", "inventions", "politics"]],
  ["Science & nature", ["space", "space_ex", "physics", "chemistry", "biology", "animals", "oceans", "geology", "climate", "science", "math", "statistics", "medicine"]],
  ["Technology", ["tech", "computing", "ai", "security", "engineering", "energy", "materials", "transport", "cities"]],
  ["Mind & language", ["language", "linguistics", "writing", "communication", "negotiation", "psychology", "biases", "ethics", "geo"]],
  ["Work & money", ["law", "economics", "business", "marketing", "leadership", "productivity", "accounting", "money", "invest", "realestate"]],
  ["Body & everyday life", ["health", "nutrition", "cooking", "fitness", "sleep", "mental", "agri", "gardening", "diy", "crafts", "survival", "games", "sport"]],
];
