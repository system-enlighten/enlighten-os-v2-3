import assert from 'node:assert/strict';
import test from 'node:test';
import {buildTechnicalFitting} from '../server/technical-fitting-rules.js';
import {productMinimumCri, productPower} from '../src/spec-sheet.mjs';
import {normalizeSpecMeasurements, specMeasurement} from '../src/spec-sheet-validation.mjs';

function save(specs) {
  return buildTechnicalFitting({
    id: 'fitting', fittingType: 'D1',
    products: [{id: 'product-1', brand: 'Manufacturer', model: 'Model', specs}],
  }).products[0].specs;
}

test('manual and catalogue power values agree with the saved spec sheet', () => {
  for (const specs of [
    {power: '20W'},
    {power: '11', specSheet: {energy: '20 W'}},
    {power: '20', specSheet: {energy: ''}},
  ]) {
    const saved = save(normalizeSpecMeasurements(specs));
    assert.equal(saved.power, '20');
    assert.match(productPower(saved), /^20 ?W$/);
  }
  for (const text of ['20 W/m', '15–20 W']) {
    const saved = save({power: text});
    assert.equal(saved.power, '');
    assert.equal(productPower(saved), text);
  }
});

test('qualified CRI retains its qualifier and optional measurements can be blank', () => {
  const specs = save({cri: '>90', power: '', life: ''});
  assert.equal(specs.cri, '');
  assert.equal(productMinimumCri(specs), '>90');
  assert.equal(specs.power, '');
  assert.equal(specs.life, '');
  assert.equal(save({specSheet: {minimumCri: '92'}}).cri, '92');
  assert.throws(() => save({cri: '>100'}), /Enter a CRI from 0 to 100/);
});

test('other numeric rows accept common formats and give specific correction messages', () => {
  const specs = save({
    flux: '750 lm', size: 'Ø113mm', recess: '124 mm', height: '50 mm',
    life: '50,000 h', warranty: '5 years', price: '2,500.50', maintenance: '80%',
  });
  for (const [key, value] of Object.entries({
    flux: '750', size: '113', recess: '124', height: '50',
    life: '50000', warranty: '5', price: '2500.5', maintenance: '0.8',
  })) assert.equal(specs[key], value);
  assert.match(specMeasurement('life', 'soon').error, /rated life in hours/i);
  assert.throws(() => save({power: '20 volts'}), /Enter power in W or W\/m/);
  assert.throws(() => save({price: 'TBD'}), /Enter project price as a number/);
});
