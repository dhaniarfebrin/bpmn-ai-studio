import { describe, expect, it } from 'vitest';
import { decisionSignals } from './decisionSignals';

describe('decisionSignals', () => {
  it.each([
    ['DMN', 'add a DMN for the loan check'],
    ['decision table', 'Create a decision table for shipping'],
    ['tabel keputusan', 'buat tabel keputusan diskon'],
    ['hit policy', 'set the hit policy to collect'],
    ['FEEL in capitals', 'write the FEEL expression'],
  ])('a DMN word alone is a hit: %s', (_name, prompt) => {
    const signals = decisionSignals(prompt);
    expect(signals.dmnTerm).toBe(true);
    expect(signals.hit).toBe(true);
  });

  it('does not take the verb "feel" for FEEL', () => {
    expect(decisionSignals('I feel the process is too long').hit).toBe(false);
  });

  it('counts bands: operators, words, ranges, percent and currency', () => {
    expect(decisionSignals('< 600 reject, >= 700 approve').bands).toBe(2);
    expect(decisionSignals('lebih dari 5 juta').bands).toBe(1);
    expect(decisionSignals('antara 10 dan 20').bands).toBe(1);
    expect(decisionSignals('discount of 15%').bands).toBe(1);
    expect(decisionSignals('limit Rp 5000000').bands).toBeGreaterThanOrEqual(1);
    expect(decisionSignals('over $500').bands).toBeGreaterThanOrEqual(1);
  });

  it('three bands are a hit without any word', () => {
    expect(decisionSignals('under 10 pay 1, under 20 pay 2, over 20 pay 3').hit).toBe(true);
  });

  it('two if-then clauses are a hit, one is not', () => {
    expect(decisionSignals('if gold then 20% off, if silver then 10% off').ifThen).toBe(2);
    expect(decisionSignals('jika A maka B, jika C maka D').hit).toBe(true);
    expect(decisionSignals('jika disetujui maka kirim barang').hit).toBe(false);
  });

  it('a rule word counts only with a band, an if-then or two more rule words', () => {
    expect(decisionSignals('check the company policy').hit).toBe(false);
    expect(decisionSignals('kategori tiket').hit).toBe(false);
    expect(decisionSignals('the policy: over 5000 needs the CFO').hit).toBe(true);
    expect(decisionSignals('rules, criteria and policy for the vendor').hit).toBe(true);
  });

  it('a plain diagram prompt has no signal', () => {
    for (const prompt of [
      'Create a leave request process with approval by the manager',
      'add a task called Notify customer',
      'move the payment task to the Finance lane',
      'ganti nama langkah Review menjadi Periksa',
    ]) {
      expect(decisionSignals(prompt)).toEqual({ dmnTerm: false, ruleWords: 0, bands: 0, ifThen: 0, hit: false });
    }
  });
});
