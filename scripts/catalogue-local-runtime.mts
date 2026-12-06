import { mkdir } from 'node:fs/promises';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import { AppError } from '../backend/src/errors.js';
import type { Execute, Execution } from '../backend/src/modules/practice/judge.js';
import type { PracticeLanguage } from '../backend/src/modules/practice/contracts.js';

const images = {
  native: process.env.PISTON_IMAGE ?? 'ghcr.io/engineer-man/piston:latest',
  java: process.env.TEMURIN_IMAGE ?? 'eclipse-temurin:17-jdk',
};
/** A mutable tag makes a release-evidence run non-reproducible; fail when the runner starts. */
function requirePinnedImages() {
  for (const [name, image] of Object.entries(images)) {
    const variable = name === 'java' ? 'TEMURIN_IMAGE' : 'PISTON_IMAGE';
    const allowLatest = name === 'java' ? process.env.TEMURIN_ALLOW_LATEST : process.env.PISTON_ALLOW_LATEST;
    if (!image.includes('@sha256:') && image.endsWith(':latest') && !allowLatest) {
      throw new Error('Pin ' + variable + ' to a version or digest (a bare :latest tag is not reproducible).');
    }
  }
}
const compileMarker = '__CODECLUB_COMPILE_ERROR__\n';
const isolationLimits = ['--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,exec,size=128m',
  '--memory', '512m', '--cpus', '1', '--pids-limit', '128', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'];
const docker = (args: string[], input?: string, timeout = 30_000) => spawnSync('docker', args, {
  input, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 1024 * 1024,
});
const text = (value: string | Buffer | null | undefined) => String(value ?? '').slice(0, 24_000);
function required(result: SpawnSyncReturns<string>, action: string) {
  if (result.error || result.status !== 0) throw new Error(action + ': ' + text(result.stderr || result.error?.message || result.stdout));
  return result.stdout.trim();
}

/** Original local-fixture runner. Every submitted program executes in a fresh,
 * network-disabled, read-only container. TypeScript is only transpiled on the host. */
export async function createLocalRuntime(directory: string) {
  requirePinnedImages();
  await mkdir(directory, { recursive: true });
  const imageDigests = Object.fromEntries(Object.entries(images).map(([name, image]) => [name,
    required(docker(['image', 'inspect', image, '--format', '{{.Id}}']), 'Local fixture image unavailable; run docker pull ' + image),
  ]));
  for (const [name, image] of Object.entries(images)) {
    const probe = name === 'java' ? 'command -v timeout && java -version && javac -version'
      : 'command -v timeout && command -v node && command -v python3 && command -v gcc && command -v g++';
    required(docker(['run', '--rm', ...isolationLimits, '--entrypoint', 'sh', image, '-c', probe]),
      'Local fixture toolchain preflight failed for ' + image);
  }
  const isolation = Object.fromEntries((['javascript', 'typescript', 'python', 'java', 'c', 'cpp'] as const).map((language) => [language, {
    image: language === 'java' ? images.java : images.native,
    imageDigest: language === 'java' ? imageDigests.java : imageDigests.native,
    network: 'none', rootFilesystem: 'read-only', workspace: 'ephemeral tmpfs',
    memoryMiB: 512, cpus: 1, pids: 128, capabilities: 'none', noNewPrivileges: true,
  }]));
  const running = new Set<string>();
  let closed = false;
  const execute: Execute = async (source, language = 'javascript') => {
    if (closed) throw new AppError(503, 'JUDGE_UNAVAILABLE', 'Local fixture runtime is closed.');
    let script = source;
    if (language === 'typescript') {
      const result = ts.transpileModule(source, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
      const errors = result.diagnostics?.filter(({ category }) => category === ts.DiagnosticCategory.Error) ?? [];
      if (errors.length) return { status: 6, stdout: '', stderr: '', compileOutput: errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'), time: null, memory: null };
      script = result.outputText;
    }
    const compile = 'compile() { "$@" >/tmp/compile-errors 2>&1; result=$?; if [ "$result" -eq 124 ]; then exit 87; fi; if [ "$result" -ne 0 ]; then printf "' + compileMarker.replace('\n', '\\n') + '" >&2; cat /tmp/compile-errors >&2; exit 86; fi; cat /tmp/compile-errors >&2; }; ';
    const commands: Record<PracticeLanguage, string> = {
      javascript: 'cat >/tmp/main.js && timeout 8s node /tmp/main.js',
      typescript: 'cat >/tmp/main.js && timeout 8s node /tmp/main.js',
      python: 'cat >/tmp/main.py && timeout 8s python3 -I -S /tmp/main.py',
      c: 'cat >/tmp/main.c && ' + compile + 'compile timeout 15s gcc -O2 /tmp/main.c -o /tmp/program; timeout 8s /tmp/program',
      cpp: 'cat >/tmp/main.cpp && ' + compile + 'compile timeout 15s g++ -std=c++17 -O2 /tmp/main.cpp -o /tmp/program; timeout 8s /tmp/program',
      java: 'cat >/tmp/Main.java && ' + compile + 'compile timeout 15s javac -J-XX:ActiveProcessorCount=1 -J-XX:+UseSerialGC -d /tmp /tmp/Main.java; timeout 8s java -XX:ActiveProcessorCount=1 -XX:+UseSerialGC -Xmx192m -XX:CompressedClassSpaceSize=64m -cp /tmp Main',
    };
    const container = 'codeclub-fixture-' + randomUUID();
    running.add(container);
    let result: SpawnSyncReturns<string> | undefined;
    try {
      result = docker(['run', '--rm', '-i', '--name', container, ...isolationLimits, '--entrypoint', 'sh',
        language === 'java' ? images.java : images.native, '-c', commands[language]], script);
      if (!result) throw new AppError(503, 'JUDGE_UNAVAILABLE', 'Local fixture execution did not start.');
      if (result.error || result.signal) {
        // A spawn timeout (container start + compile + run overran) or maxBuffer overflow means the
        // harness failed, not that the submitted program was slow or crashed.
        throw new AppError(503, 'JUDGE_UNAVAILABLE',
          'Local fixture execution did not complete: ' + text(result.stderr || result.error?.message || result.signal));
      }
      if (result.status === 125 || result.status === 126 || result.status === 127) {
        throw new AppError(503, 'JUDGE_UNAVAILABLE', 'Local container/toolchain failed: ' + text(result.stderr));
      }
      const stderr = text(result.stderr);
      const compilationFailed = result.status === 86 && stderr.startsWith(compileMarker);
      const verdict: Execution = {
        status: compilationFailed ? 6 : result.status === 87 || result.status === 124 ? 5 : result.status === 0 ? 3 : 11,
        stdout: text(result.stdout), stderr: compilationFailed ? '' : stderr,
        compileOutput: compilationFailed ? stderr.slice(compileMarker.length) : '', time: null, memory: null,
      };
      return verdict;
    } finally {
      // --rm removes the container after a normal run; only clean up after a killed client.
      if (result?.error || result?.signal) docker(['rm', '-f', container], undefined, 10_000);
      running.delete(container);
    }
  };
  return { execute, imageDigest: imageDigests.native, imageDigests, isolation,
    async close() {
      closed = true;
      for (const container of running) required(docker(['rm', '-f', container]), 'Could not remove local fixture container');
      running.clear();
    },
  };
}
