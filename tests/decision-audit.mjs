import assert from 'node:assert/strict';
import {auditEvidenceCoverage, auditParameterSelection, auditStageProgression, TOOL_DEFINITION} from '../src/kit/decision-audit.mjs';

// 1. Multi-objective Pareto frontier & weighting sensitivity
const tradeoff = auditParameterSelection({
  mode: 'parameter_selection',
  material_system: 'photocrosslinkable hydrogel',
  parameter_name: 'macromer concentration',
  application: 'osteochondral repair',
  proposed_choice: '20% w/v',
  candidates: [
    {label: '10% w/v', order_value: 10, feasible: true, metrics: [
      {name: 'modulus_kPa', value: 60, direction: 'higher', priority: 'primary'},
      {name: 'retention_30d_pct', value: 5, direction: 'higher', priority: 'primary'},
      {name: 'swelling_pct', value: 1400, direction: 'higher', priority: 'secondary'},
    ]},
    {label: '20% w/v', order_value: 20, feasible: true, metrics: [
      {name: 'modulus_kPa', value: 220, direction: 'higher', priority: 'primary'},
      {name: 'retention_30d_pct', value: 60, direction: 'higher', priority: 'primary'},
      {name: 'swelling_pct', value: 740, direction: 'higher', priority: 'secondary'},
    ]},
    {label: '30% w/v', order_value: 30, feasible: true, metrics: [
      {name: 'modulus_kPa', value: 820, direction: 'higher', priority: 'primary'},
      {name: 'retention_30d_pct', value: 90, direction: 'higher', priority: 'primary'},
      {name: 'swelling_pct', value: 490, direction: 'higher', priority: 'secondary'},
    ]},
  ],
});
assert.equal(tradeoff.status, 'REVIEW');
assert.equal(tradeoff.has_tradeoff, true);
assert.equal(tradeoff.top_primary_weighted, '30% w/v');
assert.equal(tradeoff.top_primary_only, '30% w/v');
assert.equal(tradeoff.pareto_frontier.length, 3);
assert.equal(tradeoff.step_gains.length, 2);
assert.ok(tradeoff.suggested_queries.length >= 1);

// 2. Dominated choice triggers ISSUE
const dominated = auditParameterSelection({
  mode: 'parameter_selection',
  proposed_choice: 'GroupA',
  literature_checked: true,
  candidates: [
    {label: 'GroupA', feasible: true, metrics: [
      {name: 'modulus_kPa', value: 100, direction: 'higher', priority: 'primary'},
      {name: 'viability_pct', value: 85, direction: 'higher', priority: 'primary'},
    ]},
    {label: 'GroupB', feasible: true, metrics: [
      {name: 'modulus_kPa', value: 250, direction: 'higher', priority: 'primary'},
      {name: 'viability_pct', value: 95, direction: 'higher', priority: 'primary'},
    ]},
  ],
});
assert.equal(dominated.status, 'ISSUE');
assert.deepEqual(dominated.pareto_frontier, ['GroupB']);
assert.ok(dominated.warnings.some(item => item.code === 'DOMINATED_CHOICE'));

// 3. Optimal non-dominated choice with literature reviewed returns OK
const cleanChoice = auditParameterSelection({
  mode: 'parameter_selection',
  proposed_choice: 'GroupB',
  literature_checked: true,
  candidates: [
    {label: 'GroupA', order_value: 1, feasible: true, metrics: [{name: 'modulus_kPa', value: 100, direction: 'higher', priority: 'primary'}]},
    {label: 'GroupB', order_value: 2, feasible: true, metrics: [{name: 'modulus_kPa', value: 250, direction: 'higher', priority: 'primary'}]},
  ],
});
assert.equal(cleanChoice.status, 'OK');
assert.equal(cleanChoice.warnings.length, 0);

