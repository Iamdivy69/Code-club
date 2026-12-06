import type { Prisma } from '@prisma/client';
import type { ExecutionPolicy } from '../src/modules/practice/execution-policy.js';
import { lockProblemPins } from '../src/modules/practice/visibility.js';
import { backfillRoadmapProgress, lockRoadmap } from '../src/modules/roadmap/progress.js';
import { roadmapProblemFields, roadmapProblemForUniversity, updateChapterTotal } from '../src/modules/roadmap/roadmap.js';

// Keep DSA V2 chapter names and order. Each slug is chosen for the pattern in
// its chapter. List positions stay stable when a problem has not been released.
const chapters = [
  ['Learn the Basics', [
    'count-above', 'first-decrease', 'reverse-integer', 'palindrome-number', 'happy-number', 'count-primes',
  ]],
  ['Sorting Techniques', ['sort-colors', 'largest-number', 'count-smaller-numbers-after-self']],
  ['Arrays \u2014 Easy to Hard', [
    'move-zeroes', 'rotate-array', 'missing-number', 'two-sum', 'majority-element', 'maximum-subarray',
    'best-time-to-buy-and-sell-stock', 'next-permutation', 'product-of-array-except-self', 'merge-intervals', 'first-missing-positive',
  ]],
  ['Binary Search', [
    'binary-search', 'first-failing-reading', 'first-bad-version', 'find-peak-element', 'search-in-rotated-sorted-array',
    'find-minimum-in-rotated-sorted-array', 'koko-eating-bananas', 'median-of-two-sorted-arrays',
  ]],
  ['Strings \u2014 Basic to Medium', [
    'reverse-string', 'letter-transitions', 'shared-prefix-length', 'longest-common-prefix', 'valid-anagram',
    'valid-palindrome', 'is-palindrome', 'string-to-integer-atoi', 'count-and-say',
  ]],
  ['Linked List', [
    'middle-of-the-linked-list', 'reverse-linked-list', 'linked-list-cycle', 'merge-two-sorted-lists',
    'remove-nth-node-from-end', 'intersection-of-two-linked-lists', 'palindrome-linked-list', 'add-two-numbers', 'reverse-nodes-in-k-group',
  ]],
  ['Recursion', [
    'pow-x-n', 'subsets', 'subsets-ii', 'combination-sum', 'combination-sum-ii', 'permutations',
    'generate-parentheses', 'word-search', 'n-queens', 'sudoku-solver',
  ]],
  ['Bit Manipulation', [
    'single-number', 'number-of-1-bits', 'power-of-two', 'counting-bits', 'reverse-bits',
    'single-number-ii', 'single-number-iii', 'bitwise-and-numbers-range',
  ]],
  ['Stacks and Queues', [
    'valid-parentheses', 'min-stack', 'implement-stack-using-queues', 'implement-queue-using-stacks', 'undo-counter',
    'next-greater-element-i', 'daily-temperatures', 'decode-string', 'largest-rectangle-in-histogram', 'lru-cache',
  ]],
  ['Sliding Window & Two Pointer', [
    'strongest-window', 'minimum-size-subarray-sum', 'longest-substring-without-repeating-characters',
    'longest-repeating-character-replacement', 'permutation-in-string', 'container-with-most-water',
    'three-sum', 'trapping-rain-water', 'minimum-window-substring', 'sliding-window-maximum',
  ]],
  ['Heaps', [
    'last-stone-weight', 'kth-largest-element', 'top-k-frequent-elements', 'k-closest-points-to-origin',
    'merge-k-sorted-lists', 'find-median-from-data-stream',
  ]],
  ['Greedy Algorithms', [
    'jump-game', 'jump-game-ii', 'boats-to-save-people', 'gas-station', 'non-overlapping-intervals',
    'minimum-arrows-burst-balloons', 'partition-labels', 'candy',
  ]],
  ['Binary Trees', [
    'maximum-depth-of-binary-tree', 'same-tree', 'invert-binary-tree', 'binary-tree-level-order-traversal',
    'diameter-of-binary-tree', 'binary-tree-right-side-view', 'construct-binary-tree-from-preorder-inorder',
    'path-sum-ii', 'maximum-width-of-binary-tree', 'serialize-deserialize-binary-tree',
  ]],
  ['Binary Search Trees', ['validate-binary-search-tree', 'lowest-common-ancestor-of-bst', 'kth-smallest-element-in-bst', 'binary-search-tree-iterator']],
  ['Graphs', [
    'flood-fill', 'clone-graph', 'number-of-islands', 'rotting-oranges', 'number-of-connected-components', 'course-schedule',
    'course-schedule-ii', 'network-delay-time', 'min-cost-to-connect-all-points', 'word-ladder', 'alien-dictionary',
  ]],
  ['Dynamic Programming', [
    'fibonacci-number', 'climbing-stairs', 'house-robber', 'unique-paths', 'minimum-path-sum',
    'partition-equal-subset-sum', 'coin-change', 'longest-increasing-subsequence', 'longest-common-subsequence',
    'word-break', 'edit-distance', 'burst-balloons',
  ]],
  ['Tries', ['implement-trie', 'implement-trie-ii', 'design-add-search-words', 'map-sum-pairs', 'maximum-xor-of-two-numbers', 'word-search-ii']],
  ['Advanced Strings', ['group-anagrams', 'longest-palindromic-substring', 'longest-valid-parentheses', 'wildcard-matching', 'regular-expression-matching']],
] as const;

