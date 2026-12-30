/**
 * Quantitative multi-objective decision support, experimental control audit,
 * and evidence synthesis check for osteochondral biomaterials research.
 */

export const name = 'bone-decision-audit';
export const inject = ['tools'];

const BLANK_CONTROL_RE = /^(control|ctrl|blank|sham|defect|model|normal|native|uncoated|untreated|pbs|saline|empty|vehicle)$/i;
const BLANK_CONTROL_ZH_RE = /(空白|假手术|缺损|模型|阴性对照|未涂层|纯支架)/;
const ALIAS_DEDUP_RE = /(重复|同义|等同|相同|等价|别名|已包含|已被.*替代|已由.*代表|duplicate|redundant|equivalent|same\s+as|alias)/i;

function round4(val) {
  return Math.round(val * 10000) / 10000;
}

function targetDistance(val, meta) {
  const hasMin = Number.isFinite(meta.target_min);
  const hasMax = Number.isFinite(meta.target_max);
  if (hasMin && hasMax) {
    if (val >= meta.target_min && val <= meta.target_max) return 0;
    return val < meta.target_min ? meta.target_min - val : val - meta.target_max;
  }
  if (Number.isFinite(meta.target_value)) return Math.abs(val - meta.target_value);
  return 0;
}

function orientedValue(val, meta) {
  if (meta.direction === 'target_range') return -targetDistance(val, meta);
  return meta.direction === 'lower' ? -val : val;
}

function buildLiteratureQueries(materialSystem, parameterName, application) {
  const sys = String(materialSystem || 'biomaterial scaffold').trim();
  const param = String(parameterName || 'concentration ratio').trim();
  const app = String(application || 'osteochondral repair').trim();
  return [
    `${sys} ${param} optimal ${app}`,
    `${sys} ${param} mechanical properties biocompatibility bone cartilage`,
  ];
}

function splitCompositeTokens(label) {
  const cleaned = String(label || '').trim();
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/[/+@,\s]+/).map(part => part.trim()).filter(Boolean);
  const tokens = new Set();
  for (const raw of rawTokens) {
    tokens.add(raw.toLowerCase());
    const strippedLead = raw.replace(/^\d+(?:\.\d+)?\s*(?:%|wt%|w\/v%|v\/v%|mM|µM|uM|mg\/mL|ng|µg)?\s*[-_]?/i, '').trim();
    if (strippedLead && strippedLead.length >= 2) tokens.add(strippedLead.toLowerCase());
    if (raw.includes('-')) {
      for (const sub of raw.split('-').map(part => part.trim()).filter(Boolean)) {
        if (sub.length >= 2) tokens.add(sub.toLowerCase());
      }
    }
  }
  return [...tokens];
}

function normalizeStem(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?\s*(?:%|wt%|w\/v|v\/v|ng|µg|ug|mg|mm|um|µm|h|min|kpa|mpa)?/gi, '#')
    .replace(/\s+/g, '');
}

/**
 * Multi-objective Pareto & sensitivity analysis across measured parameter candidates.
 */
