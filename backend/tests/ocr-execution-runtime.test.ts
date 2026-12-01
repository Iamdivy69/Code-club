import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalRuntime } from '../../scripts/catalogue-local-runtime.mts';

// Opt in only when both documented Docker images are available locally.
describe.skipIf(process.env.CODECLUB_LOCAL_RUNTIME_TEST !== 'true')('OCR fully isolated local runtime', () => {
  let runtime: Awaited<ReturnType<typeof createLocalRuntime>>;
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'codeclub-runtime-test-'));
    runtime = await createLocalRuntime(directory);
  }, 60_000);
  afterAll(async () => {
    await runtime?.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  it('executes all six languages using the reported isolation and images', async () => {
    const programs = {
      javascript: 'console.log(42)', typescript: 'const n: number = 42; console.log(n)', python: 'print(42)',
      c: '#include <stdio.h>\nint main(void) { printf("42\\n"); return 0; }',
      cpp: '#include <iostream>\nint main() { std::cout << 42 << "\\n"; }',
      java: 'public class Main { public static void main(String[] args) { System.out.println(42); } }',
    } as const;
    for (const [language, program] of Object.entries(programs)) {
      const result = await runtime.execute(program, language as keyof typeof programs);
      expect(result, language).toMatchObject({ status: 3 });
      expect(result.stdout.trim(), language).toBe('42');
      expect(runtime.isolation[language]).toMatchObject({ network: 'none', rootFilesystem: 'read-only', workspace: 'ephemeral tmpfs' });
    }
  }, 90_000);
  it('preserves compiler errors and partial runtime output', async () => {
    const compilation = await runtime.execute('int main( {', 'c');
    expect(compilation.status).toBe(6);
    expect(compilation.compileOutput).toMatch(/error/i);
    const execution = await runtime.execute('print("before", flush=True)\nraise RuntimeError("fixture details")', 'python');
    expect(execution.status).toBe(11);
    expect(execution.stdout).toContain('before');
    expect(execution.stderr).toContain('fixture details');
  }, 40_000);
  it('denies root filesystem writes and times out unbounded programs', async () => {
    const filesystem = await runtime.execute('try { require("fs").writeFileSync("/codeclub-escape", "bad"); console.log("writable"); } catch (error) { console.log(error.code); }', 'javascript');
    expect(filesystem.status).toBe(3);
    expect(filesystem.stdout.trim()).toBe('EROFS');
    const timeout = await runtime.execute('while(true) {}', 'javascript');
    expect(timeout.status).toBe(5);
  }, 40_000);
});
