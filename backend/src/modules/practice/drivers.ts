import { z } from 'zod';
import { AppError } from '../../errors.js';
import type { PracticeLanguage } from './contracts.js';
import { cArrayArgument, cArrayHelpers, cArrayPrint, cArrayReturn, isCArray } from './c-arrays.js';
import { boundaryPrelude, fixtureCallArguments, fixtureShapes, prepareFixture } from './fixture-drivers.js';
import { NativeStdin } from './native-stdin.js';
import { intValue, isNodeType, nodeInput, nodePrelude, type NodeType } from './structures.js';
import { weightedPlan, weightedSampleCount, weightedSampling, type WeightedPlan } from './weighted-sampling.js';

const identifier = z.string().regex(/^[A-Za-z_$][\w$]*$/).max(100);
const primitiveType = z.enum(['int', 'uint32', 'int[]', 'int[][]', 'long', 'double', 'bool', 'char', 'char[]', 'char[][]', 'string', 'string[]', 'string[][]']);
const valueType = z.union([primitiveType, z.enum(['ListNode', 'TreeNode', 'GraphNode'])]);
const argumentType = z.union([valueType, z.literal('ListNode[]')]);
const returnType = z.union([valueType, z.literal('void')]);
const argIndex = z.number().int().nonnegative().max(15);
const treeReference = z.object({ argument: argIndex, root: argIndex });
export const nativeSignature = z.object({
  args: z.array(argumentType).max(16),
  fixture: z.enum(['versionBoundary', 'linkedCycle', 'sharedListTail']).optional(),
  returns: returnType,
  outputArgument: argIndex.optional(),
  pythonClass: identifier.optional(),
  treeReferences: z.array(treeReference).max(15).optional(),
  treeResult: z.literal('value').optional(),
  treeCodec: z.object({ deserialize: identifier, className: identifier }).optional(),
}).superRefine(({ args, returns, outputArgument, treeReferences, treeResult, treeCodec, pythonClass, fixture }, ctx) => {
  if (returns === 'void' ? outputArgument === undefined || outputArgument >= args.length || args[outputArgument] === 'ListNode[]' : outputArgument !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['outputArgument'], message: 'Select the output argument for an in-place function.' });
  }
  if (fixture) {
    const shape = fixtureShapes[fixture];
    if (returns !== shape.returns || args.length !== shape.args.length || args.some((type, i) => type !== shape.args[i]) ||
      outputArgument !== undefined || treeReferences?.length || treeResult || treeCodec) {
      ctx.addIssue({ code: 'custom', path: ['fixture'], message: 'Fixture argument and return types do not match.' });
    }
  }
  if (treeReferences && (treeReferences.some(({ argument, root }) => args[argument] !== 'int' || args[root] !== 'TreeNode') ||
    new Set(treeReferences.map(({ argument }) => argument)).size !== treeReferences.length ||
    treeReferences.some(({ argument }) => argument === outputArgument))) {
    ctx.addIssue({ code: 'custom', path: ['treeReferences'], message: 'Each reference must link a distinct integer argument to a tree argument.' });
  }
  if (treeResult && returns !== 'TreeNode') {
    ctx.addIssue({ code: 'custom', path: ['treeResult'], message: 'A node value result requires a tree return type.' });
  }
  // A codec round-trips its argument: encode/serialize, then decode/deserialize. Trees and string lists are supported.
  const codecType = args[0] === 'TreeNode' || args[0] === 'string[]';
  if (treeCodec && (args.length !== 1 || !codecType || returns !== args[0] || treeResult || treeReferences?.length || pythonClass)) {
    ctx.addIssue({ code: 'custom', path: ['treeCodec'], message: 'A codec uses one tree or string-list argument, the same result type, and its declared class.' });
  }
});
type NativeSignature = z.infer<typeof nativeSignature>;
export type ValueType = z.infer<typeof argumentType>;
export type Value = z.infer<ReturnType<typeof z.json>>;
const methodSignature = z.object({ args: z.array(argumentType).max(16), returns: returnType });
export const designContract = z.object({
  className: identifier,
  resultMode: z.enum(['all', 'returningOnly']),
  includeConstructor: z.boolean().optional(),
  signatures: z.object({ constructorArgs: z.array(argumentType).max(16), methods: z.record(identifier, methodSignature) }).optional(),
  weightedSampling: weightedSampling.optional(),
}).superRefine(({ signatures, weightedSampling: sampling }, ctx) => {
  if (!sampling) return;
  const method = signatures && Object.hasOwn(signatures.methods, sampling.method) ? signatures.methods[sampling.method] : undefined;
  if (!method || method.args.length !== 0 || method.returns !== 'int' || signatures?.constructorArgs[sampling.weightArgument] !== 'int[]') {
    ctx.addIssue({ code: 'custom', path: ['weightedSampling'], message: 'Select an integer array and a zero-argument integer draw method.' });
  }
});
const inputs = z.record(z.string(), z.json());
const commands = z.object({ operations: z.array(identifier).min(1).max(1000), arguments: z.array(z.array(z.json()).max(16)).max(1000) });
const asciiChar = z.string().regex(/^[\u0001-\u007f]$/);
const validators = {
  int: intValue, uint32: z.number().int().min(0).max(0xffffffff), 'ListNode[]': z.array(nodeInput.ListNode), 'int[]': z.array(intValue), 'int[][]': z.array(z.array(intValue)),
  long: z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  double: z.number(), bool: z.boolean(), char: asciiChar, 'char[]': z.array(asciiChar), 'char[][]': z.array(z.array(asciiChar)),
  string: z.string(), 'string[]': z.array(z.string()), 'string[][]': z.array(z.array(z.string())), ...nodeInput,
};

