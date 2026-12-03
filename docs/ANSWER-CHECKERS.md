# Answer checkers

Set the optional `meta.comparisonMode` or `meta.checker` in a [teacher problem bundle](TEACHER-PROBLEM-IMPORT.md). The same rules apply to Run, Submit, and catalogue verification.

| Comparison mode | How results are compared |
| --- | --- |
| `exact` (default) | Return the expected value with array elements in order. |
| `unordered` | The outer list may be reordered. The order inside each element still matters. |
| `unordered-nested` | Both the outer list and each immediate inner list may be reordered. Deeper arrays retain their order. |

Both unordered modes count duplicate values. For example, `[[2, 1], [3]]` matches `[[3], [1, 2]]` only with `unordered-nested`. Use `unordered` for a list of paths, permutations, or coordinates whose internal order matters.

A registered `checker` takes precedence over `comparisonMode` and requires valid JSON output. Use a checker only with the matching input keys and result type. Continue to provide one correct expected answer for each case. The longest-palindrome and minimum-window checkers use the expected answer to determine the optimal length, and `decimal-1e-5` uses the expected numeric value. The importer rejects unknown checker names.

| Checker | Required input keys | Result |
| --- | --- | --- |
| `alien-dictionary` | `words` | Alphabet order or the empty string for an inconsistent dictionary. |
| `clone-graph` | `adjList` | Adjacency lists in node label order. |
| `course-schedule-ii` | `numCourses`, `prerequisites` | Course order or an empty array for a cycle. |
| `decimal-1e-5` | Uses the provided expected value. | Number within an absolute error of 0.00001. |
| `find-k-pairs-with-smallest-sums` | Sorted `nums1` and `nums2`, `k` | Pairs from the two arrays in that order. |
| `find-peak-element` | `nums` | Zero-based peak index. |
| `k-closest-points-to-origin` | `points`, `k` | Points as ordered coordinate pairs. |
| `longest-palindromic-substring` | `s` | A longest palindromic substring. |
| `minimum-remove-valid-parentheses` | `s` | A balanced string after the fewest parenthesis removals. |
| `minimum-window-substring` | `s`, `t` | A shortest covering substring, or the empty string if none exists. |
| `reorganize-string` | `s` | A rearrangement or the empty string when impossible. |
| `sudoku-solver` | `board` | A completed 9-by-9 grid of digit strings. |
| `top-k-frequent-elements` | `nums`, `k` | The k distinct most frequent values. |

## Catalogue changes

| Slug | Mode or checker | Reason |
| --- | --- | --- |
| accounts-merge | `unordered` | Account groups can move while the name and sorted emails within each group stay in order. |
| alien-dictionary | checker `alien-dictionary` | Any complete alphabet order that respects the word list is valid. |
| clone-graph | checker `clone-graph` | Each node keeps its label and neighbor multiset but may enumerate its neighbors in any order. |
| combination-sum-ii | `unordered-nested` | The combinations and the numbers within each combination may be reordered. |
| course-schedule-ii | checker `course-schedule-ii` | Any complete topological order is valid. |
| find-all-duplicates-in-array | `unordered` | The duplicate values may be reported in any order. |
| find-k-pairs-with-smallest-sums | checker `find-k-pairs-with-smallest-sums` | Different pairs may have the same cutoff sum. |
| find-peak-element | checker `find-peak-element` | Any qualifying peak index is valid. |
| four-sum | `unordered-nested` | The quadruplets and the numbers within each quadruplet may be reordered. |
| generate-parentheses | `unordered` | The list of balanced strings can be returned in any order. |
| interval-list-intersections | `unordered` | The intersection intervals may be reordered while their endpoints stay in order. |
| k-closest-points-to-origin | checker `k-closest-points-to-origin` | Different points may have the same cutoff distance. |
| letter-combinations-phone-number | `unordered` | The combinations can be returned in any order. |
| longest-palindromic-substring | checker `longest-palindromic-substring` | Different palindromes can share the optimal length. |
| maximum-average-subarray | checker `decimal-1e-5` | Equivalent floating-point calculations can differ in their final digits. |
| merge-intervals | `unordered` | The merged intervals may be reordered while their endpoints stay in order. |
| minimum-remove-valid-parentheses | checker `minimum-remove-valid-parentheses` | Different minimum-deletion choices can yield balanced strings. |
| minimum-window-substring | checker `minimum-window-substring` | Different windows can share the optimal length. |
| n-queens | `unordered` | Solutions may be reordered while each board keeps its row order. |
| pacific-atlantic-water-flow | `unordered` | Coordinates may be reordered while each coordinate stays in row-column order. |
| palindrome-partitioning | `unordered` | Partitions may be reordered while each partition preserves the original substring order. |
| path-sum-ii | `unordered` | Paths may be reordered while each path stays in root-to-leaf order. |
| pow-x-n | checker `decimal-1e-5` | Equivalent floating-point calculations can differ in their final digits. |
| reorganize-string | checker `reorganize-string` | Different permutations can avoid adjacent equal characters. |
| subsets-ii | `unordered-nested` | The subsets and the numbers within each subset may be reordered. |
| sudoku-solver | checker `sudoku-solver` | Any completed grid that respects the clues and Sudoku rules is valid. |
| top-k-frequent-elements | checker `top-k-frequent-elements` | Different values may have the same cutoff frequency. |
| two-sum | `unordered` | The two distinct zero-based indices may be returned in either order. |
| word-search-ii | `unordered` | Found words may be returned in any order. |

Group Anagrams, Subsets, Three Sum, and Combination Sum use count-returning contracts. All Paths From Source to Target, Find All Anagrams in a String, Permutations, Permutations II, and Single Number III already use `unordered`. Random Pick with Weight uses its existing statistical judge.
