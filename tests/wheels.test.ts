import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HALF, archEdge, blurAt, wheelParts } from '../src/render/wheels';

describe('wheels', () => {
  const R = 0.34, parts = wheelParts(R, { spokes: 7, color: 0x6a5642, open: 0.68 });
  const reach = (g: THREE.BufferGeometry, a: number) => { const p = g.attributes.position; let r = 0; for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i); if (Math.abs(Math.atan2(Math.sin(Math.atan2(y, z) - a), Math.cos(Math.atan2(y, z) - a))) < 0.08) r = Math.max(r, Math.hypot(y, z)); } return r; };
  it('are round and turn about their own middle, so they cannot wobble', () => { for (let a = 0; a < 6.28; a += 0.5) { expect(reach(parts.tire, a)).toBeCloseTo(R, 3); expect(reach(parts.blur, a)).toBeCloseTo(R * 0.69, 3); } });
  it('stand straight: the face is flat and nothing sticks out past it', () => { for (const g of Object.values(parts)) { g.computeBoundingBox(); expect(g.boundingBox!.max.x).toBeLessThanOrEqual(HALF + 1e-6); } });
  it('sit level with the widest part of the arch above them, not the sill below', () => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0.96, R + 0.38, 1.2, -0.95, R + 0.3, 1.4, 1.1, 0.1, 1.2, 1.2, R + 0.38, 3], 3)); expect(archEdge(g, 1.2, R)).toBeCloseTo(0.96); });
  it('show spokes at a walk and a blur at speed, forwards or backwards', () => { expect(blurAt(0)).toBe(0); expect(blurAt(10)).toBe(0); expect(blurAt(40)).toBe(1); expect(blurAt(-40)).toBe(1); expect(blurAt(18)).toBeGreaterThan(0.1); expect(blurAt(18)).toBeLessThan(0.9); });
});
