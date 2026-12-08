import { afterEach, describe, expect, it, vi } from 'vitest';
import { judge0 } from '../src/modules/practice/judge.js';
import { buildDriver } from '../src/modules/practice/drivers.js';
import { languages } from '../src/modules/practice/languages.js';
import { evaluate, executionVerdict, outputsMatch, publicDiagnostic } from '../src/modules/practice/evaluation.js';

afterEach(() => vi.unstubAllGlobals());

describe('Judge0 contract', () => {
  it('uses the Code Club runtime and limits and decodes a base64 response', async () => {
    const fetchMock = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>().mockResolvedValue(new Response(JSON.stringify({
      status: { id: 3 }, stdout: Buffer.from('2\n').toString('base64'), time: '0.013', memory: 1240,
    })));
    vi.stubGlobal('fetch', fetchMock);
    const source = 'console.log("ñ")';
    expect(await judge0('http://127.0.0.1:2358/submissions', 'test-key')(source))
      .toMatchObject({ stdout: '2\n', status: 3, time: .013, memory: 1240 });
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url.searchParams.get('base64_encoded')).toBe('true');
    expect(url.searchParams.get('wait')).toBe('true');
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { 'X-Auth-Token': 'test-key' } });
    expect(JSON.parse(String(options.body))).toMatchObject({
      source_code: Buffer.from(source).toString('base64'), language_id: 63, cpu_time_limit: 3,
      wall_time_limit: 7.5, memory_limit: 256_000, max_processes_and_or_threads: 60, max_file_size: 1024,
    });
  });

  it('waits and resubmits when the judge sheds load with 429, instead of reporting it unavailable', async () => {
    const fetchMock = vi.fn<(url: URL, options?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': '1' } }))
      .mockResolvedValueOnce(Response.json({ status: { id: 3 }, stdout: Buffer.from('ok\n').toString('base64') }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const started = Date.now();
    expect(await judge0('http://127.0.0.1:3000/submissions', 'k')('print(1)', 'python')).toMatchObject({ status: 3, stdout: 'ok\n' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
  });

  it('polls the same Judge0 origin after an explicit wait rejection', async () => {
    const token = '11111111-1111-4111-8111-111111111111';
    const fetchMock = vi.fn<(url: URL, options?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(Response.json({ error: 'wait not allowed' }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ token }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ status: { id: 2 } }))
      .mockResolvedValueOnce(Response.json({ status: { id: 3 }, stdout: Buffer.from('caf\u00e9\n').toString('base64') }));
    vi.stubGlobal('fetch', fetchMock);
    const source = 'print(input())';
    const execute = judge0('https://example.test/judge/submissions', 'fixture-key', { rapidApiKey: 'fixture-gateway-key' });
    expect(await execute(source, 'python', 'caf\u00e9\n')).toMatchObject({ status: 3, stdout: 'caf\u00e9\n' });
    const [wait, ticket, reading, terminal] = fetchMock.mock.calls;
    expect(wait?.[0].searchParams.get('wait')).toBe('true');
    expect(ticket?.[0].searchParams.get('wait')).toBe('false');
    expect(JSON.parse(String(ticket?.[1]?.body)).stdin).toBe(Buffer.from('caf\u00e9\n').toString('base64'));
    expect(reading?.[0]).toMatchObject({ origin: 'https://example.test', pathname: '/judge/submissions/' + token });
    expect(reading?.[0].searchParams.get('wait')).toBeNull();
    const credentials = {
      'X-Auth-Token': 'fixture-key', 'X-RapidAPI-Key': 'fixture-gateway-key', 'X-RapidAPI-Host': 'example.test',
    };
    expect(ticket?.[1]?.headers).toMatchObject(credentials);
    expect(reading?.[1]?.headers).toMatchObject(credentials);
    expect(terminal?.[0].href).toBe(reading?.[0].href);
  });

  it('returns unavailable for an ambiguous POST failure without submitting the same program again', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Connection ended'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(judge0('http://127.0.0.1:2358/submissions')('source')).rejects.toMatchObject({ code: 'JUDGE_UNAVAILABLE' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports unavailable judging when the provider is absent or returns an invalid body', async () => {
    await expect(judge0()('source')).rejects.toMatchObject({ statusCode: 503 });
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"token":"pending"}'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(judge0('http://127.0.0.1:2358/submissions')('source')).rejects.toMatchObject({ statusCode: 503 });
  });

  it('rejects as unavailable when the judge does not answer before the configured timeout', async () => {
    const fetchMock = vi.fn((_url: URL, options?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(options.signal?.reason));
    }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(judge0('http://127.0.0.1:2358/submissions', undefined, { timeoutMs: 5_000 })('source'))
      .rejects.toMatchObject({ code: 'JUDGE_UNAVAILABLE' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  }, 15_000);
});

it('maps all six production language IDs and builds function drivers with typed arguments', async () => {
  const fetchMock = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>().mockImplementation(async () =>
    new Response(JSON.stringify({ status: { id: 3 }, stdout: Buffer.from('2').toString('base64') })));
  vi.stubGlobal('fetch', fetchMock);
  const payloads = [];
  for (const language of Object.values(languages)) {
    const source = buildDriver(language.key, { functionName: 'countAbove', parameterOrder: ['values', 'threshold'],
      comparisonMode: 'EXACT', nativeSignature: { args: ['int[]', 'int'], returns: 'int' },
    }, '{"values":[5,6],"threshold":4}', '/* exercise source */');
    expect(source).toContain('countAbove');
    await judge0('http://127.0.0.1:2358/submissions')(source, language.key);
    const { language_id, cpu_time_limit, wall_time_limit, memory_limit } = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1].body));
    payloads.push([language_id, cpu_time_limit, wall_time_limit, memory_limit]);
  }
  expect(payloads).toEqual([[71, 6, 15, 256_000], [63, 3, 7.5, 256_000], [62, 3, 7.5, 256_000],
    [54, 2, 5, 256_000], [50, 2, 5, 256_000], [74, 3, 7.5, 256_000]]);
});

