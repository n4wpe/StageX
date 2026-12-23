import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeProjectedBombDamage, resolveMapC4Radius } from './bombDamageCalc';

describe('bombDamageCalc', () => {
  it('resolves map-specific CS2 C4 blast radii', () => {
    assert.equal(resolveMapC4Radius('de_mirage'), 650);
    assert.equal(resolveMapC4Radius('Nuke'), 650);
    assert.equal(resolveMapC4Radius('de_inferno'), 500);
    assert.equal(resolveMapC4Radius('de_dust2'), 500);
    assert.equal(resolveMapC4Radius(undefined), 500);
  });

  it('projects lethal damage when standing close to C4', () => {
    const res = computeProjectedBombDamage({
      playerHp: 100,
      playerArmor: 100,
      isAlive: true,
      playerPosition: { x: 100, y: 0, z: 0 },
      bombPosition: { x: 0, y: 0, z: 0 },
      mapName: 'de_mirage',
    });

    assert.equal(res.isLethal, true);
    assert.equal(res.projectedHpLoss, 100);
    assert.equal(res.remainingHp, 0);
    assert.equal(res.lossPercentOfBar, 100);
    assert.equal(res.remainingPercentOfBar, 0);
    assert.ok(res.shockwaveDelayMs >= 0 && res.shockwaveDelayMs < 60);
  });

  it('applies Kevlar 50% armor mitigation for partial mid-range blast damage', () => {
    const unarmored = computeProjectedBombDamage({
      playerHp: 100,
      playerArmor: 0,
      isAlive: true,
      playerPosition: { x: 1200, y: 0, z: 0 },
      bombPosition: { x: 0, y: 0, z: 0 },
      mapName: 'de_inferno',
    });
    const armored = computeProjectedBombDamage({
      playerHp: 100,
      playerArmor: 100,
      isAlive: true,
      playerPosition: { x: 1200, y: 0, z: 0 },
      bombPosition: { x: 0, y: 0, z: 0 },
      mapName: 'de_inferno',
    });

    assert.ok(unarmored.projectedHpLoss > 0);
    assert.ok(armored.projectedHpLoss > 0);
    assert.ok(armored.projectedHpLoss < unarmored.projectedHpLoss);
    assert.equal(armored.isLethal, false);
    assert.equal(armored.projectedHpLoss + armored.remainingHp, 100);
    assert.ok(armored.shockwaveDelayMs > 100);
  });

  it('returns zero loss outside max blast range and for dead players', () => {
    const safe = computeProjectedBombDamage({
      playerHp: 100,
      playerArmor: 100,
      isAlive: true,
      playerPosition: { x: 3000, y: 0, z: 0 },
      bombPosition: { x: 0, y: 0, z: 0 },
      mapName: 'de_inferno',
    });
    assert.equal(safe.projectedHpLoss, 0);
    assert.equal(safe.lossPercentOfBar, 0);
    assert.equal(safe.remainingPercentOfBar, 100);
    assert.equal(safe.isLethal, false);

    const dead = computeProjectedBombDamage({
      playerHp: 0,
      playerArmor: 0,
      isAlive: false,
      playerPosition: { x: 10, y: 0, z: 0 },
      bombPosition: { x: 0, y: 0, z: 0 },
      mapName: 'de_mirage',
    });
    assert.equal(dead.projectedHpLoss, 0);
    assert.equal(dead.isLethal, false);
  });
});