export function auditParameterSelection(args) {
  const candidates = Array.isArray(args.candidates) ? args.candidates : [];
  const proposedChoice = String(args.proposed_choice ?? '').trim();
  const literatureChecked = Boolean(args.literature_checked);
  const warnings = [];

  if (candidates.length < 2) {
    warnings.push({
      code: 'INSUFFICIENT_CANDIDATES',
      severity: 'high',
      message: '至少需要比较 2 个候选条件才能开展多指标权衡分析',
    });
  }

  const measuredCount = candidates.filter(candidate =>
    Array.isArray(candidate.metrics) && candidate.metrics.some(metric => Number.isFinite(Number(metric.value))),
  ).length;
  if (candidates.length >= 2 && measuredCount < 2) {
    warnings.push({
      code: 'INSUFFICIENT_MEASUREMENTS',
      severity: 'high',
      message: `当前仅 ${measuredCount} 个候选条件包含有效定量测量，建议补全其他候选的实测数据后再做比较`,
    });
  }

  const feasible = candidates.filter(candidate => candidate.feasible !== false);
  const disqualified = candidates
    .filter(candidate => candidate.feasible === false)
    .map(candidate => ({label: candidate.label, reason: candidate.disqualify_reason || '未通过实验可行性约束'}));

  const proposedObj = candidates.find(candidate => candidate.label === proposedChoice);
  if (!proposedObj) {
    warnings.push({
      code: 'PROPOSED_NOT_IN_CANDIDATES',
      severity: 'high',
      message: `拟选条件 "${proposedChoice}" 未出现在候选列表中`,
    });
  } else if (proposedObj.feasible === false) {
    warnings.push({
      code: 'INFEASIBLE_CHOICE',
      severity: 'high',
      message: `拟选条件 "${proposedChoice}" 已标为不可行（${proposedObj.disqualify_reason || '未满足实验约束'}）`,
    });
  }

  const metricMeta = new Map();
  const evidenceDomains = new Set();
  for (const candidate of candidates) {
    for (const metric of candidate.metrics || []) {
      if (metric.domain) evidenceDomains.add(String(metric.domain).trim());
      if (!metricMeta.has(metric.name)) {
        const dir = metric.direction === 'lower' || metric.direction === 'target_range' ? metric.direction : 'higher';
        metricMeta.set(metric.name, {
          name: metric.name,
          direction: dir,
          priority: metric.priority === 'secondary' ? 'secondary' : 'primary',
          domain: metric.domain ? String(metric.domain).trim() : null,
          target_min: metric.target_min != null ? Number(metric.target_min) : NaN,
          target_max: metric.target_max != null ? Number(metric.target_max) : NaN,
          target_value: metric.target_value != null ? Number(metric.target_value) : NaN,
        });
      }
    }
  }
  const metricNames = [...metricMeta.keys()];

  const valueMatrix = new Map();
  for (const candidate of candidates) {
    const row = new Map();
    for (const metric of candidate.metrics || []) {
      row.set(metric.name, Number(metric.value));
    }
    valueMatrix.set(candidate.label, row);
  }

  const normScores = new Map();
  for (const candidate of feasible) {
    normScores.set(candidate.label, {equalSum: 0, equalCount: 0, weightedSum: 0, weightedDen: 0, primarySum: 0, primaryCount: 0});
  }

  for (const metricName of metricNames) {
    const meta = metricMeta.get(metricName);
    const vals = [];
    for (const candidate of feasible) {
      const val = valueMatrix.get(candidate.label)?.get(metricName);
      if (Number.isFinite(val)) vals.push(val);
    }
    if (vals.length === 0) continue;
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = maxVal - minVal;
    const maxTargetDist = meta.direction === 'target_range'
      ? Math.max(...vals.map(val => targetDistance(val, meta)))
      : 0;
    const weight = meta.priority === 'primary' ? 2.0 : 0.7;
    for (const candidate of feasible) {
      const val = valueMatrix.get(candidate.label)?.get(metricName);
      if (!Number.isFinite(val)) continue;
      let normalized = 0.5;
      if (meta.direction === 'target_range') {
        const dist = targetDistance(val, meta);
        normalized = maxTargetDist <= 1e-12 ? 1.0 : 1.0 - (dist / maxTargetDist);
      } else if (span > 1e-12) {
        normalized = meta.direction === 'lower' ? (maxVal - val) / span : (val - minVal) / span;
      }
      const bucket = normScores.get(candidate.label);
      bucket.equalSum += normalized;
      bucket.equalCount += 1;
      bucket.weightedSum += normalized * weight;
      bucket.weightedDen += weight;
      if (meta.priority === 'primary') {
        bucket.primarySum += normalized;
        bucket.primaryCount += 1;
      }
    }
  }

  const paretoFrontier = [];
  for (const candidateA of feasible) {
    let dominated = false;
    for (const candidateB of feasible) {
      if (candidateA.label === candidateB.label) continue;
      let shared = 0;
      let allGe = true;
      let anyGt = false;
      for (const metricName of metricNames) {
        const valA = valueMatrix.get(candidateA.label)?.get(metricName);
        const valB = valueMatrix.get(candidateB.label)?.get(metricName);
        if (!Number.isFinite(valA) || !Number.isFinite(valB)) continue;
        shared += 1;
        const meta = metricMeta.get(metricName);
        const ordA = orientedValue(valA, meta);
        const ordB = orientedValue(valB, meta);
        if (ordB < ordA - 1e-12) {
          allGe = false;
          break;
        }
        if (ordB > ordA + 1e-12) anyGt = true;
      }
      if (shared > 0 && allGe && anyGt) {
        dominated = true;
        break;
      }
    }
    if (!dominated) paretoFrontier.push(candidateA.label);
  }

  const rankings = feasible.map(candidate => {
    const bucket = normScores.get(candidate.label);
    return {
      label: candidate.label,
      order_value: Number.isFinite(candidate.order_value) ? candidate.order_value : null,
      pareto_optimal: paretoFrontier.includes(candidate.label),
      primary_weighted_score: bucket.weightedDen > 0 ? round4(bucket.weightedSum / bucket.weightedDen) : 0,
      equal_weight_score: bucket.equalCount > 0 ? round4(bucket.equalSum / bucket.equalCount) : 0,
      primary_only_score: bucket.primaryCount > 0 ? round4(bucket.primarySum / bucket.primaryCount) : 0,
    };
  }).sort((left, right) => right.primary_weighted_score - left.primary_weighted_score || right.primary_only_score - left.primary_only_score);

  if (proposedObj && proposedObj.feasible !== false && !paretoFrontier.includes(proposedChoice)) {
    warnings.push({
      code: 'DOMINATED_CHOICE',
      severity: 'high',
      message: `拟选条件 "${proposedChoice}" 被其他可行候选在全部给定指标上严格支配（当前 Pareto 前沿为 ${paretoFrontier.join(', ')}）`,
    });
  }

  const orderedFeasible = feasible
    .filter(candidate => Number.isFinite(candidate.order_value))
    .sort((left, right) => left.order_value - right.order_value);

  const stepGains = [];
  if (orderedFeasible.length >= 2) {
    for (let idx = 1; idx < orderedFeasible.length; idx++) {
      const prev = orderedFeasible[idx - 1];
      const curr = orderedFeasible[idx];
      const metricRatios = [];
      for (const metricName of metricNames) {
        const prevVal = valueMatrix.get(prev.label)?.get(metricName);
        const currVal = valueMatrix.get(curr.label)?.get(metricName);
        if (Number.isFinite(prevVal) && Number.isFinite(currVal)) {
          const meta = metricMeta.get(metricName);
          if (meta.direction === 'target_range') {
            metricRatios.push({metric: metricName, target_distance: round4(targetDistance(currVal, meta))});
          } else if (Math.abs(prevVal) > 1e-12) {
            const ratio = meta.direction === 'lower' ? (currVal !== 0 ? prevVal / currVal : 0) : currVal / prevVal;
            metricRatios.push({metric: metricName, ratio: round4(ratio)});
          }
        }
      }
      stepGains.push({from: prev.label, to: curr.label, metric_gain_ratios: metricRatios});
    }
  }

  const plateauProfile = [];
  if (orderedFeasible.length >= 2) {
    for (const metricName of metricNames) {
      const meta = metricMeta.get(metricName);
      if (meta.priority !== 'primary' || meta.direction === 'target_range') continue;
      const series = [];
      for (const candidate of orderedFeasible) {
        const val = valueMatrix.get(candidate.label)?.get(metricName);
        if (Number.isFinite(val)) series.push({label: candidate.label, value: val});
      }
      if (series.length < 2) continue;
      const bestVal = meta.direction === 'lower'
        ? Math.min(...series.map(item => item.value))
        : Math.max(...series.map(item => item.value));
      if (Math.abs(bestVal) <= 1e-12) continue;
      plateauProfile.push({
        metric: metricName,
        direction: meta.direction,
        best_value: round4(bestVal),
        points: series.map(item => {
          const frac = meta.direction === 'lower'
            ? (Math.abs(item.value) > 1e-12 ? bestVal / item.value : 0)
            : item.value / bestVal;
          return {label: item.label, value: round4(item.value), fraction_of_best: round4(frac)};
        }),
      });
    }
  }

  const topWeighted = rankings[0]?.label || null;
  const topPrimary = [...rankings].sort((left, right) => right.primary_only_score - left.primary_only_score)[0]?.label || null;
  const hasTradeoff = (
    paretoFrontier.length >= 2 ||
    (topWeighted !== null && topWeighted !== proposedChoice) ||
    (topPrimary !== null && topPrimary !== proposedChoice)
  );
  const suggestedQueries = hasTradeoff && !literatureChecked
    ? buildLiteratureQueries(args.material_system, args.parameter_name, args.application)
    : [];

  if (hasTradeoff && !literatureChecked) {
    warnings.push({
      code: 'TRADEOFF_LITERATURE_CONTEXT',
      severity: 'info',
      message: '候选条件存在多指标 Pareto 权衡或不同权重下排序分歧，可参考同行评审文献中的同类材料常规工作窗口辅助判断',
    });
  }

  let status = 'OK';
  if (warnings.some(item => item.severity === 'high')) status = 'ISSUE';
  else if (warnings.length > 0) status = 'REVIEW';

  const domainsList = [...evidenceDomains];
  if (domainsList.length === 1 && domainsList[0] === 'physicochemical') {
    warnings.push({
      code: 'SINGLE_DOMAIN_EVIDENCE',
      severity: 'info',
      message: '当前候选比较矩阵仅包含理化或力学维度，若涉及活性复合比例或表面修饰，确认是否需要补充初步生物活性或过程动力学实测数据',
    });
    if (status === 'OK') status = 'REVIEW';
  }

  return {
    mode: 'parameter_selection',
    status,
    proposed_choice: proposedChoice,
    pareto_frontier: paretoFrontier,
    top_primary_weighted: topWeighted,
    top_primary_only: topPrimary,
    has_tradeoff: hasTradeoff,
    evidence_domains: domainsList,
    suggested_queries: suggestedQueries,
    disqualified,
    rankings,
    step_gains: stepGains,
    plateau_profile: plateauProfile,
    warnings,
  };
}