export type Suite = {
  functionName: string;
  parameterOrder: string[];
  comparisonMode: 'EXACT' | 'UNORDERED' | 'UNORDERED_NESTED';
  checker?: string | null;
  nativeSignature?: unknown;
  designContract?: unknown;
};
export function expectedValueMatches(suite: Suite, input: Record<string, Value>, expected: Value) {
  const design = designContract.safeParse(suite.designContract).data;
  if (design?.signatures) {
    const { methods } = design.signatures;
    const operations = commands.safeParse(input).data?.operations;
    if (!operations || !Array.isArray(expected)) return false;
    const returns = operations.slice(1).map((name) => Object.hasOwn(methods, name) ? methods[name]?.returns : undefined);
    if (returns.includes(undefined)) return false;
    const types = design.resultMode === 'all' ? returns : returns.filter((type) => type !== 'void');
    if (design.includeConstructor) types.unshift('void');
    return expected.length === types.length && types.every((type, i) =>
      type === 'void' ? expected[i] === null : type !== undefined && validators[type].safeParse(expected[i]).success);
  }
  const signature = nativeSignature.safeParse(suite.nativeSignature).data;
  if (!signature) return true;
  // treeResult/sharedListTail emit the *value* of the returned node, not a serialized tree.
  const type = signature.treeResult || signature.fixture === 'sharedListTail' ? 'int'
    : signature.returns === 'void' ? signature.args[signature.outputArgument!] : signature.returns;
  return type !== undefined && validators[type].safeParse(expected).success;
}

export type NativeLanguage = 'java' | 'cpp' | 'c';
type DynamicLanguage = Exclude<PracticeLanguage, NativeLanguage>;
type Argument = { type: ValueType; value: Value; treeRoot?: number };

function invalid(): never {
  throw new AppError(503, 'SUITE_INVALID', 'This problem has an invalid execution contract.');
}

function typedArguments(types: ValueType[], args: Value[], refs: NativeSignature['treeReferences'] = []): Argument[] {
  if (types.length !== args.length) invalid();
  const typed = types.map((type, i): Argument => {
    const value = args[i]!;
    if (!validators[type].safeParse(value).success) invalid();
    return { type, value };
  });
  for (const { argument, root } of refs) {
    const selected = typed[argument]!;
    const values = typed[root]!.value as Array<number | null>;
    if (values.indexOf(selected.value as number) === -1 || values.indexOf(selected.value as number) !== values.lastIndexOf(selected.value as number)) invalid();
    selected.treeRoot = root;
  }
  return typed;
}

function cppType(type: ValueType): string {
  if (isNodeType(type)) return (type === 'GraphNode' ? 'Node' : type) + '*';
  if (type === 'uint32') return 'uint32_t';
  if (type.endsWith('[]')) return 'std::vector<' + cppType(type.slice(0, -2) as ValueType) + '>';
  return type === 'string' ? 'std::string' : type === 'long' ? 'long long' : type;
}

function javaType(type: ValueType): string {
  if (type === 'GraphNode') return 'Node';
  return type.replace('uint32', 'int').replace('bool', 'boolean').replace('string', 'String');
}

function quotedNative(language: NativeLanguage, value: string) {
  const characters = language === 'java' ? value.split('').map((ch) => ch.charCodeAt(0)) : [...Buffer.from(value, 'utf8')];
  const quoted = characters.map((char) => {
    if (char === 34 || char === 92) return '\\' + String.fromCharCode(char);
    if (char < 32 || (language !== 'java' && char >= 127)) return '\\' + char.toString(8).padStart(3, '0');
    if (char >= 0xd800 && char <= 0xdfff) return '\\u' + char.toString(16);
    return String.fromCharCode(char);
  }).join('');
  return '"' + quoted + '"';
}

function numberLiteral(language: NativeLanguage, type: ValueType, value: Value) {
  const literal = JSON.stringify(value);
  if (type === 'uint32') return language === 'java' ? '(int)' + literal + 'L' : 'UINT32_C(' + literal + ')';
  if (type === 'long') return literal + (language === 'java' ? 'L' : 'LL');
  return type === 'double' && /^-?\d+$/.test(literal) ? literal + '.0' : literal;
}

function literal(language: 'java' | 'cpp', type: ValueType, value: Value): string {
  if (type === 'GraphNode') {
    return (language === 'java' ? 'PracticeGraph.build(' : 'practice_graph::build(') + literal(language, 'int[][]', value) + ')';
  }
  if (type === 'ListNode') {
    return (language === 'java' ? 'PracticeList.build(' : 'practice_nodes::list(') + literal(language, 'int[]', value) + ')';
  }
  if (type === 'TreeNode') {
    const values = (value as Array<number | null>).map((item) => item ?? (language === 'java' ? 'null' : '2147483648LL')).join(', ');
    return (language === 'java' ? 'PracticeTree.build(new Integer[] {' : 'practice_nodes::tree({') + values + '})';
  }
  if (type.endsWith('[]') && Array.isArray(value)) {
    const inner = type.slice(0, -2) as ValueType;
    const array = '{' + value.map((item) => literal(language, inner, item)).join(', ') + '}';
    return language === 'java' ? 'new ' + javaType(type) + array : cppType(type) + array;
  }
  if (type === 'string') {
    const quoted = quotedNative(language, value as string);
    return language === 'cpp' ? 'std::string(' + quoted + ', ' + Buffer.byteLength(value as string) + ')' : quoted;
  }
  if (type === 'char') return quotedNative(language, value as string) + (language === 'java' ? '.charAt(0)' : '[0]');
  return numberLiteral(language, type, value);
}

const findTreeNode = { java: 'PracticeTree.find', cpp: 'practice_nodes::find', c: '_practice_tree_find' } as const;

// Leave headroom under the provider's base64 source limit, including UTF-8.
const sourceBudget = 40_000;
export const spillItems = 1000;
export const spillChars = 8000;
const exceedsBudget = (source: string) => Buffer.byteLength(source) >= sourceBudget;
// Native compilers choke on huge nested initializers well below the byte budget
// (g++ was killed compiling a 34 KB int[][] literal), so count every value, not just int[] items.
const valueCount = (value: unknown): number => Array.isArray(value) ? value.reduce((sum: number, item) => sum + valueCount(item), 1) : 1;

