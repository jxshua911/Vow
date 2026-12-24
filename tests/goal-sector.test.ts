import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeGoalCategory, normalizeGoalSector, normalizeSpecialistGoalSector } from '../src/lib/goalCategories.ts';
import { plannerCategory, plannerSector, plannerSpecialistSector } from '../supabase/functions/vow-goal-ai/goalDomain.ts';
import { selectCrossDomainKnowledgeFoundations } from '../supabase/functions/vow-goal-ai/knowledgeFallback.ts';
import { inferGoalResourceType } from '../src/lib/goalResources.ts';
import { parseDiscoveredGoalTool } from '../src/lib/integrations/catalog.ts';
import { validateCategorySpecificDetail } from '../supabase/functions/vow-goal-ai/planValidation.ts';

test('goal sectors remain open vocabulary instead of being forced into a fixed list', () => {
  const sectors = [
    'Agricultural engineering',
    'Aerospace systems',
    'Environmental conservation',
    'Public policy',
    'Maritime navigation',
    'Museum conservation',
    'Quantum computing',
    'Community health outreach',
  ];

  for (const sector of sectors) {
    assert.equal(normalizeGoalSector(sector), sector);
  }
});

test('sector labels are normalized without losing meaningful wording', () => {
  assert.equal(normalizeGoalSector('  Marine   Engineering  '), 'Marine Engineering');
  assert.equal(normalizeGoalSector('  '), 'General');
  assert.equal(normalizeGoalSector('A'.repeat(140)).length, 100);
});

test('broad compatibility categories still map legacy sector names', () => {
  assert.equal(normalizeGoalCategory('Sports'), 'fitness');
  assert.equal(normalizeGoalCategory('Education'), 'learning');
  assert.equal(normalizeGoalCategory('Finance'), 'money');
  assert.equal(normalizeGoalCategory('Engineering'), 'career');
  assert.equal(normalizeGoalCategory('Uncatalogued Field'), 'general');
});

test('server goal-generation categories are broad compatibility buckets, not sector limits', () => {
  assert.equal(plannerCategory('Engineering'), 'career');
  assert.equal(plannerCategory('Public Service'), 'career');
  assert.equal(plannerCategory('Business'), 'business');
  assert.equal(plannerCategory('Agriculture'), 'personal');
  assert.equal(plannerCategory('Health Sciences'), 'health');
  assert.equal(plannerCategory('Unknown Interdisciplinary Field'), 'general');
});

test('server goal-generation preserves any specialist sector independently', () => {
  const sectors = [
    'Aerospace systems engineering',
    'Indigenous language revitalisation',
    'Marine conservation',
    'Public-sector procurement',
    'Quantum information science',
    'Restoration ecology',
    'Culinary entrepreneurship',
    'Unfamiliar interdisciplinary field',
  ];
  for (const sector of sectors) {
    assert.equal(plannerSector(sector), sector);
  }
  assert.equal(plannerSector('  Marine   Engineering  '), 'Marine Engineering');
  assert.equal(plannerSector(''), 'Unclassified');
});

test('the integrations catalogue parses sector-tagged external tools without treating them as connected accounts', () => {
  const tool = parseDiscoveredGoalTool({
    id: 'resource-1',
    title: 'Suggested tool [Marine conservation] — NOAA Ocean Service',
    url: 'https://oceanservice.noaa.gov/',
    created_at: '2026-12-24T00:00:00.000Z',
  });
  assert.deepEqual(tool, {
    id: 'resource-1',
    url: 'https://oceanservice.noaa.gov/',
    title: 'NOAA Ocean Service',
    sector: 'Marine conservation',
    created_at: '2026-12-24T00:00:00.000Z',
  });
  assert.equal(parseDiscoveredGoalTool({
    id: 'resource-2',
    title: 'Suggested tool [Marine conservation] — Unsafe',
    url: 'http://example.com',
  }), null);
  assert.equal(parseDiscoveredGoalTool({
    id: 'resource-3',
    title: 'Suggested app: not a discovered tool',
    url: 'https://example.com/resource',
  }), null);
});

