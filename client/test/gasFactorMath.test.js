import test from 'node:test';
import assert from 'node:assert/strict';
import { factorFromGasComponents } from '../src/gasFactorMath.js';

test('gas factor totals normalize mass units and apply each GWP', () => {
  const factor = factorFromGasComponents([
    { value: 2, massUnit: 'kg', gwp: 1 },
    { value: 250, massUnit: 'g', gwp: 27 },
    { value: 0.001, massUnit: 't', gwp: 273 }
  ]);
  assert.equal(factor, 281.75);
});

test('gas factor helper rejects invalid quantities, GWPs, and units', () => {
  assert.throws(() => factorFromGasComponents([{ value: -1, massUnit: 'kg', gwp: 1 }]), TypeError);
  assert.throws(() => factorFromGasComponents([{ value: 1, massUnit: 'kg', gwp: 0 }]), TypeError);
  assert.throws(() => factorFromGasComponents([{ value: 1, massUnit: 'lb', gwp: 1 }]), TypeError);
});