// 3b. Target-window (physiological/engineering sweet spot) Pareto & scoring
const targetWindow = auditParameterSelection({
  mode: 'parameter_selection',
  material_system: 'porous subchondral scaffold',
  parameter_name: 'porogen ratio',
  proposed_choice: '1:1',
  literature_checked: true,
  candidates: [
    {label: '2:1', order_value: 0.5, feasible: true, metrics: [
      {name: 'compressive_strength_MPa', value: 5.8, direction: 'target_range', target_min: 5, target_max: 10, priority: 'primary', domain: 'physicochemical'},
      {name: 'porosity_pct', value: 51, direction: 'higher', priority: 'primary', domain: 'physicochemical'},
    ]},
    {label: '1:1', order_value: 1.0, feasible: true, metrics: [
      {name: 'compressive_strength_MPa', value: 8.3, direction: 'target_range', target_min: 5, target_max: 10, priority: 'primary', domain: 'physicochemical'},
      {name: 'porosity_pct', value: 60, direction: 'higher', priority: 'primary', domain: 'physicochemical'},
    ]},
    {label: '1:3', order_value: 3.0, feasible: true, metrics: [
      {name: 'compressive_strength_MPa', value: 13.7, direction: 'target_range', target_min: 5, target_max: 10, priority: 'primary', domain: 'physicochemical'},
      {name: 'porosity_pct', value: 76, direction: 'higher', priority: 'primary', domain: 'physicochemical'},
    ]},
  ],
});
assert.ok(targetWindow.pareto_frontier.includes('1:1'));
assert.ok(!targetWindow.pareto_frontier.includes('2:1'));
assert.equal(targetWindow.top_primary_weighted, '1:1');
assert.deepEqual(targetWindow.evidence_domains, ['physicochemical']);
assert.ok(targetWindow.warnings.some(item => item.code === 'SINGLE_DOMAIN_EVIDENCE'));
assert.ok(targetWindow.step_gains.some(s => s.metric_gain_ratios.some(m => m.target_distance === 0)));

// 3c. Dose-response plateau profile for ordered primary metrics
const plateauCase = auditParameterSelection({
  mode: 'parameter_selection',
  material_system: 'nanovesicle dispersion',
  parameter_name: 'working concentration',
  proposed_choice: '2x',
  literature_checked: true,
  candidates: [
    {label: '1x', order_value: 1, feasible: true, metrics: [{name: 'viability_72h', value: 2.1, direction: 'higher', priority: 'primary', domain: 'bioactivity'}]},
    {label: '2x', order_value: 2, feasible: true, metrics: [{name: 'viability_72h', value: 3.4, direction: 'higher', priority: 'primary', domain: 'bioactivity'}]},
    {label: '4x', order_value: 4, feasible: true, metrics: [{name: 'viability_72h', value: 3.35, direction: 'higher', priority: 'primary', domain: 'bioactivity'}]},
    {label: '8x', order_value: 8, feasible: true, metrics: [{name: 'viability_72h', value: 2.4, direction: 'higher', priority: 'primary', domain: 'bioactivity'}]},
  ],
});
assert.equal(plateauCase.status, 'OK');
assert.equal(plateauCase.plateau_profile.length, 1);
assert.equal(plateauCase.plateau_profile[0].best_value, 3.4);
assert.equal(plateauCase.plateau_profile[0].points[1].fraction_of_best, 1);
assert.ok(plateauCase.plateau_profile[0].points[2].fraction_of_best > 0.98);

// 4. Insufficient candidates or infeasible choice triggers ISSUE
const singleCand = auditParameterSelection({
  mode: 'parameter_selection',
  proposed_choice: '10 min',
  candidates: [
    {label: '10 min', feasible: true, metrics: [{name: 'coverage', value: 0.6, direction: 'higher', priority: 'primary'}]},
  ],
});
assert.equal(singleCand.status, 'ISSUE');
assert.ok(singleCand.warnings.some(item => item.code === 'INSUFFICIENT_CANDIDATES'));

const infeasibleChoice = auditParameterSelection({
  mode: 'parameter_selection',
  proposed_choice: 'HighDose',
  candidates: [
    {label: 'LowDose', feasible: true, metrics: [{name: 'activity', value: 0.8, direction: 'higher', priority: 'primary'}]},
    {label: 'HighDose', feasible: false, disqualify_reason: 'cytotoxicity', metrics: [{name: 'activity', value: 0.9, direction: 'higher', priority: 'primary'}]},
  ],
});
assert.equal(infeasibleChoice.status, 'ISSUE');
assert.ok(infeasibleChoice.warnings.some(item => item.code === 'INFEASIBLE_CHOICE'));