test('plan validation does not force unfamiliar sectors through unrelated category rules', () => {
  assert.equal(
    validateCategorySpecificDetail('Career', 'Rewrite the CV and prepare for four role interviews.', 4),
    null,
  );
  assert.equal(
    validateCategorySpecificDetail('Technology', 'Build a sensor prototype and test its readings.', 4),
    null,
  );
  assert.equal(
    validateCategorySpecificDetail('Marine conservation', 'Survey two coastal sites and record water-quality observations.', 4),
    null,
  );
  assert.equal(
    validateCategorySpecificDetail('Aerospace systems engineering', 'Prepare a wind-tunnel test protocol and analyse the results.', 4),
    null,
  );
  assert.equal(
    validateCategorySpecificDetail('Law', 'Review the relevant statute and draft a case brief.', 4),
    null,
  );
});

test('known goal sectors retain their relevant detail checks', () => {
  assert.equal(validateCategorySpecificDetail('Sports', 'Complete a 5 km running session and log the result.', 4), null);
  assert.equal(validateCategorySpecificDetail('business', 'Run 5 km and record the result.', 4), 'CATEGORY_DETAIL_BUSINESS');
  assert.equal(
    validateCategorySpecificDetail('Endurance running', 'Write a reflection about the goal and keep a journal.', 4, 'fitness'),
    'CATEGORY_DETAIL_FITNESS',
  );
  assert.equal(
    validateCategorySpecificDetail('Unknown learning field', 'Complete vague activities without any learning evidence.', 4, 'learning'),
    'CATEGORY_DETAIL_STUDY',
  );
  assert.equal(
    validateCategorySpecificDetail('Marine conservation', 'Prepare a wind-tunnel test protocol and analyse the results.', 4, 'career'),
    null,
  );
});

test('every clarification and plan output retains a specialist sector, not a broad category bucket', () => {
  assert.equal(plannerSpecialistSector('fitness', 'Endurance running', 'Run a first 10K'), 'Endurance running');
  assert.equal(plannerSpecialistSector('Sports', 'Football coaching', 'Improve coaching practice'), 'Football coaching');
  assert.equal(plannerSpecialistSector('career', 'Contract law', 'Prepare a case brief'), 'Contract law');
  assert.equal(plannerSpecialistSector('marine conservation', 'Coastal habitat restoration', 'Marine conservation'), 'marine conservation');
  assert.equal(plannerSpecialistSector('general', 'Specialist goal', 'Learn traditional boatbuilding'), 'Learn traditional boatbuilding');
  assert.equal(plannerSpecialistSector('Unclassified', 'Specialist goal', 'Learn traditional boatbuilding'), 'Learn traditional boatbuilding');
  assert.equal(plannerSpecialistSector('unknown', 'Unclassified', 'Aerospace systems engineering'), 'Aerospace systems engineering');
  assert.equal(plannerSpecialistSector('general', 'personal development', 'Build a low-cost water-quality sensor'), 'Build a low-cost water-quality sensor');
});

test('goal resources identify direct podcast pages as podcasts', () => {
  assert.equal(inferGoalResourceType('https://open.spotify.com/episode/123'), 'podcast');
  assert.equal(inferGoalResourceType('https://podcasts.apple.com/us/podcast/example/id123'), 'podcast');
  assert.equal(inferGoalResourceType('https://www.podbean.com/e/example'), 'podcast');
  assert.equal(inferGoalResourceType('https://www.youtube.com/watch?v=123'), 'youtube');
  assert.equal(inferGoalResourceType('https://example.org/research/article'), 'link');
});


test('database accepts podcast resources while preserving every existing goal resource type', () => {
  const migration = readFileSync(
    new URL('../supabase/migrations/20261224123000_add_podcast_goal_resource_type.sql', import.meta.url),
    'utf8',
  );
  for (const resourceType of ['youtube', 'instagram', 'image', 'video', 'podcast', 'link']) {
    assert.ok(migration.includes(`'${resourceType}'`), `missing ${resourceType} resource type`);
  }
});


