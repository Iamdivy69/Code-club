import { describe, expect, it } from 'vitest';
import { findChecker } from '../src/modules/practice/checkers.js';
import { evaluateSource } from '../src/modules/practice/evaluation.js';

type VisibleCase = { input: Record<string, unknown>; expectedOutput: unknown };
type Fixture = { slug: string; checker: string; visible: VisibleCase[]; wrong: unknown[]; alternate?: [Record<string, unknown>, unknown, unknown] };
// These are the visible fixtures for the audited catalogue contracts.
const fixtures: Fixture[] = [
  { slug: "alien-dictionary", checker: "alien-dictionary", visible: [
    {"input":{"words":["wrt","wrf","er","ett","rftt"]},"expectedOutput":"wertf"},
    {"input":{"words":["z","x"]},"expectedOutput":"zx"},
    {"input":{"words":["z","x","z"]},"expectedOutput":""},
  ], wrong: ["x","ba",""], alternate: [{"words":["ab","ac"]},"abc","bac"] },
  { slug: "clone-graph", checker: "clone-graph", visible: [
    {"input":{"adjList":[[2,4],[1,3],[2,4],[1,3]]},"expectedOutput":[[2,4],[1,3],[2,4],[1,3]]},
    {"input":{"adjList":[[]]},"expectedOutput":[[]]},
    {"input":{"adjList":[]},"expectedOutput":[]},
  ], wrong: [[],[[2,2],[1],[1]],[[1],[1,3],[1,3],[2,4]]], alternate: [{"adjList":[[2,3],[1],[1]]},[[2,3],[1],[1]],[[3,2],[1],[1]]] },
  { slug: "course-schedule-ii", checker: "course-schedule-ii", visible: [
    {"input":{"numCourses":2,"prerequisites":[[1,0]]},"expectedOutput":[0,1]},
    {"input":{"numCourses":4,"prerequisites":[[1,0],[2,1],[3,2]]},"expectedOutput":[0,1,2,3]},
    {"input":{"numCourses":1,"prerequisites":[]},"expectedOutput":[0]},
  ], wrong: [[],[1,0],[0,0]], alternate: [{"numCourses":3,"prerequisites":[[2,0]]},[0,1,2],[1,0,2]] },
  { slug: "find-k-pairs-with-smallest-sums", checker: "find-k-pairs-with-smallest-sums", visible: [
    {"input":{"nums1":[1,7,11],"nums2":[2,4,6],"k":3},"expectedOutput":[[1,2],[1,4],[1,6]]},
    {"input":{"nums1":[1,1,2],"nums2":[1,2,3],"k":2},"expectedOutput":[[1,1],[1,1]]},
  ], wrong: [[[1,2],[1,2],[1,6]],[[1,2],[1,4],[7,2]]], alternate: [{"nums1":[1,2],"nums2":[2,3],"k":2},[[1,2],[1,3]],[[1,2],[2,2]]] },
  { slug: "find-peak-element", checker: "find-peak-element", visible: [
    {"input":{"nums":[1,2,3,1]},"expectedOutput":2},
    {"input":{"nums":[1,2,1,3,5,6,4]},"expectedOutput":5},
    {"input":{"nums":[1]},"expectedOutput":0},
  ], wrong: [0,3,-1,2.5,"2"], alternate: [{"nums":[1,2,1,3,5,6,4]},5,1] },
  { slug: "k-closest-points-to-origin", checker: "k-closest-points-to-origin", visible: [
    {"input":{"points":[[1,3],[-2,2]],"k":1},"expectedOutput":[[-2,2]]},
    {"input":{"points":[[3,3],[5,-1],[-2,4]],"k":2},"expectedOutput":[[3,3],[-2,4]]},
    {"input":{"points":[[0,1],[1,0]],"k":2},"expectedOutput":[[0,1],[1,0]]},
  ], wrong: [[[1,3]],[[2,-2]],[]], alternate: [{"points":[[-1,1],[1,-1]],"k":1},[[-1,1]],[[1,-1]]] },
  { slug: "longest-palindromic-substring", checker: "longest-palindromic-substring", visible: [
    {"input":{"s":"babad"},"expectedOutput":"bab"},
    {"input":{"s":"cbbd"},"expectedOutput":"bb"},
    {"input":{"s":"a"},"expectedOutput":"a"},
  ], wrong: ["b","bba","dad",""], alternate: [{"s":"babad"},"bab","aba"] },
  { slug: "minimum-remove-valid-parentheses", checker: "minimum-remove-valid-parentheses", visible: [
    {"input":{"s":"lee(t(c)o)de)"},"expectedOutput":"lee(t(c)o)de"},
    {"input":{"s":"a)b(c)d"},"expectedOutput":"ab(c)d"},
    {"input":{"s":"))(("},"expectedOutput":""},
  ], wrong: ["leet(c)ode","lee(t(c)o)de)","lee(t(c)x)de",""], alternate: [{"s":"()())()"},"()()()","(())()"] },
  { slug: "minimum-window-substring", checker: "minimum-window-substring", visible: [
    {"input":{"s":"ADOBECODEBANC","t":"ABC"},"expectedOutput":"BANC"},
    {"input":{"s":"a","t":"a"},"expectedOutput":"a"},
    {"input":{"s":"a","t":"aa"},"expectedOutput":""},
  ], wrong: ["B","BOTT","CODE",""], alternate: [{"s":"ABBA","t":"AB"},"AB","BA"] },
  { slug: "reorganize-string", checker: "reorganize-string", visible: [
    {"input":{"s":"aab"},"expectedOutput":"aba"},
    {"input":{"s":"aaab"},"expectedOutput":""},
    {"input":{"s":"a"},"expectedOutput":"a"},
  ], wrong: ["aab","abb","ab",""], alternate: [{"s":"aabb"},"abab","baba"] },
  { slug: "sudoku-solver", checker: "sudoku-solver", visible: [
    {"input":{"board":[["5","3",".",".","7",".",".",".","."],["6",".",".","1","9","5",".",".","."],[".","9","8",".",".",".",".","6","."],["8",".",".",".","6",".",".",".","3"],["4",".",".","8",".","3",".",".","1"],["7",".",".",".","2",".",".",".","6"],[".","6",".",".",".",".","2","8","."],[".",".",".","4","1","9",".",".","5"],[".",".",".",".","8",".",".","7","9"]]},"expectedOutput":[["5","3","4","6","7","8","9","1","2"],["6","7","2","1","9","5","3","4","8"],["1","9","8","3","4","2","5","6","7"],["8","5","9","7","6","1","4","2","3"],["4","2","6","8","5","3","7","9","1"],["7","1","3","9","2","4","8","5","6"],["9","6","1","5","3","7","2","8","4"],["2","8","7","4","1","9","6","3","5"],["3","4","5","2","8","6","1","7","9"]]},
  ], wrong: [[],[["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"],["1","1","1","1","1","1","1","1","1"]]] },
  { slug: "top-k-frequent-elements", checker: "top-k-frequent-elements", visible: [
    {"input":{"nums":[1,1,1,2,2,3],"k":2},"expectedOutput":[1,2]},
    {"input":{"nums":[1],"k":1},"expectedOutput":[1]},
    {"input":{"nums":[4,4,2,2,3],"k":2},"expectedOutput":[4,2]},
  ], wrong: [[1,3],[1,1],[1,9],[]], alternate: [{"nums":[5,5,2,3],"k":2},[5,2],[3,5]] },
  { slug: "maximum-average-subarray", checker: "decimal-1e-5", visible: [
    {"input":{"nums":[1,12,-5,-6,50,3],"k":4},"expectedOutput":12.75},
    {"input":{"nums":[5],"k":1},"expectedOutput":5},
    {"input":{"nums":[0,1,1,3,3],"k":4},"expectedOutput":2},
  ], wrong: [13,"12.75",null], alternate: [{},12.75,12.750001] },
  { slug: "pow-x-n", checker: "decimal-1e-5", visible: [
    {"input":{"x":2,"n":10},"expectedOutput":1024},
    {"input":{"x":2,"n":-2},"expectedOutput":0.25},
    {"input":{"x":2,"n":0},"expectedOutput":1},
  ], wrong: [0,1024.01,"1024"], alternate: [{},9.261,9.261001] },
];