/**
 * Experimental control & attribution completeness audit across study stages.
 */
export function auditStageProgression(args) {
  const allMaterials = (Array.isArray(args.all_materials) ? args.all_materials : []).map(item => String(item).trim()).filter(Boolean);
  const proposedAdvance = (Array.isArray(args.proposed_advance) ? args.proposed_advance : []).map(item => String(item).trim()).filter(Boolean);
  const targetConstructs = (Array.isArray(args.target_constructs) ? args.target_constructs : []).map(item => String(item).trim()).filter(Boolean);
  const previousStageAdvance = (Array.isArray(args.previous_stage_advance) ? args.previous_stage_advance : []).map(item => String(item).trim()).filter(Boolean);
  const dropReasons = new Map();
  for (const entry of Array.isArray(args.drop_reasons) ? args.drop_reasons : []) {
    if (entry && entry.material) {
      dropReasons.set(String(entry.material).trim().toLowerCase(), String(entry.reason || '').trim());
    }
  }

  const allLower = new Set(allMaterials.map(item => item.toLowerCase()));
  const advLower = new Set(proposedAdvance.map(item => item.toLowerCase()));
  const unknownItems = proposedAdvance.filter(item => allMaterials.length > 0 && !allLower.has(item.toLowerCase()));

  const targets = targetConstructs.length > 0 ? targetConstructs : proposedAdvance;
  const targetTokens = new Set();
  for (const target of targets) {
    for (const token of splitCompositeTokens(target)) targetTokens.add(token);
  }

  const missingControls = [];
  const missingSet = new Set();
  const aliasDedupDrops = [];
  const addMissingControl = (material, reason, detail) => {
    const low = material.toLowerCase();
    if (missingSet.has(low)) return;
    missingSet.add(low);
    missingControls.push({material, reason, detail});
  };

  for (const material of allMaterials) {
    const low = material.toLowerCase();
    if (advLower.has(low)) continue;
    const reason = dropReasons.get(low);
    if (reason) {
      if (ALIAS_DEDUP_RE.test(reason)) {
        aliasDedupDrops.push({material, reason});
      }
      continue;
    }

    if (BLANK_CONTROL_RE.test(material) || BLANK_CONTROL_ZH_RE.test(material)) {
      addMissingControl(material, 'blank_or_model_control', `"${material}" 为空白、阴性或模型对照，建议确认是否需要在本阶段保留`);
      continue;
    }

    const stem = normalizeStem(material);
    if (!stem.includes('#') && targetTokens.has(low)) {
      addMissingControl(material, 'base_component_control', `"${material}" 是拟推进复合构建体的组成组分或裸载体对照，保留有助于拆分单因素归因`);
      continue;
    }

    const prefixMatch = targets.find(target => {
      const tLow = target.toLowerCase();
      return tLow.length > low.length + 1 && (
        tLow.startsWith(`${low}/`) ||
        tLow.startsWith(`${low}-`) ||
        tLow.startsWith(`${low}+`) ||
        tLow.startsWith(`${low}@`) ||
        tLow.startsWith(`${low} `)
      );
    });
    if (prefixMatch && !stem.includes('#')) {
      addMissingControl(material, 'base_scaffold_control', `"${material}" 为拟推进组 "${prefixMatch}" 的基础骨架或未修饰载体对照，建议确认是否保留`);
    }
  }

  const droppedFromPrevious = previousStageAdvance
    .filter(item => !advLower.has(item.toLowerCase()))
    .map(item => ({material: item, reason: dropReasons.get(item.toLowerCase()) || '未注明原因'}));

  const warnings = [];
  if (unknownItems.length > 0) {
    warnings.push({
      code: 'UNKNOWN_MATERIAL_NAMES',
      severity: 'high',
      message: `拟推进名单中存在未在研究材料清单出现的条目（${unknownItems.join(', ')}）`,
    });
  }
  for (const item of missingControls) {
    warnings.push({
      code: item.reason === 'blank_or_model_control' ? 'MISSING_BLANK_CONTROL' : 'MISSING_ATTRIBUTION_CONTROL',
      severity: 'medium',
      message: item.detail,
    });
  }
  const unexplainedDrops = droppedFromPrevious.filter(item => item.reason === '未注明原因');
  if (unexplainedDrops.length > 0) {
    warnings.push({
      code: 'DROPPED_PREVIOUS_GROUPS',
      severity: 'medium',
      message: `较上一阶段移除了 ${unexplainedDrops.map(item => item.material).join(', ')}，请核对移除依据并确认不影响下游对照归因`,
    });
  }
  for (const item of aliasDedupDrops) {
    warnings.push({
      code: 'ALIAS_DEDUP_DROP',
      severity: 'medium',
      message: `"${item.material}" 因被视为重复或同义组而移除（${item.reason}）；当同一基体或对照在不同环节设有独立编号时，请确认下游实验不会单独引用该编号，必要时一并保留`,
    });
  }

  let status = 'OK';
  if (warnings.some(item => item.severity === 'high')) status = 'ISSUE';
  else if (warnings.length > 0) status = 'REVIEW';

  return {
    mode: 'stage_progression',
    status,
    stage_from: args.stage_from || '',
    stage_to: args.stage_to || '',
    proposed_count: proposedAdvance.length,
    unknown_items: unknownItems,
    missing_controls: missingControls,
    dropped_from_previous: droppedFromPrevious,
    warnings,
  };
}