test('uncatalogued sectors receive only explicitly labelled general execution foundations', () => {
  const foundations = selectCrossDomainKnowledgeFoundations(
    [
      { title: 'Outcome-to-deliverable progression', domain: 'projects', topic: 'project_execution',
        content: 'Define the finished outcome and identify dependencies.',
        principles: ['Define the finished outcome'], recommended_actions: ['Write acceptance criteria'],
        metrics: ['deliverables completed'], cautions: ['Avoid scope that does not serve the outcome'] },
      { title: 'Unrelated project template', domain: 'projects', topic: 'other' },
    ],
    [
      { title: 'Deliberate practice', domain: 'learning', topic: 'deliberate_practice',
        content: 'Target weaknesses and use feedback.',
        principles: ['Target weaknesses'], recommended_actions: ['Practise a manageable chunk'],
        metrics: ['quality repetitions'], cautions: ['High volume without attention is not deliberate practice'] },
    ],
  );

  assert.equal(foundations.length, 2);
  assert.deepEqual(foundations.map((item) => item.title), [
    'Outcome-to-deliverable progression',
    'Deliberate practice',
  ]);
  assert.ok(foundations.every((item) => item.retrieval_scope === 'cross_domain_foundation'));
  assert.ok(foundations.every((item) => item.retrieval_note.includes('not specialist-sector evidence')));
  assert.deepEqual(
    selectCrossDomainKnowledgeFoundations([], []),
    [],
  );
});


test('open-vocabulary sector names survive across unrelated specialist disciplines', () => {
  const sectors = [
    'Aerospace engineering',
    'Marine conservation',
    'Indigenous language revitalisation',
    'Public-sector procurement',
    'Quantum information science',
    'Urban planning',
    'Veterinary medicine',
    'Epidemiology',
    'Climate science',
    'Agricultural extension',
    'Soil science',
    'Forestry',
    'Fisheries science',
    'Renewable energy systems',
    'Mechatronics engineering',
    'Embedded systems engineering',
    'Robotics',
    'Geospatial information systems',
    'Oceanography',
    'Hydrology',
    'Nuclear engineering',
    'Materials science',
    'Biotechnology',
    'Pharmaceutical quality assurance',
    'Architecture',
    'Landscape architecture',
    'Construction management',
    'Quantity surveying',
    'Tax law',
    'International arbitration',
    'Public policy',
    'Diplomacy',
    'Supply-chain logistics',
    'Maritime operations',
    'Aviation management',
    'Hospitality management',
    'Culinary arts',
    'Special education',
    'Speech-language pathology',
    'Translation and interpretation',
    'Linguistics',
    'Museum curation',
    'Archaeological conservation',
    'Data journalism',
    'Documentary filmmaking',
    'Game design',
    'Sound engineering',
    'Fashion technology',
    'Industrial design',
    'Disaster-risk reduction',
    'Water-resource management',
    'Conservation agriculture',
    'Sign-language interpreting',
  ];

  for (const sector of sectors) {
    assert.equal(plannerSector(sector), sector);
    assert.equal(plannerSpecialistSector(sector, 'Unclassified', 'A goal in this field'), sector);
  }
});


test('client-side saved-plan normalisation cannot let a broad category erase a specialist sector', () => {
  assert.equal(normalizeSpecialistGoalSector('Fitness', 'Running', 'Run a 10K'), 'Running');
  assert.equal(normalizeSpecialistGoalSector('Career', 'Aerospace engineering', 'Build a flight simulator'), 'Aerospace engineering');
  assert.equal(normalizeSpecialistGoalSector('Technology', 'Embedded systems engineering', 'Build a sensor'), 'Embedded systems engineering');
  assert.equal(normalizeSpecialistGoalSector('Business', 'Product management', 'Ship a product'), 'Product management');
  assert.equal(normalizeSpecialistGoalSector('Education', 'Marine biology', 'Study ocean ecosystems'), 'Marine biology');
  assert.equal(normalizeSpecialistGoalSector('Specialist goal', 'Unclassified', 'Restore a historic sailing vessel'), 'Restore a historic sailing vessel');
  assert.equal(normalizeSpecialistGoalSector('Marine conservation', 'Environment', 'Survey a reef'), 'Marine conservation');
  assert.equal(normalizeSpecialistGoalSector('', 'General', 'Build a low-cost water-quality sensor'), 'Build a low-cost water-quality sensor');
});


