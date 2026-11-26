export function practiceState(stored, scenarios) {
  const state = typeof stored === 'string' ? { sentence:stored, scenario:0 } : structuredClone(stored || {});
  state.scenario = Math.max(0,Math.min(Number(state.scenario) || 0,scenarios.length - 1));
  state.sentences ??= {};
  state.feedbackByScenario ??= {};
  const type = scenarios[state.scenario]?.type;
  if (type && typeof state.sentence === 'string' && state.sentences[type] === undefined) state.sentences[type] = state.sentence;
  delete state.sentence;
  return state;
}

export function filledScenarios(state, scenarios) {
  return scenarios.flatMap(scenario => {
    const sentence = String(state.sentences[scenario.type] || '').trim();
    return sentence ? [{ ...scenario, sentence }] : [];
  });
}
