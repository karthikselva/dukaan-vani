import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayName, hasNonLatin, rank, score, tokens } from './match.ts';

const items = [
  { name: 'Toned Milk', brand: 'Nandini', variant: '500 ml', category: 'Dairy', aliases: ['doodh', 'haalu', 'milk packet'] },
  { name: 'Toned Milk', brand: 'Nandini', variant: '1 L', category: 'Dairy', aliases: ['doodh', 'haalu'] },
  { name: 'Parle-G Biscuits', brand: 'Parle', variant: '250 g', category: 'Snacks', aliases: ['parle g', 'glucose biscuit'] },
  { name: 'Marie Gold', brand: 'Britannia', variant: '250 g', category: 'Snacks', aliases: ['marie biscuit'] },
  { name: 'Sona Masoori Rice', brand: 'India Gate', variant: '5 kg', category: 'Staples', aliases: ['chawal', 'akki'] },
];

test('tokens splits units and drops plurals', () => {
  assert.deepEqual(tokens('2 Packets of 500ml Milk!'), ['2', 'packet', 'of', '500', 'ml', 'milk']);
});

test('alias in another language finds the product', () => {
  const r = rank('haalu', items);
  assert.equal(r.length, 2);
  assert.ok(r.every((x) => x.item.name === 'Toned Milk'));
});

test('size narrows variants', () => {
  const r = rank('nandini milk 500 ml', items);
  assert.equal(r[0].item.variant, '500 ml');
});

test('small typos still match', () => {
  assert.ok(score('nandni milk', items[0]) >= 0.5);
  assert.equal(rank('britania marie', items)[0].item.name, 'Marie Gold');
});

test('size alone matches nothing', () => {
  assert.equal(rank('250 g', items).length, 0);
});

test('unrelated words match nothing', () => {
  assert.equal(rank('toothpaste', items).length, 0);
});

test('displayName avoids repeating the brand', () => {
  assert.equal(displayName(items[0]), 'Nandini Toned Milk 500 ml');
  assert.equal(displayName(items[2]), 'Parle-G Biscuits 250 g');
});

test('hasNonLatin spots other scripts, not romanised words', () => {
  assert.equal(hasNonLatin('கோதுமை மாவு'), true);
  assert.equal(hasNonLatin('ಹಾಲು 500 ml'), true);
  assert.equal(hasNonLatin('godumai maavu'), false);
  assert.equal(hasNonLatin('Parle-G 250g, ₹25'), false);
});