it('generates constructor and operation calls in order', () => {
  const source = buildDriver('javascript', { functionName: 'Counter', parameterOrder: [], comparisonMode: 'EXACT',
    designContract: { className: 'Counter', resultMode: 'all' },
  }, '{"operations":["Counter","add","value"],"arguments":[[],[7],[]]}', 'class Counter {}');
  expect(source).toContain('new Counter()');
  expect(source.indexOf('_practice_obj.add(7)')).toBeLessThan(source.indexOf('_practice_obj.value()'));
});

describe('judge behavior', () => {
  it('keeps duplicate elements and only ignores top-level array order', () => {
    expect(outputsMatch('[[1,2],[3],[3]]', '[[3],[1,2],[3]]', 'UNORDERED')).toBe(true);
    expect(outputsMatch('[[1,2],[3],[3]]', '[[3],[2,1],[3]]', 'UNORDERED')).toBe(false);
    expect(outputsMatch('[[1,2],[3],[3]]', '[[3],[1,2]]', 'UNORDERED')).toBe(false);
    expect(outputsMatch('a\r\nb', 'a\nb', 'EXACT')).toBe(true);
  });

  it('compares inner arrays as multisets only in the nested mode', () => {
    expect(outputsMatch('[[1,2,2],[3],[3]]', '[[3],[2,1,2],[3]]', 'UNORDERED_NESTED')).toBe(true);
    expect(outputsMatch('[[1,2,2],[3],[3]]', '[[3],[2,1,2]]', 'UNORDERED_NESTED')).toBe(false);
    expect(outputsMatch('[[1,2,2],[3]]', '[[3],[1,1,2]]', 'UNORDERED_NESTED')).toBe(false);
    expect(outputsMatch('[[[1,2],3]]', '[[3,[2,1]]]', 'UNORDERED_NESTED')).toBe(false);
    expect(outputsMatch('[[1,2],[3]]', '[[3],[2,1]]', 'EXACT')).toBe(false);
  });

  it('invokes the function in the authored parameter order and recognizes failed engine statuses', async () => {
    const suite = { functionName: 'countAbove', parameterOrder: ['values', 'threshold'], comparisonMode: 'EXACT' as const };
    const test = { position: 0, hidden: false, inputJson: '{"threshold":4,"values":[5,6]}', expectedOutputJson: '2' };
    const execute = vi.fn().mockResolvedValue({ status: 5, stdout: '2\n', stderr: '', compileOutput: '', time: null, memory: null });
    expect((await evaluate(execute, suite, test, 'function countAbove(){}', 'javascript')).verdict).toBe('TIME_LIMIT_EXCEEDED');
    expect(execute.mock.calls[0]?.[0]).toContain('countAbove([5,6], 4)');
  });
});


