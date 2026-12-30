/**
 * Publish domain-specific delegation guidance into the main agent's prompt.
 * Native delegation tools and specialist presets are generated at pack time.
 */
export const name = 'bone-capability-toolkit';
export const inject = ['boneCapabilityResources', 'systemPrompt'];
export function apply(ctx) {
  const lines = ctx.boneCapabilityResources.specialists.map(specialist => specialist.guidance.trim());
  const text = `# 专业助手分工（委派 description 用“<角色名>：具体任务”）\n${lines.join('\n')}`;
  ctx.effect(() => ctx.systemPrompt.section({name: 'bone-specialists', order: 1200, text}), 'bone-specialists');
}