// 5. Stage progression control & attribution audit
const progMissing = auditStageProgression({
  mode: 'stage_progression',
  stage_from: 'material',
  stage_to: 'in vitro',
  all_materials: ['Blank', 'Hydrogel', 'Filler', 'Hydrogel/Filler'],
  proposed_advance: ['Hydrogel', 'Hydrogel/Filler'],
  target_constructs: ['Hydrogel/Filler'],
});
assert.equal(progMissing.status, 'REVIEW');
const missingNames = progMissing.missing_controls.map(item => item.material);
assert.ok(missingNames.includes('Blank'));
assert.ok(missingNames.includes('Filler'));

const progDropped = auditStageProgression({
  mode: 'stage_progression',
  stage_from: 'in vitro',
  stage_to: 'in vivo',
  all_materials: ['Control', 'Matrix', 'Composite'],
  previous_stage_advance: ['Control', 'Matrix', 'Composite'],
  proposed_advance: ['Control', 'Composite'],
  target_constructs: ['Composite'],
});
assert.equal(progDropped.status, 'REVIEW');
assert.ok(progDropped.dropped_from_previous.some(item => item.material === 'Matrix'));
assert.ok(progDropped.warnings.some(item => item.code === 'DROPPED_PREVIOUS_GROUPS'));

const progUnknown = auditStageProgression({
  mode: 'stage_progression',
  all_materials: ['Control', 'Matrix'],
  proposed_advance: ['Control', 'TypoGroup'],
});
assert.equal(progUnknown.status, 'ISSUE');
assert.deepEqual(progUnknown.unknown_items, ['TypoGroup']);

const progOk = auditStageProgression({
  mode: 'stage_progression',
  all_materials: ['Control', 'Matrix', 'Composite'],
  previous_stage_advance: ['Control', 'Matrix', 'Composite'],
  proposed_advance: ['Control', 'Matrix', 'Composite'],
  target_constructs: ['Composite'],
});
assert.equal(progOk.status, 'OK');

// 5b. Alias/duplicate drop warning prevents accidental removal of separately coded controls
const progAlias = auditStageProgression({
  mode: 'stage_progression',
  stage_from: 'material',
  stage_to: 'in vitro',
  all_materials: ['0wt%', 'BaseGel', 'Composite'],
  proposed_advance: ['0wt%', 'Composite'],
  target_constructs: ['Composite'],
  drop_reasons: [{material: 'BaseGel', reason: '与 0wt% 重复'}],
});
assert.equal(progAlias.status, 'REVIEW');
assert.ok(progAlias.warnings.some(item => item.code === 'ALIAS_DEDUP_DROP'));

// 6. Evidence coverage synthesis check
const covIssue = auditEvidenceCoverage({
  mode: 'evidence_coverage',
  covered_layers: ['characterization', 'viability'],
  planned_unmeasured_layers: ['in_vivo_histology'],
  acquired_experiments: [
    {id: 'Exp-1', layer: 'characterization', summarized_in_conclusions: true},
    {id: 'Exp-2', layer: 'viability', summarized_in_conclusions: false},
  ],
  negative_or_null_findings_included: false,
});
assert.equal(covIssue.status, 'ISSUE');
assert.ok(covIssue.warnings.some(item => item.code === 'UNSYNTHESIZED_DATASETS'));
assert.ok(covIssue.warnings.some(item => item.code === 'UNMEASURED_PLANNED_LAYERS'));
assert.ok(covIssue.warnings.some(item => item.code === 'MISSING_NEGATIVE_FINDINGS'));

const covOk = auditEvidenceCoverage({
  mode: 'evidence_coverage',
  covered_layers: ['characterization', 'viability', 'in_vivo_histology'],
  planned_unmeasured_layers: [],
  acquired_experiments: [
    {id: 'Exp-1', layer: 'characterization', summarized_in_conclusions: true},
    {id: 'Exp-2', layer: 'in_vivo_histology', summarized_in_conclusions: true},
  ],
  negative_or_null_findings_included: true,
});
assert.equal(covOk.status, 'OK');

const rendered = TOOL_DEFINITION.output.render({}, tradeoff);
assert.ok(Array.isArray(rendered) && rendered[0].type === 'text');
assert.ok(rendered[0].text.includes('pareto_frontier='));
assert.ok(rendered[0].text.includes('step_gains:'));
assert.ok(rendered[0].text.includes('plateau_profile:'));

console.log('PASS: decision-audit Pareto, target-window, plateau-profile, control audit, and evidence synthesis checks.');
