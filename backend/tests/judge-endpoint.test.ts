import { describe, expect, it } from 'vitest';
import { validJudgeEndpoint } from '../src/execution.js';

describe('validJudgeEndpoint', () => {
  it('blocks private-network HTTP unless the flag is set', () => {
    expect(validJudgeEndpoint('http://10.0.0.5:2358', 'production')).toBe(false);
    expect(validJudgeEndpoint('http://10.0.0.5:2358', 'production', true)).toBe(true);
  });
  it('still rejects a public HTTP endpoint with the flag set', () => {
    expect(validJudgeEndpoint('http://8.8.8.8', 'production', true)).toBe(false);
  });
  it('accepts an HTTPS judge host', () => {
    expect(validJudgeEndpoint('https://judge.example.com', 'production')).toBe(true);
  });
  it('accepts a loopback HTTP endpoint', () => {
    expect(validJudgeEndpoint('http://127.0.0.1:2358', 'production')).toBe(true);
  });
  it('rejects credentials in the URL', () => {
    expect(validJudgeEndpoint('http://user:pw@10.0.0.5', 'production', true)).toBe(false);
  });
  it('rejects a 172 address outside the private range', () => {
    expect(validJudgeEndpoint('http://172.32.0.1', 'production', true)).toBe(false);
  });
});
