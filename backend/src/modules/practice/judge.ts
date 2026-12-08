import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { AppError } from '../../errors.js';
import type { PracticeLanguage } from './contracts.js';
import { boundedExecutionQueue, type ExecutionPriority, type Schedule } from './execution-queue.js';
import { languages } from './languages.js';

export const judgeMemoryLimitKb = 256_000;

const responseSchema = z.object({
  status: z.object({ id: z.number().int().min(1), description: z.string().nullish() }),
  exit_signal: z.number().int().nullish(),
  message: z.string().nullish(),
  stdout: z.string().nullish(),
  stderr: z.string().nullish(),
  compile_output: z.string().nullish(),
  time: z.union([z.number(), z.string()]).nullish(),
  memory: z.number().int().nonnegative().nullish(),
});
const ticketSchema = z.object({ token: z.uuid() });
const errorSchema = z.object({ error: z.string() });
const pollFields = 'status,stdout,stderr,compile_output,time,memory,exit_signal,message';

export type Execution = {
  status: number; stdout: string; stderr: string; compileOutput: string;
  time: number | null; memory: number | null;
  exitSignal?: number;
  memoryLimitExceeded?: boolean;
  outputLimitExceeded?: boolean;
};
export type Execute = (source: string, language?: PracticeLanguage, stdin?: string, priority?: ExecutionPriority) => Promise<Execution>;

function unavailable() {
  return new AppError(503, 'JUDGE_UNAVAILABLE', 'The code runner is unavailable. Your draft is still in the editor.');
}

function decoded(data: z.infer<typeof responseSchema>): Execution {
  const time = data.time == null ? NaN : Number(data.time);
  const text = (value?: string | null) => Buffer.from(value ?? '', 'base64').toString('utf8');
  const rawMessage = data.message ?? '';
  const message = text(rawMessage);
  const explicitMemoryLimit = /^(?:memory limit exceeded|out of memory)(?:\b.*)?$/i;
  const explicitOutputLimit = /^output limit exceeded$/i;
  return {
    status: data.status.id,
    ...(data.exit_signal != null && { exitSignal: data.exit_signal }),
    ...([data.status.description, rawMessage, message].some((value) => value && explicitMemoryLimit.test(value.trim())) && { memoryLimitExceeded: true }),
    ...([rawMessage, message].some((value) => value && explicitOutputLimit.test(value.trim())) && { outputLimitExceeded: true }),
    stdout: text(data.stdout),
    stderr: text(data.stderr),
    compileOutput: text(data.compile_output),
    time: Number.isFinite(time) && time >= 0 && time < 3600 ? time : null,
    memory: data.memory != null && data.memory <= 2_147_483_647 ? data.memory : null,
  };
}

export function judge0(endpoint?: string, key?: string, options: { schedule?: Schedule; rapidApiKey?: string; timeoutMs?: number } = {}): Execute {
  if (!endpoint) return async () => { throw unavailable(); };
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/+$/, '') || '/submissions';
  url.searchParams.set('base64_encoded', 'true');
  if (url.searchParams.get('wait') !== 'false') url.searchParams.set('wait', 'true');
  const headers: Record<string, string> = key ? { 'X-Auth-Token': key } : {};
  if (options.rapidApiKey) {
    headers['X-RapidAPI-Key'] = options.rapidApiKey;
    headers['X-RapidAPI-Host'] = url.hostname;
  }
  const schedule = options.schedule ?? boundedExecutionQueue();

  return (source, language = 'javascript', stdin = '', priority) => schedule(async (lease) => {
    const signal = AbortSignal.any([lease, AbortSignal.timeout(options.timeoutMs ?? 20_000)]);
    const cpuTime = Math.min(15, 2 * languages[language].timeFactor);
    const body = JSON.stringify({
      source_code: Buffer.from(source, 'utf8').toString('base64'),
      language_id: languages[language].judgeId,
      stdin: Buffer.from(stdin, 'utf8').toString('base64'),
      cpu_time_limit: cpuTime,
      wall_time_limit: Math.min(30, 2.5 * cpuTime),
      memory_limit: judgeMemoryLimitKb,
      max_processes_and_or_threads: 60,
      max_file_size: 1024,
    });
    async function submit(target: URL) {
      // A judge that is shedding load answers 429; wait as it asks (bounded) and retry until the
      // overall timeout, instead of reporting the runner as unavailable.
      for (;;) {
        const response = await fetch(target, {
          method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json', ...headers }, body,
        });
        if (response.status === 429) {
          await response.body?.cancel();
          const seconds = Number(response.headers.get('retry-after'));
          // A zero/negative or tiny Retry-After must not become a tight loop, and jitter keeps
          // many waiters from retrying in lockstep.
          const wait = Math.min(Math.max(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000, 500), 10_000);
          await delay(wait + Math.floor(Math.random() * 250), undefined, { signal });
          continue;
        }
        const data: unknown = await response.json().catch(() => null);
        return { status: response.status, ok: response.ok, data };
      }
    }
    try {
      let submitted = await submit(url);
      const providerError = errorSchema.safeParse(submitted.data);
      if (url.searchParams.get('wait') === 'true' && submitted.status === 400 &&
        providerError.success && providerError.data.error.trim().toLowerCase() === 'wait not allowed') {
        const asyncUrl = new URL(url);
        asyncUrl.searchParams.set('wait', 'false');
        submitted = await submit(asyncUrl);
      }
      if (!submitted.ok) throw unavailable();
      const synchronous = responseSchema.safeParse(submitted.data);
      if (synchronous.success && synchronous.data.status.id >= 3) return decoded(synchronous.data);

      const ticket = ticketSchema.safeParse(submitted.data);
      if (!ticket.success) throw unavailable();
      const resultUrl = new URL(url);
      resultUrl.pathname += '/' + ticket.data.token;
      resultUrl.searchParams.delete('wait');
      resultUrl.searchParams.set('fields', pollFields);

      let interval = 250;
      while (!signal.aborted) {
        await delay(interval, undefined, { signal });
        interval = Math.min(interval + 150, 1000);
        const response = await fetch(resultUrl, { headers, redirect: 'error', signal });
        if (response.status === 429 || response.status >= 500) {
          await response.body?.cancel();
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          throw unavailable();
        }
        const result = responseSchema.safeParse(await response.json());
        if (!result.success) throw unavailable();
        if (result.data.status.id >= 3) return decoded(result.data);
      }
    } catch {
      lease.throwIfAborted();
      throw unavailable();
    }
    lease.throwIfAborted();
    throw unavailable();
  }, priority);
}
