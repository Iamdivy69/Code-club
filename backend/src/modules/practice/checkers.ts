import { z } from 'zod';

type Checker = (input: Record<string, unknown>, expected: unknown, actual: unknown) => boolean;

function integers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(Number.isSafeInteger);
}

function pair(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isSafeInteger);
}

function pairs(value: unknown): value is [number, number][] {
  return Array.isArray(value) && value.every(pair);
}

function frequencies<T>(items: Iterable<T>) {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

function reorganized({ s }: Record<string, unknown>, _expected: unknown, actual: unknown) {
  if (typeof s !== 'string' || typeof actual !== 'string') return false;
  const chars = [...s];
  const counts = frequencies(chars);
  if (actual === '') return chars.length === 0 || [...counts.values()].some((n) => n > Math.ceil(chars.length / 2));
  if (actual.length !== s.length) return false;
  let previous: string | undefined;
  for (const ch of actual) {
    const remaining = counts.get(ch) ?? 0;
    if (previous === ch || remaining === 0) return false;
    counts.set(ch, remaining - 1);
    previous = ch;
  }
  return [...counts.values()].every((count) => count === 0);
}

function topologicalOrder<T>(vertices: Set<T>, edges: [T, T][], order: T[]) {
  if (order.length > 0) {
    if (order.length !== vertices.size) return false;
    const rank = new Map(order.map((value, index) => [value, index]));
    return rank.size === vertices.size && order.every((value) => vertices.has(value)) &&
      edges.every(([before, after]) => rank.get(before)! < rank.get(after)!);
  }
  if (vertices.size === 0) return true;
  // An empty answer is valid only if no topological order exists.
  const next = new Map<T, T[]>();
  const indegree = frequencies(edges.map(([, after]) => after));
  for (const [before, after] of edges) {
    const neighbors = next.get(before);
    if (neighbors) neighbors.push(after);
    else next.set(before, [after]);
  }
  const queue = [...vertices].filter((value) => !indegree.has(value));
  for (let i = 0; i < queue.length; i++) {
    for (const after of next.get(queue[i]!) ?? []) {
      const count = indegree.get(after)! - 1;
      indegree.set(after, count);
      if (count === 0) queue.push(after);
    }
  }
  return queue.length < vertices.size;
}

function alienOrder({ words }: Record<string, unknown>, _expected: unknown, actual: unknown) {
  if (!Array.isArray(words) || !words.every((word) => typeof word === 'string') || typeof actual !== 'string') return false;
  const alphabet = new Set<string>();
  const edges: [string, string][] = [];
  let previous: string[] = [];
  for (const word of words as string[]) {
    const current = [...word];
    for (const ch of current) alphabet.add(ch);
    let i = 0;
    while (i < previous.length && i < current.length && previous[i] === current[i]) i++;
    if (i < previous.length) {
      if (i === current.length) return actual === '';
      edges.push([previous[i]!, current[i]!]);
    }
    previous = current;
  }
  return topologicalOrder(alphabet, edges, [...actual]);
}

function courseOrder({ numCourses, prerequisites }: Record<string, unknown>, _expected: unknown, actual: unknown) {
  if (typeof numCourses !== 'number' || !Number.isSafeInteger(numCourses) || numCourses < 0 || !integers(actual) || !pairs(prerequisites) ||
    prerequisites.some(([after, before]) => after < 0 || before < 0 || after >= numCourses || before >= numCourses)) return false;
  if (actual.length > 0 && actual.length !== numCourses) return false;
  // Isolated courses cannot contribute to a cycle. Avoid allocating by numCourses for an empty output.
  const edges = prerequisites.map(([after, before]): [number, number] => [before, after]);
  if (actual.length === 0) return numCourses === 0 || (edges.length > 0 && topologicalOrder(new Set(edges.flat()), edges, actual));
  const courses = new Set(actual);
  return courses.size === numCourses && actual.every((value) => value >= 0 && value < numCourses) && topologicalOrder(courses, edges, actual);
}

function minimumParentheses({ s }: Record<string, unknown>, _expected: unknown, actual: unknown) {
  if (typeof s !== 'string' || typeof actual !== 'string' || actual.length > s.length) return false;
  let open = 0;
  let unmatched = 0;
  let matched = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') open++;
    if (ch === ')') {
      if (open) open--;
      else unmatched++;
    }
    if (matched < actual.length && ch === actual[matched]) matched++;
    else if (ch !== '(' && ch !== ')') return false;
  }
  if (matched !== actual.length || actual.length !== s.length - open - unmatched) return false;
  let balance = 0;
  for (const ch of actual) {
    if (ch === '(') balance++;
    if (ch === ')' && --balance < 0) return false;
  }
  return balance === 0;
}

const peak: Checker = ({ nums }, _expected, actual) => integers(nums) && typeof actual === 'number' && Number.isInteger(actual) &&
  actual >= 0 && actual < nums.length && nums[actual]! > (nums[actual - 1] ?? -Infinity) && nums[actual]! > (nums[actual + 1] ?? -Infinity);

const longestPalindrome: Checker = ({ s }, expected, actual) => typeof s === 'string' &&
  typeof expected === 'string' && typeof actual === 'string' && actual.length === expected.length && s.includes(actual) &&
  [...actual].reverse().join('') === actual;

