import { describe, expect, it } from 'vitest';
import { SERVICE_NAME } from '../src/index.js';

describe('workspace wiring', () => {
  it('exposes the package name', () => {
    expect(SERVICE_NAME).toBe('naitowocchi');
  });
});