function spillIfShorter(inline: string, input: string[], build: () => string) {
  if (!exceedsBudget(inline)) return inline;
  const spilled = build();
  // Large learner source can dominate the program even after moving its arguments.
  if (Buffer.byteLength(spilled) < Buffer.byteLength(inline)) return spilled;
  input.length = 0;
  return inline;
}

function nativeArguments(language: NativeLanguage, args: Argument[], prefix: string, input?: NativeStdin, writeInput = true) {
  const declarations: string[] = [];
  const names = args.map((_, i) => prefix + i);
  const references: string[] = [];
  const pass = args.flatMap(({ type, value, treeRoot }, i) => {
    const name = names[i]!;
    if (treeRoot !== undefined) {
      if (input) declarations.push(...input.bind('int', value, name + '_value', 'int', writeInput).declarations);
      references.push((language === 'java' ? 'TreeNode ' : 'TreeNode* ') + name + ' = ' +
        findTreeNode[language] + '(' + names[treeRoot] + ', ' + (input ? name + '_value' : JSON.stringify(value)) + ');');
      return [name];
    }
    if (input) {
      const bound = input.bind(type, value, name, language === 'java' ? javaType(type) : cppType(type), writeInput);
      declarations.push(...bound.declarations);
      return bound.pass;
    }
    if (language === 'java' || language === 'cpp') {
      declarations.push((language === 'java' ? javaType(type) : cppType(type)) + ' ' + name + ' = ' + literal(language, type, value) + ';');
      return [name];
    }
    if (isCArray(type)) {
      const array = cArrayArgument(type, value as Array<number | string> | Array<Array<number | string>>, name, (text) => quotedNative('c', text));
      declarations.push(...array.declarations);
      return array.pass;
    }
    if (type === 'GraphNode' || type === 'ListNode[]') {
      const rows = value as number[][];
      const { declarations: matrix, pass } = cArrayArgument('int[][]', rows, name + '_rows', (text) => quotedNative('c', text));
      declarations.push(...matrix);
      if (type === 'GraphNode') {
        declarations.push('Node* ' + name + ' = _practice_graph(' + pass.join(', ') + ');');
        return [name];
      }
      declarations.push('ListNode* ' + name + '[' + Math.max(1, rows.length) + '] = {0};');
      declarations.push('for (int i = 0; i < ' + rows.length + '; i++) ' + name + '[i] = _practice_list(' + pass[0] + '[i], ' + pass[2] + '[i]);');
      return [name, String(rows.length)];
    }
    if (isNodeType(type)) {
      const tree = type === 'TreeNode';
      const values = value as Array<number | null>;
      declarations.push((tree ? 'long long ' : 'int ') + name + '_values[] = {' + (values.map((item) => item ?? '2147483648LL').join(', ') || '0') + '};');
      declarations.push(type + '* ' + name + ' = ' + (tree ? '_practice_tree' : '_practice_list') + '(' + name + '_values, ' + values.length + ');');
      return [name];
    }
    declarations.push(type === 'string'
      ? 'char ' + name + '[] = ' + quotedNative('c', value as string) + ';'
      : cppType(type) + ' ' + name + ' = ' + (type === 'char' ? quotedNative('c', value as string) + '[0]' : numberLiteral('c', type, value)) + ';');
    return [name];
  });
  return { declarations: [...declarations, ...references], pass, names };
}

function nativeEmit(language: NativeLanguage, type: ValueType, expression: string) {
  if (type === 'GraphNode') {
    if (language === 'java') return 'emit(PracticeGraph.values(' + expression + '));';
    if (language === 'cpp') return 'practice_output::emit(practice_graph::values(' + expression + '));';
    return '_practice_graph_json(' + expression + ');';
  }
  if (type === 'uint32') {
    if (language === 'java') return 'emit(Integer.toUnsignedLong(' + expression + '));';
    if (language === 'cpp') return 'std::cout << static_cast<uint32_t>(' + expression + ');';
    return 'printf("%llu", (unsigned long long)(uint32_t)(' + expression + '));';
  }
  if (language === 'java') {
    if (isNodeType(type)) return 'System.out.print(Practice' + (type === 'ListNode' ? 'List' : 'Tree') + '.json(' + expression + '));';
    return 'emit(' + expression + ');';
  }
  if (language === 'cpp') return (isNodeType(type) ? 'practice_nodes' : 'practice_output') + '::emit(' + expression + ');';
  if (type === 'ListNode') return '_practice_list_json(' + expression + ');';
  if (type === 'TreeNode') return '_practice_tree_json(' + expression + ');';
  if (type === 'int') return 'printf("%d", ' + expression + ');';
  if (type === 'long') return 'printf("%lld", (long long)(' + expression + '));';
  if (type === 'double') return 'printf("%.17g", (double)(' + expression + '));';
  if (type === 'char') return '_practice_string((char[]){' + expression + ', 0});';
  if (type === 'bool') return 'fputs((' + expression + ') ? "true" : "false", stdout);';
  if (type === 'string') return '_practice_string(' + expression + ');';
  return invalid();
}

