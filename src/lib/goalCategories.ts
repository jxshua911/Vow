export type GoalCategory =
  | 'fitness'
  | 'learning'
  | 'career'
  | 'creative'
  | 'mindfulness'
  | 'relationship'
  | 'health'
  | 'personal'
  | 'money'
  | 'home'
  | 'general';

const CATEGORY_ALIASES: Record<string, GoalCategory> = {
  fitness: 'fitness',
  exercise: 'fitness',
  workout: 'fitness',
  sports: 'fitness',
  sport: 'fitness',
  running: 'fitness',
  strength: 'fitness',
  gym: 'fitness',
  health: 'health',
  wellness: 'health',
  wellbeing: 'health',
  sleep: 'health',
  nutrition: 'health',
  recovery: 'health',
  learning: 'learning',
  study: 'learning',
  school: 'learning',
  education: 'learning',
  exam: 'learning',
  exams: 'learning',
  revision: 'learning',
  reading: 'learning',
  languages: 'learning',
  language: 'learning',
  maths: 'learning',
  math: 'learning',
  science: 'learning',
  "practical skills": 'learning',
  work: 'career',
  career: 'career',
  professional: 'career',
  job: 'career',
  jobsearch: 'career',
  "job search": 'career',
  business: 'career',
  startup: 'career',
  product: 'career',
  software: 'career',
  coding: 'career',
  programming: 'career',
  project: 'career',
  projects: 'career',
  "career/projects": 'career',
  "technology/projects": 'career',
  creative: 'creative',
  art: 'creative',
  drawing: 'creative',
  painting: 'creative',
  writing: 'creative',
  music: 'creative',
  guitar: 'creative',
  photography: 'creative',
  cooking: 'creative',
  baking: 'creative',
  craft: 'creative',
  crafts: 'creative',
  "crafts/hobbies": 'creative',
  "creative skills": 'creative',
  mindfulness: 'mindfulness',
  meditation: 'mindfulness',
  focus: 'mindfulness',
  stress: 'mindfulness',
  breathing: 'mindfulness',
  relationship: 'relationship',
  relationships: 'relationship',
  family: 'relationship',
  social: 'relationship',
  communication: 'relationship',
  parenting: 'relationship',
  friendship: 'relationship',
  personal: 'personal',
  habit: 'personal',
  habits: 'personal',
  routine: 'personal',
  "personal development": 'personal',
  "life admin": 'personal',
  productivity: 'personal',
  travel: 'personal',
  volunteering: 'relationship',
  community: 'personal',
  money: 'money',
  finance: 'money',
  financial: 'money',
  saving: 'money',
  savings: 'money',
  budgeting: 'money',
  purchase: 'money',
  home: 'home',
  household: 'home',
  cleaning: 'home',
  decluttering: 'home',
  maintenance: 'home',
  organisation: 'home',
  organization: 'home',
  general: 'general',
  "general goal": 'general',
  engineering: 'career',
  manufacturing: 'career',
  construction: 'career',
  architecture: 'career',
  law: 'career',
  legal: 'career',
  government: 'career',
  policy: 'career',
  research: 'learning',
  mathematics: 'learning',
  agriculture: 'personal',
  farming: 'personal',
  environment: 'personal',
  sustainability: 'personal',
  conservation: 'personal',
  climate: 'personal',
  nonprofit: 'career',
  ngo: 'career',
  entrepreneurship: 'career',
  marketing: 'career',
  sales: 'career',
  operations: 'career',
  management: 'career',
  leadership: 'career',
  investing: 'money',
  accounting: 'money',
  culinary: 'creative',
  food: 'creative',
  hospitality: 'career',
  tourism: 'personal',
  culture: 'creative',
  media: 'creative',
  film: 'creative',
  video: 'creative',
  design: 'creative',
  fashion: 'creative',
  gaming: 'creative',
  faith: 'personal',
  spiritual: 'personal',
  ministry: 'relationship',
  childcare: 'relationship',
  caregiving: 'relationship',
  logistics: 'career',
  property: 'money',
  security: 'personal',
  safety: 'personal',
  transport: 'personal',
  automotive: 'personal',
  aviation: 'personal',
  maritime: 'personal',
  marine: 'personal',
};

export function normalizeGoalCategory(value: unknown): GoalCategory | null {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return null;
  return CATEGORY_ALIASES[raw] ?? 'general';
}


/** Keeps the user's actual specialist sector even when it is not in the coarse UI category list. */
export function normalizeGoalSector(value: unknown, fallback = 'General'): string {
  const sector = String(value ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return sector || fallback;
}


const NON_SPECIALIST_SECTOR_LABELS = new Set([
  'fitness', 'sports', 'career', 'learning', 'education', 'creative',
  'mindfulness', 'relationship', 'health', 'personal', 'money', 'financial',
  'finance', 'home', 'general', 'business', 'technology', 'arts', 'hobbies',
  'wellbeing', 'wellness', 'productivity', 'life admin', 'life_admin',
  'travel', 'unclassified', 'unknown', 'unknown field', 'other',
  'general goal', 'specialist goal', 'personal development',
  'career/projects', 'technology/projects', 'project', 'projects',
]);

/**
 * Prefer the model's specific sector, but never let a coarse compatibility
 * category overwrite a known specialist sector when restoring or normalising
 * a saved plan.
 */
export function normalizeSpecialistGoalSector(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const sector = normalizeGoalSector(candidate, '');
    if (sector && !NON_SPECIALIST_SECTOR_LABELS.has(sector.toLowerCase())) {
      return sector;
    }
  }
  return 'Unclassified';
}
