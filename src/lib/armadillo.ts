import { INTEGRATIONS, recommendIntegrations, type IntegrationDefinition } from './integrations/catalog';

export type ArmadilloResult = {
  category: string;
  sector: string;
  goal_type: string;
  metric: string;
  evidence: string[];
  integration: string | null;
  fallback: string;
  confidence: number;
  methodology: string;
  required_inputs: string[];
  needs_ai_research: boolean;
  research_reason: string | null;
  target?: string | null;
  time_target?: string | null;
};

const rules = [
  {
    category: 'Sports',
    goal_type: 'Running',
    metric: 'distance, pace, time',
    evidence: ['activity distance', 'activity pace', 'activity time'],
    integration: 'Strava',
    methodology: 'Build running volume gradually, establish a measurable baseline, then progress pace or distance through structured sessions and recovery.',
    required_inputs: ['current running baseline', 'target distance or time', 'available training days'],
    keywords: ['run', 'running', '5k', '10k', 'marathon', 'half marathon', 'mile', 'km', 'xc', 'cross country'],
  },
  {
    category: 'Sports',
    goal_type: 'Cycling',
    metric: 'distance, duration',
    evidence: ['ride distance', 'ride duration'],
    integration: 'Strava',
    methodology: 'Establish current riding volume and pace, then progress duration or distance with purposeful sessions and recovery.',
    required_inputs: ['current cycling baseline', 'target distance or time', 'available training days'],
    keywords: ['cycle', 'cycling', 'bike', 'biking', 'ride', 'kilometre'],
  },
  {
    category: 'Sports',
    goal_type: 'Taekwondo / Martial Arts',
    metric: 'technique quality, controlled repetitions, coached feedback, training sessions',
    evidence: ['martial-arts practice sessions', 'technique checklists', 'instructor feedback', 'manual progress updates'],
    integration: null,
    methodology: 'Build beginner foundations progressively through stance, footwork, basic techniques, controlled solo drills, and instructor feedback. Treat belt readiness as an instructor-assessed outcome rather than a guaranteed timeline.',
    required_inputs: ['current martial-arts experience', 'available instructor or dojo access', 'current skill level and training days'],
    keywords: ['taekwondo', 'martial art', 'karate', 'judo', 'jiu-jitsu', 'jiujitsu', 'kickboxing', 'muay thai', 'kung fu', 'boxing training', 'combat sport'],
  },
  {
    category: 'Sports',
    goal_type: 'Football',
    metric: 'sessions, minutes, performance',
    evidence: ['training sessions', 'match activity', 'manual performance notes'],
    integration: 'Strava',
    methodology: 'Combine technical practice, position-specific work, conditioning, and match exposure while tracking consistent performance indicators.',
    required_inputs: ['position or role', 'current performance level', 'available training days'],
    keywords: ['football', 'soccer', 'match', 'football training'],
  },
  {
    category: 'Languages',
    goal_type: 'Language Learning',
    metric: 'vocabulary, comprehension, speaking, practice time',
    evidence: ['language practice sessions', 'vocabulary progress', 'speaking practice'],
    integration: 'Google Calendar',
    methodology: 'Establish a baseline, build useful vocabulary and grammar, practise comprehension and speaking, then increase real-world exposure.',
    required_inputs: ['target language', 'current level', 'target outcome or deadline'],
    keywords: ['spanish', 'french', 'japanese', 'german', 'swahili', 'italian', 'portuguese', 'mandarin', 'language'],
  },
  {
    category: 'Crafts/Hobbies',
    goal_type: 'Craft or Hobby',
    metric: 'practice sessions, completed projects, demonstrated skill',
    evidence: ['practice sessions', 'completed projects', 'manual progress updates'],
    integration: null,
    methodology: 'Identify the skill level and desired finished outcome, learn the core techniques, practise deliberately, and build progressively harder projects.',
    required_inputs: ['specific skill or craft', 'current level', 'target project or outcome'],
    keywords: ['knit', 'knitting', 'crochet', 'sew', 'sewing', 'embroidery', 'woodwork', 'woodworking', 'pottery', 'draw', 'drawing', 'paint', 'painting', 'craft'],
  },
  {
    category: 'Sports',
    goal_type: 'Sailing / Regatta',
    metric: 'race results, starts, boat handling, tactics, training sessions',
    evidence: ['sailing sessions', 'race results', 'training notes', 'manual performance tracking'],
    integration: null,
    methodology: 'Establish the sailor and boat baseline, identify the regatta format and competitive demands, then progress boat handling, starts, tactics, race execution and post-race analysis.',
    required_inputs: ['current sailing level', 'boat/class and competition format', 'target event or result'],
    keywords: ['sailing', 'sail', 'sailor', 'regatta', 'tanzacat', 'catamaran', 'dinghy'],
  },
  {
    category: 'Education',
    goal_type: 'Study',
    metric: 'study time, task completion, accuracy',
    evidence: ['study sessions', 'completed tasks', 'practice results'],
    integration: 'Google Calendar',
    methodology: 'Turn the outcome into specific study tasks, schedule focused sessions, use retrieval or practice, and review measurable progress.',
    required_inputs: ['subject or skill', 'current level', 'target outcome or deadline'],
    keywords: ['study', 'revise', 'revision', 'exam', 'homework', 'physics', 'chemistry', 'biology', 'maths', 'mathematics', 'school', 'coursework', 'assignment'],
  },
  {
    category: 'Education',
    goal_type: 'Psychology Study',
    metric: 'assessment marks, topic accuracy, timed-question performance, exam technique',
    evidence: ['psychology study sessions', 'practice-question results', 'topic accuracy', 'mock assessment marks'],
    integration: 'Google Calendar',
    methodology: 'Establish the current grade and assessment baseline, diagnose weak psychology topics and exam skills, then use retrieval, application questions, feedback and progressively timed practice to close the gap to the target grade.',
    required_inputs: ['current psychology grade or marks', 'exam board/course and assessment format', 'weak topics or recent assessment feedback', 'target assessment date'],
    keywords: ['psychology', 'psychological', 'psychology exam', 'psychology revision'],
  },
  {
    category: 'Reading',
    goal_type: 'Reading',
    metric: 'pages, books, reading time',
    evidence: ['pages read', 'books completed', 'reading sessions'],
    integration: null,
    methodology: 'Define the reading outcome, set a sustainable cadence, and track pages, sessions, or completed books against the commitment.',
    required_inputs: ['book or reading topic', 'target amount', 'available reading time'],
    keywords: ['read', 'reading', 'book', 'books', 'pages'],
  },
  {
    category: 'Mindfulness',
    goal_type: 'Meditation',
    metric: 'sessions, duration',
    evidence: ['meditation sessions', 'meditation duration'],
    integration: 'Medito',
    methodology: 'Build a consistent mindfulness habit with a realistic session length, frequency, and gradual progression.',
    required_inputs: ['preferred practice type', 'current consistency', 'target frequency'],
    keywords: ['meditate', 'meditation', 'mindfulness'],
  },
  {
    category: 'Technology/Projects',
    goal_type: 'GitHub Contributions',
    metric: 'contributions, pull requests, commits',
    evidence: ['GitHub activity'],
    integration: 'GitHub',
    methodology: 'Translate the project outcome into concrete deliverables, milestones, and reviewable implementation work, then track shipped progress.',
    required_inputs: ['project outcome', 'current project state', 'target deliverables'],
    keywords: ['github', 'commit', 'commits', 'pull request', 'contribution', 'coding project'],
  },
  {
    category: 'Career/Projects',
    goal_type: 'Project',
    metric: 'deliverables, milestones, completion',
    evidence: ['project milestones', 'completed deliverables', 'project review'],
    integration: 'Google Calendar',
    methodology: 'Define the finished outcome, break it into deliverables and milestones, schedule focused work, and review progress against the intended result.',
    required_inputs: ['project outcome', 'current project state', 'target deliverables or deadline'],
    keywords: ['portfolio', 'project', 'career', 'cv', 'resume', 'job', 'application', 'internship'],
  },
];

