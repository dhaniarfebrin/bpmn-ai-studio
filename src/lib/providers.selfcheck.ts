import assert from 'node:assert/strict';
import { getAdapter, getProviderList } from './providers';
import { fallbackModels } from './providerModels';
import { pickDefaultModel } from './modelCatalog';
import { buildModelInstance } from './providers/buildModelInstance';

function pass(label: string) {
  console.log(`PASS ${label}`);
}

const deepseek = getAdapter('deepseek');
assert.equal(deepseek.id, 'deepseek', 'deepseek adapter id');
assert.equal(deepseek.name, 'DeepSeek', 'deepseek adapter name');
assert.equal(deepseek.defaultModel, 'deepseek-flash', 'deepseek default model');
assert.equal(deepseek.maxOutputTokens, 8192, 'deepseek max output tokens');
pass('deepseek adapter');

assert.ok(
  getProviderList().some(p => p.id === 'deepseek'),
  'provider list includes deepseek',
);
pass('provider list');

assert.deepEqual(
  fallbackModels.deepseek.map(m => m.id),
  ['deepseek-flash', 'deepseek-v4-pro'],
  'deepseek fallback models',
);
pass('deepseek fallback models');

for (const id of ['openai', 'anthropic', 'gemini', 'deepseek'] as const) {
  assert.equal(
    pickDefaultModel(id, fallbackModels[id]),
    getAdapter(id).defaultModel,
    `${id} fallback list defaults to the adapter default`,
  );
}
pass('fallback defaults match adapter defaults');

const deepseekModel = await buildModelInstance('deepseek', 'test-key', 'deepseek-flash');
assert.ok(deepseekModel, 'deepseek model builds without a base URL');
pass('deepseek model builds without a base URL');

await assert.rejects(
  buildModelInstance('router', 'test-key', 'm'),
  /Base URL/,
  'router without a base URL throws',
);
pass('router without a base URL throws');

const routerModel = await buildModelInstance('router', 'test-key', 'm', 'https://x/v1');
assert.ok(routerModel, 'router with a base URL builds');
pass('router with a base URL builds');

// The deepseek builder must use the chat-completions model, not the responses API.
const providerTag = 'provider' in deepseekModel ? deepseekModel.provider : undefined;
assert.equal(typeof providerTag, 'string', 'deepseek model exposes provider tag');
assert.ok(providerTag.endsWith('.chat'), `deepseek model should be chat-completions, got ${providerTag}`);
assert.ok(!providerTag.includes('responses'), 'deepseek model must not use the responses API');
pass('deepseek uses chat completions');

console.log('providers selfcheck PASS');