const javaOutput = `
  static Object[] boxed(Object v) {
    if (v instanceof Object[]) return (Object[]) v;
    if (v instanceof int[]) { int[] a = (int[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof long[]) { long[] a = (long[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof double[]) { double[] a = (double[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof float[]) { float[] a = (float[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof char[]) { char[] a = (char[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof boolean[]) { boolean[] a = (boolean[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof byte[]) { byte[] a = (byte[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    if (v instanceof short[]) { short[] a = (short[]) v; Object[] b = new Object[a.length]; for (int i = 0; i < a.length; i++) b[i] = a[i]; return b; }
    return null;
  }
  static void emit(Object v) {
    if (v == null) { System.out.print("null"); return; }
    Object[] array = boxed(v);
    if (array != null) {
      System.out.print("[");
      for (int i = 0; i < array.length; i++) {
        if (i > 0) System.out.print(",");
        emit(array[i]);
      }
      System.out.print("]");
    } else if (v instanceof Iterable<?>) {
      System.out.print("[");
      boolean first = true;
      for (Object item : (Iterable<?>)v) {
        if (!first) System.out.print(",");
        emit(item);
        first = false;
      }
      System.out.print("]");
    } else if (v instanceof String || v instanceof Character) {
      String text = v.toString();
      System.out.print('"');
      for (int i = 0; i < text.length(); i++) {
        char ch = text.charAt(i);
        if (ch == 34 || ch == 92) System.out.print((char)92);
        if (ch < 32 || Character.isSurrogate(ch)) System.out.printf("%c%c%04x", (char)92, 'u', (int)ch);
        else System.out.print(ch);
      }
      System.out.print('"');
    } else System.out.print(v);
  }`;

const cppOutput = `
namespace practice_output {
  void emit(int v) { std::cout << v; }
  void emit(long v) { std::cout << v; }
  void emit(long long v) { std::cout << v; }
  void emit(double v) {
    std::ostringstream text;
    text << std::setprecision(std::numeric_limits<double>::max_digits10) << v;
    std::cout << text.str();
  }
  void emit(bool v) { std::cout << (v ? "true" : "false"); }
  void emit(const std::string& v) {
    std::cout << char(34);
    for (unsigned char ch : v) {
      if (ch == 34 || ch == 92) std::cout << char(92);
      if (ch < 32) {
        char escape[7];
        std::snprintf(escape, sizeof(escape), "%c%c%04x", char(92), 'u', static_cast<unsigned int>(ch));
        std::cout << escape;
      } else std::cout << ch;
    }
    std::cout << char(34);
  }
  void emit(char v) { emit(std::string(1, v)); }
  template<class T> void emit(const std::vector<T>& v) {
    std::cout << '[';
    for (size_t i = 0; i < v.size(); i++) {
      if (i) std::cout << ',';
      emit(v[i]);
    }
    std::cout << ']';
  }
}`;

const cOutput = `
static void _practice_string(const char *value) {
  if (!value) { fputs("null", stdout); return; }
  putchar('"');
  for (const unsigned char *ch = (const unsigned char *)value; *ch; ch++) {
    if (*ch == 34 || *ch == 92) putchar(92);
    if (*ch < 32) printf("%c%c%04x", 92, 'u', (unsigned int)*ch);
    else putchar(*ch);
  }
  putchar('"');
}`;

function nodeTypes(types: Iterable<string>) {
  return new Set([...types].map((type) => type === 'ListNode[]' ? 'ListNode' : type).filter(isNodeType));
}

function nativeProgram(language: NativeLanguage, code: string, className: string, body: string[], nodes: Set<NodeType>, fixture = '') {
  const prelude = nodePrelude(language, nodes) + '\n' + fixture;
  const statements = body.join('\n    ');
  if (language === 'java') {
    const publicClass = new RegExp('\\bpublic\\s+class\\s+' + className.replaceAll('$', '\\$') + '(?=\\s|\\{)');
    return 'import java.util.*;\n' + code.replace(publicClass, 'class ' + className) + '\n' + prelude +
      '\npublic class Main {\n' + javaOutput + '\n  public static void main(String[] args) {\n    ' + statements + '\n    System.out.println();\n  }\n}\n';
  }
  const cpp = language === 'cpp';
  const includes = cpp ? '#include <bits/stdc++.h>\nusing namespace std;' : '#include <stdbool.h>\n#include <stdint.h>\n#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>';
  return includes + '\n' + prelude + '\n' + (cpp ? cppOutput : cOutput + '\n' + cArrayHelpers) + '\n' + code + '\nint main(' + (cpp ? '' : 'void') +
    ') {\n    ' + statements + '\n    ' + (cpp ? 'std::cout << char(10);' : 'putchar(10);') + '\n    return 0;\n}\n';
}

// CommonJS drivers have require; ES-module drivers (TypeScript ending in `export {}`) use
// process.getBuiltinModule (Node 20.16+). The guard uses no eval, so both runtimes work.
// TypeScript drivers must compile with and without Node types (the judge may pass --types node,
// the Judge0 fallback may not), so `require`/`process` are neither redeclared nor assumed: the
// reader line is marked @ts-ignore, which covers undeclared globals without Node types and any
// typing gap with them.
const readDynamicArgs = 'JSON.parse((typeof require === "function" ? require("node:fs") : process.getBuiltinModule("node:fs")).readFileSync(0, "utf8"))';
const tsIgnore = (language: DynamicLanguage) => language === 'typescript' ? '// @ts-ignore\n' : '';
const readPythonArgs = '__import__(\'sys\').stdin.read()';

const dynamicHelper = (type: NodeType) => ({
  ListNode: '_practice_list', TreeNode: '_practice_tree', GraphNode: '_practice_graph',
})[type];

function dynamicInput(language: DynamicLanguage, type: ValueType | undefined, literal: string) {
  if (type === 'ListNode[]') return language === 'python'
    ? '[_practice_list(row) for row in ' + literal + ']' : literal + '.map(_practice_list)';
  return type && isNodeType(type) ? dynamicHelper(type) + '(' + literal + ')' : literal;
}