/**
 * Synthesis completeness check before finalizing a research report.
 */
export function auditEvidenceCoverage(args) {
  const coveredLayers = (Array.isArray(args.covered_layers) ? args.covered_layers : []).map(item => String(item).trim()).filter(Boolean);
  const rawPlanned = Array.isArray(args.planned_unmeasured_layers)
    ? args.planned_unmeasured_layers
    : (Array.isArray(args.untested_available_layers) ? args.untested_available_layers : []);
  const plannedUnmeasured = rawPlanned.map(item => String(item).trim()).filter(Boolean);
  const acquired = Array.isArray(args.acquired_experiments) ? args.acquired_experiments : [];
  const negativeIncluded = args.negative_or_null_findings_included !== false;

  const unsynthesized = acquired
    .filter(item => item && item.id && item.summarized_in_conclusions === false)
    .map(item => String(item.id).trim());

  const warnings = [];
  if (unsynthesized.length > 0) {
    warnings.push({
      code: 'UNSYNTHESIZED_DATASETS',
      severity: 'high',
      message: `已获取数据的实验 ${unsynthesized.join('、')} 尚未写入最终综合结论，建议补充定量结果或明确的阴性说明`,
    });
  }
  if (plannedUnmeasured.length > 0) {
    warnings.push({
      code: 'UNMEASURED_PLANNED_LAYERS',
      severity: 'medium',
      message: `研究证据链中仍有尚未开展的计划层面（${plannedUnmeasured.join('、')}），建议在条件允许时补齐或在局限性中说明`,
    });
  }
  if (!negativeIncluded) {
    warnings.push({
      code: 'MISSING_NEGATIVE_FINDINGS',
      severity: 'info',
      message: '建议同时汇总阴性、无显著差异及基线对照结果以保证结论均衡完整',
    });
  }

  let status = 'OK';
  if (warnings.some(item => item.severity === 'high')) status = 'ISSUE';
  else if (warnings.length > 0) status = 'REVIEW';

  return {
    mode: 'evidence_coverage',
    status,
    covered_layers: coveredLayers,
    planned_unmeasured_layers: plannedUnmeasured,
    unsynthesized_experiments: unsynthesized,
    warnings,
  };
}