describe.each(fixtures)('$slug checker', ({ checker, visible, wrong, alternate }) => {
  const validate = findChecker(checker)!;

  it('accepts every visible reference output', () => {
    for (const { input, expectedOutput } of visible) expect(validate(input, expectedOutput, expectedOutput)).toBe(true);
  });

  it('rejects wrong answers', () => {
    const { input, expectedOutput } = visible[0]!;
    for (const actual of wrong) expect(validate(input, expectedOutput, actual)).toBe(false);
  });

  if (alternate) it('accepts a different valid answer', () => expect(validate(...alternate)).toBe(true));
});

it('requires malformed output to fail even when the checker allows an empty answer', async () => {
  const suite = { functionName: 'reorganize', parameterOrder: ['s'], comparisonMode: 'EXACT' as const, checker: 'reorganize-string' };
  const test = { position: 0, hidden: false, inputJson: '{"s":"aaab"}', expectedOutputJson: '""' };
  const evaluateOutput = (stdout: string) => evaluateSource(async () => ({
    status: 3, stdout, stderr: '', compileOutput: '', time: null, memory: null,
  }), suite, test, '', 'javascript');
  expect((await evaluateOutput('')).verdict).toBe('WRONG_ANSWER');
  expect((await evaluateOutput('""')).verdict).toBe('ACCEPTED');
});

it('accepts empty orders only for an empty or inconsistent dependency graph', () => {
  const courses = findChecker('course-schedule-ii')!;
  expect(courses({ numCourses: 3, prerequisites: [[0, 1], [1, 0]] }, [], [])).toBe(true);
  expect(courses({ numCourses: 3, prerequisites: [[1, 0]] }, [], [])).toBe(false);
  const alien = findChecker('alien-dictionary')!;
  expect(alien({ words: ['abc', 'ab'] }, '', '')).toBe(true);
  expect(alien({ words: ['abc', 'ab'] }, '', 'abc')).toBe(false);
  expect(alien({ words: ['a', 'b', 'a'] }, '', '')).toBe(true);
});


it('accepts different Sudoku solutions for an underconstrained grid and preserves clues', () => {
  const visible = fixtures.find(({ slug }) => slug === 'sudoku-solver')!.visible[0]!;
  const original = visible.expectedOutput as string[][];
  const swapped = original.map((row) => row.map((digit) => digit === '1' ? '2' : digit === '2' ? '1' : digit));
  const board = Array.from({ length: 9 }, () => Array<string>(9).fill('.'));
  const validate = findChecker('sudoku-solver')!;
  expect(validate({ board }, original, swapped)).toBe(true);
  expect(validate(visible.input, original, swapped)).toBe(false);
});