export function analyseGoalForEvidence(input: {
  title?: string | null;
  outcome?: string | null;
  why_it_matters?: string | null;
}): ArmadilloResult {
  const text = [input.title, input.outcome, input.why_it_matters].filter(Boolean).join(' ').toLowerCase();
  const rawText = [input.title, input.outcome, input.why_it_matters].filter(Boolean).join(' ');
  const tokens = rawText.match(/\b[A-Z][A-Z0-9]{1,7}\b/g) || [];
  const stopAcronyms = new Set(['AI', 'CV', 'UX', 'UI', 'GPS', 'API', 'SQL', 'CSS', 'HTML', 'PDF', 'IGCSE', 'SAT', 'GPA']);
  const unknownAcronym = tokens.find(token => !stopAcronyms.has(token));
  const knownAmbiguousTerms = /\b(t100|im|hyrox|spartan|ocr|utmb|bjj|mma|xc|cross[- ]?country|ironman|iron man|70\.3|70\s*\.\s*3)\b/i;
  const hasAmbiguousSignal = Boolean(unknownAcronym || knownAmbiguousTerms.test(text));

  const match = rules.find(rule => rule.keywords.some(keyword => text.includes(keyword)));

  if (!match)
    return {
      category: 'General',
      sector: 'Unclassified',
      goal_type: 'Specialist goal',
      metric: 'measurable progress toward the stated outcome',
      evidence: ['user clarification', 'manual progress updates', 'goal milestones'],
      integration: null,
      fallback: 'This goal is outside the deterministic examples. VOW must classify its exact sector and build a specialist plan dynamically rather than force it into an unrelated preset.',
      confidence: hasAmbiguousSignal ? 0.2 : 0.35,
      methodology: 'Research the goal and establish the correct domain, measurable baseline, milestones, and methodology before planning.',
      required_inputs: hasAmbiguousSignal
        ? ['what the ambiguous term means in this goal']
        : ['specific desired outcome', 'current baseline', 'deadline or target timeframe'],
      needs_ai_research: true,
      research_reason: hasAmbiguousSignal
        ? 'The goal contains an abbreviation, event name, or specialist term that needs research.'
        : 'No deterministic specialist rule matched the goal.',
    };

  return {
    category: match.category,
    // This is a specialist starting hint, not the broad UI category.
    // The server still runs open-world classification for every goal.
    sector: match.goal_type,
    goal_type: match.goal_type,
    metric: match.metric,
    evidence: match.evidence,
    integration: match.integration,
    fallback: 'Manual tracking remains fully usable if the suggested integration is not connected.',
    confidence: hasAmbiguousSignal ? 0.45 : 0.9,
    methodology: match.methodology,
    required_inputs: match.required_inputs,
    needs_ai_research: hasAmbiguousSignal,
    research_reason: hasAmbiguousSignal
      ? 'The goal contains an abbreviation, event name, or specialist term that should be verified with live research before the specialist methodology is finalised.'
      : null,
  };
}

export function recommendGoalIntegrations(input: {
  title?: string | null;
  outcome?: string | null;
  why_it_matters?: string | null;
  sector?: string | null;
  goal_type?: string | null;
}): IntegrationDefinition[] {
  const primaryName = analyseGoalForEvidence(input).integration;
  const primary = INTEGRATIONS.find((integration) => integration.name === primaryName);
  const matched = recommendIntegrations([input.title || '', input.outcome || '', input.why_it_matters || '', input.sector || '', input.goal_type || '']);
  return primary
    ? [primary, ...matched.filter((integration) => integration.id !== primary.id)]
    : matched;
}