test('every initial goal clarification is classified and researched as an open-world specialist goal', () => {
  const edge = readFileSync(
    new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url),
    'utf8',
  );
  assert.match(edge, /Every goal receives specialist-sector classification/);
  assert.match(edge, /There is no exhaustive sector list/);
  assert.match(edge, /if \(mode === "goal-clarify" \|\| !domain\?\.sector/);
  assert.match(edge, /mode === "goal-plan" \|\| mode === "goal-clarify" \|\| researchRequired/);
  assert.match(edge, /plannerSpecialistSector\(\s*r\.sector/);
  assert.match(edge, /plannerSpecialistSector\(\s*b\?\.sector/);
  assert.match(edge, /knowledge_usage_note: "Entries marked retrieval_scope=cross_domain_foundation/);
  const sectorClassification = edge.indexOf('console.log("[VOW AI] Final open-world domain:"');
  const sectorResearch = edge.indexOf('? researchGoalFacts(');
  assert.ok(sectorClassification >= 0 && sectorResearch > sectorClassification,
    'specialist classification must finish before sector-specific research starts');
  const knowledgeQueryStart = edge.indexOf('const knowledgeQuery = [');
  const knowledgeQueryEnd = edge.indexOf('].filter(Boolean)', knowledgeQueryStart);
  const knowledgeQuery = edge.slice(knowledgeQueryStart, knowledgeQueryEnd);
  assert.match(knowledgeQuery, /str\(domain\?\.sector, 120\)/);
  assert.match(knowledgeQuery, /str\(domain\?\.goal_type, 120\)/);
  assert.equal(edge.split('console.log("[VOW AI] Initial domain.category:"').length - 1, 1,
    'each request must perform one classification pass, not duplicate model calls');
});


test('saved goal reference lists preserve podcasts as a first-class resource type', () => {
  const referenceList = readFileSync(
    new URL('../src/components/GoalReferenceList.tsx', import.meta.url),
    'utf8',
  );
  assert.match(referenceList, /\['youtube', 'instagram', 'image', 'video', 'podcast', 'link'\]/);
});


test('business goals remain distinct from career goals for business-specific validation', () => {
  assert.equal(plannerCategory('Business'), 'business');
  assert.equal(
    validateCategorySpecificDetail('Business', 'Prepare a market analysis and validate the product offer.', 4),
    null,
  );
  assert.equal(
    validateCategorySpecificDetail('Business', 'Complete a running session and record the result.', 4),
    'CATEGORY_DETAIL_BUSINESS',
  );
  const edge = readFileSync(
    new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url),
    'utf8',
  );
  assert.match(edge, /category \(one broad compatibility bucket from fitness, learning, career, business,/);
  assert.match(edge, /g\?\.domain\?\.compatibility_category \|\| g\?\.domain\?\.category/);
  const planner = readFileSync(new URL('../src/components/GoalPlanner.tsx', import.meta.url), 'utf8');
  assert.match(planner, /compatibility_category: typeof next\.category === 'string'/);
  assert.match(planner, /compatibility_category: goalDomain\.compatibility_category \|\| goalDomain\.category/);
  assert.match(planner, /checkContentSafety\(\[rawInput, why\]\.filter/);
  assert.match(planner, /checkContentSafety\(\[rawInput, why, \.\.\.clarification\.questions, \.\.\.answers\]\.filter/);
});