function dynamicFunction(language: DynamicLanguage, code: string, fn: string, args: Value[], signature?: NativeSignature, typed: Argument[] = [], boundary?: number, input: string[] = [], forceSpill = false) {
  const output = signature?.outputArgument;
  const returns = output === undefined ? signature?.returns : typed[output]!.type;
  const nodes = nodeTypes([...(signature?.args ?? []), returns ?? '']);
  const python = language === 'python';
  const encoded = JSON.stringify(args);
  const spilled = forceSpill || encoded.length > spillChars;
  if (spilled) input.push(encoded + '\n');
  // The spilled-argument reader uses require when available and getBuiltinModule otherwise.
  if (!python && !nodes.size && output === undefined && !signature?.fixture && !signature?.treeCodec) {
    if (spilled) {
      // Indexed arguments, not a spread: TypeScript rejects spreading an untyped array into fixed parameters.
      return code + '\n;{\n' + tsIgnore(language) + 'const _practice_args = ' + readDynamicArgs + ';\nconsole.log(JSON.stringify(' + fn + '(' +
        args.map((_, i) => '_practice_args[' + i + ']').join(', ') + ')));\n}\n';
    }
    return code + '\n;console.log(JSON.stringify(' + fn + '(' + args.map((value) => JSON.stringify(value)).join(', ') + ')));\n';
  }
  const lines: string[] = [];
  const references: string[] = [];
  if (python) lines.push('_practice_args = _practice_json.loads(' + (spilled ? readPythonArgs : JSON.stringify(encoded)) + ')');
  else if (spilled) lines.push(tsIgnore(language) + 'const _practice_args = ' + readDynamicArgs + ';');
  const names = args.map((_, i) => '_practice_arg_' + i);
  args.forEach((value, i) => {
    const literal = python || spilled ? '_practice_args[' + i + ']' : JSON.stringify(value);
    const argument = typed[i];
    const root = argument?.treeRoot;
    const valueSource = root !== undefined ? '_practice_tree_find(' + names[root] + ', ' + literal + ')' + (language === 'typescript' ? '!' : '')
      : dynamicInput(language, argument?.type, literal);
    const declaration = (python ? '' : 'const ') + names[i] + ' = ' + valueSource + (python ? '' : ';');
    (root === undefined ? lines : references).push(declaration);
  });
  lines.push(...references);
  const className = python ? signature?.treeCodec?.className ?? signature?.pythonClass : undefined;
  if (className) lines.push('_practice_solution = ' + className + '()');
  const target = className ? '_practice_solution.' : '';
  const codec = signature?.treeCodec;
  const pass = fixtureCallArguments(language, signature?.fixture, names);
  const call = !python && boundary !== undefined
    ? 'solution((version' + (language === 'typescript' ? ': number' : '') + ') => version >= ' + boundary + ')(' + pass.join(', ') + ')'
    : target + fn + '(' + pass.join(', ') + ')';
  if (output !== undefined) lines.push(call + (python ? '' : ';'));
  const result = output !== undefined ? names[output]! : codec ? target + codec.deserialize + '(' + call + ')' : call;
  const converted = signature?.treeResult
    ? '_practice_tree_value(' + result + ')'
    : signature?.fixture === 'sharedListTail' ? '_practice_list_value(' + result + ')'
    : returns && isNodeType(returns) ? dynamicHelper(returns) + '_json(' + result + ')' : result;
  if (python) {
    return (nodes.size ? 'from __future__ import annotations\n' : '') + code + '\nimport json as _practice_json\n' +
      nodePrelude(language, nodes) + '\n' + (boundary === undefined ? '' : boundaryPrelude(language, boundary)) + lines.join('\n') + '\nprint(_practice_json.dumps(' + converted + ', separators=(",", ":")))\n';
  }
  return code + '\n;' + nodePrelude(language, nodes) + '\n{\n' + lines.join('\n') +
    '\nconsole.log(JSON.stringify(' + converted + '));\n}\n' + (language === 'typescript' && nodes.has('GraphNode') ? 'export {};\n' : '');
}

/** Splits a Java parameter list at top-level commas (commas inside generics stay). */
function javaParameters(list: string) {
  const parts: string[] = [];
  let depth = 0, parens = 0, start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '<') depth++;
    else if (list[i] === '>') depth--;
    else if (list[i] === '(') parens++;
    else if (list[i] === ')') parens--;
    else if (list[i] === ',' && depth === 0 && parens === 0) { parts.push(list.slice(start, i)); start = i + 1; }
  }
  if (list.trim()) parts.push(list.slice(start));
  return parts.map((part) => part.replace(/@\w+(\([^)]*\))?/g, '').replace(/\bfinal\b/g, '').trim());
}

/**
 * Catalogue starters may declare Java collection parameters (List<String>, List<List<Integer>>)
 * where the judge holds arrays. Returns, per parameter, whether the learner's declaration of `fn`
 * takes a collection, so the harness converts the array before the call.
 */
function stripJavaComments(code: string) {
  // Line comments are only removed when they start a line; this keeps URL literals such as
  // "http://..." intact. Block comments can be removed anywhere.
  return code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ');
}

function javaCollectionParameters(code: string, fn: string, count: number): boolean[] {
  const source = stripJavaComments(code);
  const declaration = new RegExp('[\\w>\\]]\\s+' + fn.replaceAll('$', '\\$') + '\\s*\\(([^)]*)\\)\\s*(?:throws[^{;]*)?\\{').exec(source);
  if (!declaration) return Array(count).fill(false);
  const params = javaParameters(declaration[1]!);
  if (params.length !== count) return Array(count).fill(false);
  // PracticeLists.of returns List<...>; an ArrayList declaration is not assignment-compatible.
  return params.map((param) => /^(?:java\.util\.)?(?:List|Collection|Iterable)\s*</.test(param));
}