it('distinguishes the runtime memory threshold, SIGKILL, and ordinary runner failures', () => {
  const result = { stdout: '', stderr: 'runtime failure', compileOutput: '', time: null };
  expect(executionVerdict({ ...result, status: 11, memory: 243_199 })).toBe('RUNTIME_ERROR');
  const execution = { ...result, status: 11, memory: 243_200 };
  const verdict = executionVerdict(execution);
  expect(verdict).toBe('MEMORY_LIMIT_EXCEEDED');
  expect(publicDiagnostic({ verdict, execution })).toBe('Memory Limit Exceeded');
  expect(executionVerdict({ ...execution, status: 5, exitSignal: 9 })).toBe('MEMORY_LIMIT_EXCEEDED');
  expect(executionVerdict({ ...execution, status: 5 })).toBe('TIME_LIMIT_EXCEEDED');
  expect(executionVerdict({ ...execution, status: 3 })).toBe('ACCEPTED');
  expect(executionVerdict({ ...execution, status: 6 })).toBe('COMPILATION_ERROR');
  expect(executionVerdict({ ...execution, status: 12, memory: null })).toBe('RUNTIME_ERROR');
  expect(() => executionVerdict({ ...execution, status: 13 })).toThrow(/did not return a verdict/);
});

it('uses explicit provider memory diagnostics without relying on learner stderr', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({
    status: { id: 5, description: 'Time Limit Exceeded' }, message: 'Memory limit exceeded.', memory: null, exit_signal: 9,
  })).mockResolvedValueOnce(Response.json({
    status: { id: 11 }, stderr: Buffer.from('Memory limit exceeded').toString('base64'), memory: 10,
  }));
  vi.stubGlobal('fetch', fetchMock);
  const execute = judge0('http://127.0.0.1:3000/submissions');
  expect(executionVerdict(await execute('source'))).toBe('MEMORY_LIMIT_EXCEEDED');
  expect(executionVerdict(await execute('source'))).toBe('RUNTIME_ERROR');
});

it('flags an output-limit judge message as WRONG_ANSWER, plain or base64 encoded', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ status: { id: 8 }, message: 'Output limit exceeded' }))
    .mockResolvedValueOnce(Response.json({ status: { id: 8 }, message: Buffer.from('Output limit exceeded').toString('base64') }));
  vi.stubGlobal('fetch', fetchMock);
  const execute = judge0('http://127.0.0.1:3000/submissions');
  const plain = await execute('source');
  expect(plain).toMatchObject({ status: 8, outputLimitExceeded: true });
  expect(executionVerdict(plain)).toBe('WRONG_ANSWER');
  const encoded = await execute('source');
  expect(encoded).toMatchObject({ status: 8, outputLimitExceeded: true });
  expect(executionVerdict(encoded)).toBe('WRONG_ANSWER');
});

it('keeps a status 8 signal without the output-limit message a runtime error', () => {
  const result = { stdout: '', stderr: 'signal: 25', compileOutput: '', time: null, memory: null };
  expect(executionVerdict({ ...result, status: 8 })).toBe('RUNTIME_ERROR');
  expect(executionVerdict({ ...result, status: 8, outputLimitExceeded: true })).toBe('WRONG_ANSWER');
  expect(executionVerdict({ ...result, status: 11, memoryLimitExceeded: true })).toBe('MEMORY_LIMIT_EXCEEDED');
});