export async function seedRoadmap(tx: Prisma.TransactionClient, policy: ExecutionPolicy) {
  await lockRoadmap(tx, true);
  const slugs = chapters.flatMap(([, slugs]) => [...slugs]);
  await lockProblemPins(tx, slugs);
  const existing = await tx.roadmapChapter.findMany({
    select: { id: true, order: true, title: true, problems: { select: { order: true, problemId: true } } },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
  });
  const available = await tx.problem.findMany({ where: { slug: { in: slugs },
    ...roadmapProblemForUniversity(null, policy) }, select: roadmapProblemFields });
  const bySlug = new Map(available.map(problem => [problem.slug, problem]));
  const linked = new Set(existing.flatMap(chapter => chapter.problems.map(item => item.problemId)));
  const added: string[] = [];
  let createdChapters = 0;
  for (const [index, [title, slugs]] of chapters.entries()) {
    const order = index + 1;
    // Identify a seeded chapter by title first: another chapter may already occupy the numeric
    // slot (the repository fixture does), and keying only by order silently skips this chapter.
    let saved = existing.find(chapter => chapter.title === title);
    if (!saved) {
      // Take the DSA V2 slot when free, otherwise the next free slot after it, so the seeded
      // chapters keep their relative order instead of moving behind unrelated chapters.
      const taken = new Set(existing.map(chapter => chapter.order));
      let targetOrder = order;
      while (taken.has(targetOrder)) targetOrder++;
      const created = await tx.roadmapChapter.create({ data: { order: targetOrder, title }, select: { id: true } });
      saved = { id: created.id, order: targetOrder, title, problems: [] };
      existing.push(saved);
      createdChapters++;
    }
    const occupied = new Set(saved.problems.map(item => item.order));
    const items = slugs.flatMap((slug, position) => {
      const problem = bySlug.get(slug);
      const order = position + 1;
      if (!problem || occupied.has(order) || linked.has(problem.id)) return [];
      linked.add(problem.id);
      return [{ chapterId: saved.id, order, problemId: problem.id, title: problem.title, topic: problem.topic, difficulty: problem.difficulty }];
    });
    if (items.length) {
      const rows = await tx.roadmapProblem.createManyAndReturn({ data: items, select: { id: true } });
      added.push(...rows.map(({ id }) => id));
    }
    await updateChapterTotal(tx, saved.id);
  }
  const progressUpdated = await backfillRoadmapProgress(tx, added);
  return { chaptersCreated: createdChapters, itemsCreated: added.length, progressUpdated };
}