const javaLists = `
class PracticeLists {
  static List<String> of(String[] a) { return new ArrayList<>(Arrays.asList(a)); }
  static List<List<String>> of(String[][] a) { List<List<String>> r = new ArrayList<>(); for (String[] row : a) r.add(of(row)); return r; }
  static List<Integer> of(int[] a) { List<Integer> r = new ArrayList<>(); for (int v : a) r.add(v); return r; }
  static List<List<Integer>> of(int[][] a) { List<List<Integer>> r = new ArrayList<>(); for (int[] row : a) r.add(of(row)); return r; }
  static List<Long> of(long[] a) { List<Long> r = new ArrayList<>(); for (long v : a) r.add(v); return r; }
  static List<Character> of(char[] a) { List<Character> r = new ArrayList<>(); for (char v : a) r.add(v); return r; }
  static List<List<Character>> of(char[][] a) { List<List<Character>> r = new ArrayList<>(); for (char[] row : a) r.add(of(row)); return r; }
  static List<Boolean> of(boolean[] a) { List<Boolean> r = new ArrayList<>(); for (boolean v : a) r.add(v); return r; }
  static List<Double> of(double[] a) { List<Double> r = new ArrayList<>(); for (double v : a) r.add(v); return r; }
}`;

function nativeFunction(language: NativeLanguage, code: string, fn: string, args: Argument[], signature: NativeSignature, boundary?: number, input?: NativeStdin) {
  const { returns, outputArgument: output, treeCodec, treeResult } = signature;
  const { declarations, pass, names } = nativeArguments(language, args, '_practice_arg_', input);
  const className = treeCodec?.className ?? 'Solution';
  if (language === 'java') declarations.push(className + ' solution = new ' + className + '();');
  if (language === 'cpp') declarations.push(className + ' solution;');
  const target = language !== 'c' ? 'solution.' : '';
  let fixturePass = fixtureCallArguments(language, signature.fixture, pass);
  let listHelpers = '';
  if (language === 'java' && !signature.fixture && output === undefined) {
    const collections = javaCollectionParameters(code, fn, fixturePass.length);
    if (collections.some((flag, i) => flag && args[i]?.type.endsWith('[]'))) {
      fixturePass = fixturePass.map((name, i) => collections[i] && args[i]?.type.endsWith('[]') ? 'PracticeLists.of(' + name + ')' : name);
      listHelpers = javaLists;
    }
  }
  const call = target + fn + '(' + fixturePass.join(', ') + ')';
  const resultType = returns === 'void' ? args[output!]!.type : returns;
  if (treeCodec && resultType === 'string[]') {
    if (language === 'c') {
      declarations.push('char *_practice_encoded = ' + call + ';');
      declarations.push('int _practice_decoded_size = 0;');
      declarations.push('char **_practice_decoded = ' + treeCodec.deserialize + '(_practice_encoded ? _practice_encoded : (char*)"", &_practice_decoded_size);');
      declarations.push(cArrayPrint('string[]', '_practice_decoded', '_practice_decoded_size'));
    } else {
      declarations.push(nativeEmit(language, 'string[]', target + treeCodec.deserialize + '(' + call + ')'));
    }
  } else if (treeCodec) {
    if (language === 'c') {
      declarations.push('char *_practice_encoded = ' + call + ';');
      declarations.push(nativeEmit(language, 'TreeNode', '_practice_encoded ? ' + treeCodec.deserialize + '(_practice_encoded) : NULL'));
    } else {
      declarations.push(nativeEmit(language, 'TreeNode', target + treeCodec.deserialize + '(' + call + ')'));
    }
  } else if (treeResult || signature.fixture === 'sharedListTail') {
    const list = signature.fixture === 'sharedListTail';
    const printValue = {
      java: 'emit(Practice' + (list ? 'List' : 'Tree') + '.value(' + call + '));',
      cpp: 'practice_nodes::emitValue(' + call + ');',
      c: '_practice_' + (list ? 'list' : 'tree') + '_value(' + call + ');',
    };
    declarations.push(printValue[language]);
  } else if (output !== undefined) {
    const actual = names[output]!;
    declarations.push(call + ';');
    if (language === 'c' && isCArray(resultType)) {
      declarations.push(cArrayPrint(resultType, actual, String((args[output]!.value as Value[]).length), actual + '_widths'));
    } else declarations.push(nativeEmit(language, resultType, actual));
  } else if (language === 'c' && isCArray(resultType)) {
    declarations.push(...cArrayReturn(resultType, fn, pass, '_practice_result'));
  } else declarations.push(nativeEmit(language, resultType, call));
  return nativeProgram(language, code, className, declarations, nodeTypes([...args.map(({ type }) => type), resultType]),
    (boundary === undefined ? '' : boundaryPrelude(language, boundary)) + listHelpers + (input?.prelude() ?? ''));
}