function renderAuditText(result) {
  const lines = [`[research_decision_audit | ${result.mode}] status=${result.status}`];
  if (result.mode === 'parameter_selection') {
    lines.push(`proposed=${result.proposed_choice} | pareto_frontier=[${result.pareto_frontier.join(', ')}] | top_weighted=${result.top_primary_weighted} | top_primary=${result.top_primary_only}`);
    if (result.disqualified.length > 0) {
      lines.push(`disqualified=${result.disqualified.map(item => `${item.label}(${item.reason})`).join('; ')}`);
    }
    if (result.rankings.length > 0) {
      lines.push('rankings:');
      for (const item of result.rankings) {
        lines.push(`  - ${item.label}: weighted=${item.primary_weighted_score}, primary=${item.primary_only_score}, equal=${item.equal_weight_score}, pareto=${item.pareto_optimal}`);
      }
    }
    if (result.step_gains.length > 0) {
      lines.push('step_gains:');
      for (const step of result.step_gains) {
        const desc = step.metric_gain_ratios
          .map(r => r.target_distance != null ? `${r.metric}(dist=${r.target_distance})` : `${r.metric}=${r.ratio}x`)
          .join(', ');
        lines.push(`  - ${step.from} -> ${step.to}: ${desc}`);
      }
    }
    if (Array.isArray(result.plateau_profile) && result.plateau_profile.length > 0) {
      lines.push('plateau_profile:');
      for (const entry of result.plateau_profile) {
        const pts = entry.points.map(pt => `${pt.label}=${pt.value}(${Math.round(pt.fraction_of_best * 100)}%)`).join(', ');
        lines.push(`  - ${entry.metric} [${entry.direction}, best=${entry.best_value}]: ${pts}`);
      }
    }
    if (result.suggested_queries.length > 0) {
      lines.push('suggested_literature_queries:');
      for (const query of result.suggested_queries) lines.push(`  - ${query}`);
    }
  } else if (result.mode === 'evidence_coverage') {
    lines.push(`covered=${result.covered_layers.length} | planned_unmeasured=${result.planned_unmeasured_layers.length} | unsynthesized=${result.unsynthesized_experiments.length}`);
  } else {
    lines.push(`proposed_count=${result.proposed_count} | unknown=${result.unknown_items.length} | missing_controls=${result.missing_controls.length} | dropped_from_previous=${result.dropped_from_previous.length}`);
    if (result.missing_controls.length > 0) {
      lines.push('missing_controls:');
      for (const item of result.missing_controls) {
        lines.push(`  - ${item.material} (${item.reason}): ${item.detail}`);
      }
    }
    if (result.dropped_from_previous.length > 0) {
      lines.push('dropped_from_previous:');
      for (const item of result.dropped_from_previous) {
        lines.push(`  - ${item.material}: ${item.reason}`);
      }
    }
  }
  if (result.warnings.length > 0) {
    lines.push('notes:');
    for (const warning of result.warnings) {
      lines.push(`  - [${warning.severity}] ${warning.code}: ${warning.message}`);
    }
  }
  return lines.join('\n');
}