const minimumWindow: Checker = ({ s, t }, expected, actual) => {
  if (typeof s !== 'string' || typeof t !== 'string' || typeof expected !== 'string' || typeof actual !== 'string' ||
    actual.length !== expected.length || !s.includes(actual)) return false;
  if (expected === '') return true;
  const available = frequencies(actual);
  return [...frequencies(t)].every(([ch, count]) => (available.get(ch) ?? 0) >= count);
};

const cloneGraph: Checker = ({ adjList }, _expected, actual) => Array.isArray(adjList) && Array.isArray(actual) &&
  actual.length === adjList.length && adjList.every((row, i) => {
    const neighbors: unknown = actual[i];
    if (!integers(row) || !integers(neighbors) || row.length !== neighbors.length) return false;
    const counts = frequencies(neighbors);
    return [...frequencies(row)].every(([label, count]) => counts.get(label) === count);
  });

const topFrequent: Checker = ({ nums, k }, _expected, actual) => {
  if (!integers(nums) || !integers(actual) || actual.length !== k || new Set(actual).size !== actual.length) return false;
  const counts = frequencies(nums);
  let cutoff = Infinity;
  for (const value of actual) {
    const count = counts.get(value);
    if (!count) return false;
    cutoff = Math.min(cutoff, count);
    counts.delete(value);
  }
  return [...counts.values()].every((count) => count <= cutoff);
};

const closestPoints: Checker = ({ points, k }, _expected, actual) => {
  if (!pairs(points) || !pairs(actual) || actual.length !== k) return false;
  const distance = ([x, y]: [number, number]) => BigInt(x) ** 2n + BigInt(y) ** 2n;
  const available = frequencies(points.map(String));
  let cutoff = 0n;
  for (const point of actual) {
    const key = String(point);
    const count = available.get(key) ?? 0;
    if (!count) return false;
    available.set(key, count - 1);
    const squared = distance(point);
    if (squared > cutoff) cutoff = squared;
  }
  return points.every((point) => !available.get(String(point)) || distance(point) >= cutoff);
};

const smallestPairs: Checker = ({ nums1, nums2, k }, _expected, actual) => {
  if (!integers(nums1) || !integers(nums2) || typeof k !== 'number' || !Number.isSafeInteger(k) ||
    !pairs(actual) || actual.length !== Math.min(k, nums1.length * nums2.length)) return false;
  if (actual.length === 0) return true;
  const left = frequencies(nums1);
  const right = frequencies(nums2);
  const used = new Map<string, number>();
  let cutoff = -Infinity;
  let below = 0;
  for (const [a, b] of actual) {
    const key = a + ',' + b;
    const count = (used.get(key) ?? 0) + 1;
    if (count > (left.get(a) ?? 0) * (right.get(b) ?? 0)) return false;
    used.set(key, count);
    cutoff = Math.max(cutoff, a + b);
  }
  // Count all index pairs with a strictly smaller sum using the sorted input arrays.
  let width = nums2.length;
  for (const a of nums1) {
    while (width > 0 && a + nums2[width - 1]! >= cutoff) width--;
    below += width;
    if (below >= actual.length) return false;
  }
  return actual.filter(([a, b]) => a + b < cutoff).length === below;
};

const sudoku: Checker = ({ board }, _expected, actual) => {
  if (!Array.isArray(board) || board.length !== 9 || !Array.isArray(actual) || actual.length !== 9) return false;
  const columns = Array.from({ length: 9 }, () => new Set<string>());
  const boxes = Array.from({ length: 9 }, () => new Set<string>());
  for (let r = 0; r < 9; r++) {
    const given: unknown = board[r];
    const row: unknown = actual[r];
    if (!Array.isArray(given) || given.length !== 9 || !Array.isArray(row) || row.length !== 9) return false;
    const seen = new Set<string>();
    for (let c = 0; c < 9; c++) {
      const cell: unknown = row[c];
      const box = boxes[Math.floor(r / 3) * 3 + Math.floor(c / 3)]!;
      const column = columns[c]!;
      if (typeof cell !== 'string' || !/^[1-9]$/.test(cell) || (given[c] !== '.' && given[c] !== cell) ||
        seen.has(cell) || column.has(cell) || box.has(cell)) return false;
      seen.add(cell);
      column.add(cell);
      box.add(cell);
    }
  }
  return true;
};

const decimal: Checker = (_input, expected, actual) => typeof expected === 'number' && typeof actual === 'number' &&
  Number.isFinite(expected) && Number.isFinite(actual) && Math.abs(expected - actual) <= 1e-5;

export const checkers = Object.freeze({
  'alien-dictionary': alienOrder,
  'clone-graph': cloneGraph,
  'course-schedule-ii': courseOrder,
  'decimal-1e-5': decimal,
  'find-k-pairs-with-smallest-sums': smallestPairs,
  'find-peak-element': peak,
  'k-closest-points-to-origin': closestPoints,
  'longest-palindromic-substring': longestPalindrome,
  'minimum-remove-valid-parentheses': minimumParentheses,
  'minimum-window-substring': minimumWindow,
  'reorganize-string': reorganized,
  'sudoku-solver': sudoku,
  'top-k-frequent-elements': topFrequent,
} satisfies Record<string, Checker>);

export function findChecker(name: string): Checker | undefined {
  return Object.hasOwn(checkers, name) ? checkers[name as keyof typeof checkers] : undefined;
}

export const checkerName = z.string().refine((name) => findChecker(name) !== undefined, 'Unknown answer checker. Use a registered checker name.');