function dynamicDesign(language: DynamicLanguage, code: string, design: z.infer<typeof designContract>, operations: string[], args: Value[][], sample: WeightedPlan | null, input?: string[]) {
  const python = language === 'python';
  const keepVoid = design.resultMode === 'all';
  const constructorResult = !sample && keepVoid && design.includeConstructor !== false;
  const signatures = design.signatures;
  const types = signatures && nodeTypes([...signatures.constructorArgs, ...Object.values(signatures.methods).flatMap(({ args, returns }) => [...args, returns])]);
  const invoke = (i: number) => args[i]!.map((value, j) => {
    const type = i === 0 ? signatures?.constructorArgs[j] : signatures?.methods[operations[i]!]?.args[j];
    const literal = input && i !== 0 ? '_practice_values[_practice_i][' + j + ']'
      : python || input ? '_practice_values[' + i + '][' + j + ']' : JSON.stringify(value);
    return dynamicInput(language, type, literal);
  }).join(', ');
  const operationLine = (name: string, i: number) => {
    const target = '_practice_obj.' + name;
    const parameters = input && !signatures ? '_practice_values[_practice_i]' : undefined;
    const call = parameters && !python ? target + '.apply(_practice_obj, ' + parameters + ')'
      : target + '(' + (parameters ? '*' + parameters : invoke(i + 1)) + ')';
    const type = signatures?.methods[name]?.returns;
    if (type === 'void') return call + (python ? keepVoid ? '\n_practice_items.append(None)' : '' : keepVoid ? ';\n_practice_items.push(null);' : ';');
    const result = type && isNodeType(type) ? dynamicHelper(type) + '_json(' + call + ')' : call;
    if (python) return '_practice_items.append(' + result + ')';
    return !signatures && !keepVoid
      ? '{ const val = ' + result + '; if (val !== undefined) _practice_items.push(val); }'
      : '{ const val = ' + result + '; _practice_items.push(val === undefined ? null : val); }';
  };
  const lines = sample
    ? [python
      ? 'for _practice_draw in range(' + weightedSampleCount + '): _practice_items.append(_practice_obj.' + sample.method + '())'
      : 'for (let _practice_draw = 0; _practice_draw < ' + weightedSampleCount + '; _practice_draw++) _practice_items.push(_practice_obj.' + sample.method + '());']
    : input ? [] : operations.slice(1).map(operationLine);
  if (input) input.push(JSON.stringify([operations, args]) + '\n');
  if (input && !sample && operations.length > 1) {
    const names = [...new Set(operations.slice(1))];
    const dispatch = names.map((name, index) => {
      const statements = operationLine(name, operations.indexOf(name, 1) - 1);
      if (python) return '    ' + (index ? 'elif' : 'if') + ' _practice_ops[_practice_i] == ' + JSON.stringify(name) + ':\n' +
        statements.split('\n').map((line) => '        ' + line).join('\n');
      return '    case ' + JSON.stringify(name) + ': { ' + statements + ' break; }';
    });
    if (python) lines.push('for _practice_i in range(1, len(_practice_ops)):', ...dispatch);
    else lines.push('for (let _practice_i = 1; _practice_i < _practice_ops.length; _practice_i++) {',
      '  switch (_practice_ops[_practice_i]) {', ...dispatch, '  }', '}');
  }
  const prelude = nodePrelude(language, types ?? new Set());
  if (python) {
    const result = signatures || keepVoid ? '_practice_items' : '[item for item in _practice_items if item is not None]';
    return (types?.size ? 'from __future__ import annotations\n' : '') + code +
      '\nimport json as _practice_json\n' + prelude + '\n' + (input
        ? '_practice_ops, _practice_values = _practice_json.loads(' + readPythonArgs + ')\n'
        : '_practice_values = _practice_json.loads(' + JSON.stringify(JSON.stringify(args)) + ')\n') +
      '_practice_obj = ' + design.className + '(' + invoke(0) + ')\n_practice_items = ' + (constructorResult ? '[None]' : '[]') + '\n' +
      lines.join('\n') + '\nprint(_practice_json.dumps(' + result + ', separators=(",", ":")))\n';
  }
  return code + '\n;' + prelude + '\n{\n' + (input ? tsIgnore(language) + 'const [_practice_ops, _practice_values] = ' + readDynamicArgs + ';\n' : '') + 'const _practice_obj = new ' + design.className + '(' + invoke(0) + ');\n' +
    'const _practice_items' + (language === 'typescript' ? ': unknown[]' : '') + ' = ' +
    (constructorResult ? '[null]' : '[]') + ';\n' + lines.join('\n') +
    '\nconsole.log(JSON.stringify(_practice_items)); }\n' + (language === 'typescript' && types?.has('GraphNode') ? 'export {};\n' : '');
}

function nativeDesign(language: NativeLanguage, code: string, design: z.infer<typeof designContract>, operations: string[], args: Value[][], sample: WeightedPlan | null, input?: NativeStdin) {
  const { className, resultMode, signatures } = design;
  if (!signatures) invalid();
  const ctor = nativeArguments(language, typedArguments(signatures.constructorArgs, args[0]!), '_practice_ctor_', input);
  const call = ctor.pass.join(', ');
  const initialize = language === 'java' ? className + ' instance = new ' + className + '(' + call + ');'
    : language === 'cpp' ? className + ' instance{' + call + '};'
    : className + '* instance = ' + className + '_create(' + call + ');';
  const print = (text: string) => {
    const value = JSON.stringify(text);
    if (language === 'java') return 'System.out.print(' + value + ');';
    if (language === 'cpp') return 'std::cout << ' + value + ';';
    return 'fputs(' + value + ', stdout);';
  };
  const all = resultMode === 'all';
  const constructorResult = !sample && all && design.includeConstructor !== false;
  const body = [...ctor.declarations, initialize, print(constructorResult ? '[null' : '[')];
  const used = new Set(nodeTypes(signatures.constructorArgs));
  if (sample) {
    const draw = language === 'c' ? className + '_' + sample.method + '(instance)' : 'instance.' + sample.method + '()';
    body.push('for (int _practice_draw = 0; _practice_draw < ' + weightedSampleCount + '; _practice_draw++) {',
      'if (_practice_draw != 0) ' + print(','), nativeEmit(language, 'int', draw), '}', print(']'));
    return nativeProgram(language, code, className, body, used, input?.prelude());
  }
  let separator = constructorResult;
  const operationBody = (name: string, i: number, argsForCall: ReturnType<typeof nativeArguments>) => {
    const statements = [...argsForCall.declarations];
    const signature = signatures.methods[name]!;
    for (const type of nodeTypes([...signature.args, signature.returns])) used.add(type);
    const method = language === 'c' ? className + '_' + name : 'instance.' + name;
    const pass = language === 'c' ? ['instance', ...argsForCall.pass] : argsForCall.pass;
    const nativeCall = method + '(' + pass.join(', ') + ')';
    if (signature.returns === 'void') statements.push(nativeCall + ';');
    if (signature.returns !== 'void' || all) {
      if (input) statements.push('if (_practice_separator) ' + print(','), '_practice_separator = true;');
      else if (separator) statements.push(print(','));
      if (language === 'c' && isCArray(signature.returns)) {
        statements.push(...cArrayReturn(signature.returns, method, pass, '_practice_result_' + i));
      } else statements.push(signature.returns === 'void' ? print('null') : nativeEmit(language, signature.returns, nativeCall));
      separator = true;
    }
    return statements;
  };
  const methods = operations.slice(1);
  if (input && methods.length) {
    const indexes = new Map([...new Set(methods)].map((name, index) => [name, index]));
    const dispatch: string[] = [];
    for (const [name, index] of indexes) {
      const argsForCall = nativeArguments(language, typedArguments(signatures.methods[name]!.args,
        args[methods.indexOf(name) + 1]!), '_practice_op_', input, false);
      dispatch.push('case ' + index + ': {', ...operationBody(name, index, argsForCall), 'break;', '}');
    }
    body.push((language === 'java' ? 'boolean' : 'bool') + ' _practice_separator = ' + constructorResult + ';',
      'for (int i = 0; i < ' + methods.length + '; i++) {', 'switch (' + input.expression('int') + ') {', ...dispatch, '}', '}');
    methods.forEach((name, i) => {
      input.value(indexes.get(name)!);
      for (const value of args[i + 1]!) input.value(value);
    });
  } else methods.forEach((name, i) => {
    const argsForCall = nativeArguments(language, typedArguments(signatures.methods[name]!.args, args[i + 1]!), '_practice_op_' + i + '_');
    body.push(...operationBody(name, i, argsForCall));
  });
  body.push(print(']'));
  return nativeProgram(language, code, className, body, used, input?.prelude());
}