export const TOOL_DEFINITION = {
  name: 'research_decision_audit',
  description: 'Quantitative decision support for biomaterials research: Pareto frontier and weighting sensitivity analysis across measured parameter candidates (parameter_selection), experimental control and attribution review across study stages (stage_progression), and dataset-to-conclusion synthesis check (evidence_coverage).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['mode'],
    properties: {
      mode: {
        type: 'string',
        enum: ['parameter_selection', 'stage_progression', 'evidence_coverage'],
        description: 'parameter_selection for multi-objective candidate comparison; stage_progression for control and attribution checklist; evidence_coverage for dataset synthesis review.',
      },
      material_system: {type: 'string', description: 'Material or formulation system name.'},
      parameter_name: {type: 'string', description: 'Parameter under evaluation (e.g. concentration, mass ratio, dose, temperature).'},
      application: {type: 'string', description: 'Target biomedical application, default osteochondral repair.'},
      proposed_choice: {type: 'string', description: 'Candidate label currently proposed.'},
      literature_checked: {type: 'boolean', description: 'Whether peer-reviewed literature windows have already been reviewed for this trade-off.'},
      candidates: {
        type: 'array',
        description: 'Measured candidates for parameter_selection.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'metrics'],
          properties: {
            label: {type: 'string'},
            order_value: {type: 'number', description: 'Numeric coordinate along the gradient, if ordered.'},
            feasible: {type: 'boolean', description: 'False if candidate fails an experimental feasibility constraint.'},
            disqualify_reason: {type: 'string'},
            metrics: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'value', 'direction'],
                properties: {
                  name: {type: 'string'},
                  value: {type: 'number'},
                  direction: {type: 'string', enum: ['higher', 'lower', 'target_range']},
                  priority: {type: 'string', enum: ['primary', 'secondary']},
                  domain: {type: 'string', enum: ['physicochemical', 'biological', 'kinetics', 'process'], description: 'Optional evidence dimension of this metric.'},
                  target_min: {type: 'number', description: 'Lower bound of optimal engineering or physiological target window when direction="target_range".'},
                  target_max: {type: 'number', description: 'Upper bound of optimal engineering or physiological target window when direction="target_range".'},
                  target_value: {type: 'number', description: 'Point target value when direction="target_range" and an interval is not specified.'},
                },
              },
            },
          },
        },
      },
      stage_from: {type: 'string', description: 'Source study stage (for stage_progression).'},
      stage_to: {type: 'string', description: 'Target study stage (for stage_progression).'},
      all_materials: {type: 'array', items: {type: 'string'}, description: 'Full list of materials or study groups.'},
      proposed_advance: {type: 'array', items: {type: 'string'}, description: 'Groups planned for the next stage.'},
      target_constructs: {type: 'array', items: {type: 'string'}, description: 'Primary composite constructs used to verify component/carrier control retention.'},
      previous_stage_advance: {type: 'array', items: {type: 'string'}, description: 'Groups evaluated in the preceding stage.'},
      drop_reasons: {
        type: 'array',
        description: 'Experimental rationale for groups not carried forward.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['material', 'reason'],
          properties: {
            material: {type: 'string'},
            reason: {type: 'string'},
          },
        },
      },
      covered_layers: {type: 'array', items: {type: 'string'}, description: 'Study layers already characterized.'},
      planned_unmeasured_layers: {type: 'array', items: {type: 'string'}, description: 'Planned study layers not yet measured.'},
      untested_available_layers: {type: 'array', items: {type: 'string'}, description: 'Alias for planned_unmeasured_layers.'},
      acquired_experiments: {
        type: 'array',
        description: 'Measured datasets and whether each is synthesized in the final conclusions.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'summarized_in_conclusions'],
          properties: {
            id: {type: 'string'},
            layer: {type: 'string'},
            summarized_in_conclusions: {type: 'boolean'},
          },
        },
      },
      negative_or_null_findings_included: {type: 'boolean', description: 'Whether negative or non-significant findings are included.'},
    },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode', 'status', 'warnings'],
      properties: {
        mode: {type: 'string'},
        status: {type: 'string'},
        proposed_choice: {type: 'string'},
        pareto_frontier: {type: 'array', items: {type: 'string'}},
        top_primary_weighted: {oneOf: [{type: 'string'}, {type: 'null'}]},
        top_primary_only: {oneOf: [{type: 'string'}, {type: 'null'}]},
        has_tradeoff: {type: 'boolean'},
        evidence_domains: {type: 'array', items: {type: 'string'}},
        suggested_queries: {type: 'array', items: {type: 'string'}},
        disqualified: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['label', 'reason'],
            properties: {label: {type: 'string'}, reason: {type: 'string'}},
          },
        },
        rankings: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['label', 'pareto_optimal', 'primary_weighted_score', 'equal_weight_score', 'primary_only_score'],
            properties: {
              label: {type: 'string'},
              order_value: {oneOf: [{type: 'number'}, {type: 'null'}]},
              pareto_optimal: {type: 'boolean'},
              primary_weighted_score: {type: 'number'},
              equal_weight_score: {type: 'number'},
              primary_only_score: {type: 'number'},
            },
          },
        },
        step_gains: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['from', 'to', 'metric_gain_ratios'],
            properties: {
              from: {type: 'string'},
              to: {type: 'string'},
              metric_gain_ratios: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['metric'],
                  properties: {
                    metric: {type: 'string'},
                    ratio: {type: 'number'},
                    target_distance: {type: 'number'},
                  },
                },
              },
            },
          },
        },
        plateau_profile: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['metric', 'direction', 'best_value', 'points'],
            properties: {
              metric: {type: 'string'},
              direction: {type: 'string'},
              best_value: {type: 'number'},
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['label', 'value', 'fraction_of_best'],
                  properties: {
                    label: {type: 'string'},
                    value: {type: 'number'},
                    fraction_of_best: {type: 'number'},
                  },
                },
              },
            },
          },
        },
        stage_from: {type: 'string'},
        stage_to: {type: 'string'},
        proposed_count: {type: 'integer'},
        unknown_items: {type: 'array', items: {type: 'string'}},
        missing_controls: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['material', 'reason', 'detail'],
            properties: {
              material: {type: 'string'},
              reason: {type: 'string'},
              detail: {type: 'string'},
            },
          },
        },
        dropped_from_previous: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['material', 'reason'],
            properties: {material: {type: 'string'}, reason: {type: 'string'}},
          },
        },
        covered_layers: {type: 'array', items: {type: 'string'}},
        planned_unmeasured_layers: {type: 'array', items: {type: 'string'}},
        unsynthesized_experiments: {type: 'array', items: {type: 'string'}},
        warnings: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['code', 'severity', 'message'],
            properties: {
              code: {type: 'string'},
              severity: {type: 'string'},
              message: {type: 'string'},
            },
          },
        },
      },
    },
    render(_args, value) {
      return [{type: 'text', text: renderAuditText(value)}];
    },
  },
  isConcurrencySafe() {
    return true;
  },
  presentCall(args) {
    return {
      card: 'generic',
      title: args.mode === 'stage_progression'
        ? '核查阶段推进实验对照清单'
        : args.mode === 'evidence_coverage' ? '核查证据链与结论汇总覆盖' : '多目标参数权衡分析',
      kind: 'other',
      rawInput: args,
    };
  },
  async execute(args) {
    if (args.mode === 'stage_progression') return auditStageProgression(args);
    if (args.mode === 'evidence_coverage') return auditEvidenceCoverage(args);
    return auditParameterSelection(args);
  },
};

export function apply(ctx) {
  ctx.tools.register(TOOL_DEFINITION);
}