export type Program = { source: string; stdin: string };

/** Builds the program for one test; large inputs go to stdin (see spillItems). */
export function buildProgram(language: PracticeLanguage, suite: Suite, inputJson: string, code: string, expectedOutputJson?: string): Program {
  const input: string[] = [];
  const source = driverSource(language, suite, inputJson, code, expectedOutputJson, input);
  return { source, stdin: input.join('') };
}

export function buildDriver(language: PracticeLanguage, suite: Suite, inputJson: string, code: string, expectedOutputJson?: string): string {
  return buildProgram(language, suite, inputJson, code, expectedOutputJson).source;
}

function driverSource(language: PracticeLanguage, suite: Suite, inputJson: string, code: string, expectedOutputJson: string | undefined, input: string[]): string {
  let raw: unknown;
  try { raw = JSON.parse(inputJson); } catch { throw new AppError(503, 'SUITE_INVALID', 'The stored test input is invalid.'); }
  const parsed = inputs.safeParse(raw);
  if (!parsed.success) invalid();
  const native = language === 'java' || language === 'cpp' || language === 'c';
  if (suite.designContract != null) {
    const design = designContract.safeParse(suite.designContract);
    const sequence = commands.safeParse(parsed.data);
    if (!design.success || !sequence.success) invalid();
    const { operations, arguments: args } = sequence.data;
    if (operations[0] !== design.data.className || operations.length !== args.length) invalid();
    const signatures = design.data.signatures;
    if (signatures) {
      typedArguments(signatures.constructorArgs, args[0]!);
      operations.slice(1).forEach((name, i) => {
        if (!Object.hasOwn(signatures.methods, name)) invalid();
        typedArguments(signatures.methods[name]!.args, args[i + 1]!);
      });
    }
    const sample = weightedPlan(design.data, inputJson, expectedOutputJson);
    if (native) {
      // Native compilers choke on huge nested initializers, so the value count gate applies to
      // design problems too, not only to the plain function-driver branch.
      if (args.reduce((sum, value) => sum + valueCount(value), 0) <= spillItems) {
        const inline = nativeDesign(language, code, design.data, operations, args, sample);
        return spillIfShorter(inline, input, () => nativeDesign(language, code, design.data, operations, args, sample, new NativeStdin(language, input)));
      }
      return nativeDesign(language, code, design.data, operations, args, sample, new NativeStdin(language, input));
    }
    if (inputJson.length > spillChars) return dynamicDesign(language, code, design.data, operations, args, sample, input);
    const inline = dynamicDesign(language, code, design.data, operations, args, sample);
    return spillIfShorter(inline, input, () => dynamicDesign(language, code, design.data, operations, args, sample, input));
  }
  if (!identifier.safeParse(suite.functionName).success) invalid();
  const args = suite.parameterOrder.map((name) => {
    if (!Object.hasOwn(parsed.data, name)) invalid();
    return parsed.data[name]!;
  });
  if (suite.nativeSignature != null) {
    const signature = nativeSignature.safeParse(suite.nativeSignature);
    if (!signature.success) invalid();
    const contract = signature.data;
    let typed = typedArguments(contract.args, args, contract.treeReferences);
    let boundary: number | undefined;
    if (contract.fixture) {
      const prepared = prepareFixture(contract.fixture, args);
      boundary = prepared.boundary;
      const types: ValueType[] = contract.fixture === 'sharedListTail' ? ['ListNode', 'ListNode', 'ListNode'] : contract.args;
      typed = typedArguments(types.slice(0, prepared.inputs.length), prepared.inputs as Value[]);
    }
    if (native) {
      if (typed.reduce((sum, { value }) => sum + valueCount(value), 0) <= spillItems) {
        const inline = nativeFunction(language, code, suite.functionName, typed, contract, boundary);
        return spillIfShorter(inline, input, () => nativeFunction(language, code, suite.functionName, typed, contract, boundary, new NativeStdin(language, input)));
      }
      return nativeFunction(language, code, suite.functionName, typed, contract, boundary, new NativeStdin(language, input));
    }
    const values = typed.map(({ value }) => value);
    const inline = dynamicFunction(language, code, suite.functionName, values, contract, typed, boundary, input);
    return input.length ? inline : spillIfShorter(inline, input,
      () => dynamicFunction(language, code, suite.functionName, values, contract, typed, boundary, input, true));
  }
  if (native) invalid();
  const inline = dynamicFunction(language, code, suite.functionName, args, undefined, [], undefined, input);
  return input.length ? inline : spillIfShorter(inline, input,
    () => dynamicFunction(language, code, suite.functionName, args, undefined, [], undefined, input, true));
}
