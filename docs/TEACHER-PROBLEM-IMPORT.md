# Import a teacher problem

## Problem Bank

Open **Competitions > Problem Bank** as an approved teacher with a verified email, or use **Administration > Problem Bank** as an administrator. [Download the JSON bundle template](../frontend/public/problem-bank-template.json). Upload a single problem or an array of up to 50 problems. The API accepts up to 2 MiB including the wrapper. Preview reports each row, and **Import valid problems** saves each valid row as an owner-only draft.

Use the bundle fields below with at least five hidden tests per problem. Display examples use a JSON object or named arguments such as `word = "Blue sky"`. Their inputs and outputs must match public tests. You can include `referenceSolutions` as an optional object keyed by the languages for which you provide solution source.

Select **Verify** to run the test drivers for each starter and judge every supplied reference solution against the full suite. The language results show the outcome and duration. Publishing requires a passing reference verification. Approved teachers and university administrators can publish their own drafts to their university. Super administrators can publish their own drafts platform-wide.

**Edit tests** saves a new draft version and queues verification. It accepts revised examples, public tests and hidden tests, using the original signature. Unpublishing removes a problem from catalogues and pickers. Participants can still use the pinned version through an active contest, class assignment or skills test. To preserve that version, test edits are blocked while an event holds an open pin.

## Earlier imports

Open **Competitions → My problems** with a verified teacher or organizer account. Choose a UTF-8 `.json` file or paste its contents. **Check** previews the languages and test counts for each bundle. **Import** saves the whole batch when every bundle passes and every slug is available.

Open an imported problem from **My problems** to Run the visible tests and Submit against the full suite. Your private problems appear as **Mine** in the scheduled contest picker. Contest participants can solve them through the contest. A super admin can approve a problem for public practice after any open competition or unfinished assessment using it has ended. You can delete a private problem until a competition or assessment uses it.

## Download the template

Use **Download template** on **My problems**, or download [Count vowels](../frontend/public/teacher-problem-template.json). It includes visible and hidden cases and starters in Python, Java, C++, C, JavaScript and TypeScript. Change the slug, prompt, expected results and starter declarations for your own exercise.

## Bundle fields

A file contains one object or an array of 1–20 objects. Each object has these fields.

| Field | Meaning |
| --- | --- |
| `meta.slug` | Globally unique identifier used in the solver URL. Use 3–200 lowercase letters, digits and single hyphens between segments. |
| `meta.title` | Problem name, 3–120 characters. |
| `meta.topic` | Topic label, 2–50 characters. |
| `meta.difficulty` | Exactly `Easy`, `Medium` or `Hard`. |
| `meta.functionName` | Exact function, method or design class name across starters. |
| `meta.comparisonMode` | Optional. `exact` is the default. `unordered` ignores outer list order. `unordered-nested` also ignores order within each immediate inner list. Both count duplicates. |
| `meta.checker` | Optional registered validator for problems with multiple valid answers. See [Answer checkers](ANSWER-CHECKERS.md) for supported names and input keys. |
| `meta.operationSequence` | Optional. Use `{"enabled":true,"resultMode":"all"}` for a class-design exercise or omit it for a function exercise. See the class example below. |
| `meta.returnType` | Optional object of return-type overrides keyed by language. Java and C++ inference use the supplied type spelling in place of the method’s declared return type. Omit this for ordinary typed declarations. Class-design methods use their own declared return types. |
| `meta.id` | Optional positive integer accepted for compatibility with folder metadata. CodeClub assigns its own database ID. |
| `description` | Markdown problem statement, 10–10,000 characters. |
| `constraints` | Array of up to 20 strings, each at most 250 characters. Use stylistically plain text and use an empty array when there are none. |
| `hints` | Array of up to eight strings in display order, each at most 1,000 characters. Use an empty array when there are none. |
| `editorial` | Optional Markdown explanation of one approach, up to 12,000 characters. A reference solution is unnecessary. |
| `examples` | Array of objects with string `input` and `output` fields and optional string `explanation`. This is display text for the bundle and does not define judge cases. Include any prose examples you want shown in the solver in `description`. |
| `testcases` | 1–10 visible tests. Each contains an `input` object and a JSON `expectedOutput`. These cases appear in the solver and Run uses them by default. |
| `hiddenTestcases` | 1–15 tests with the same shape. Submit judges these alongside the visible cases. The solver never returns their inputs or expected outputs. |
| `starter` | Object with source strings keyed by `python`, `java`, `cpp`, `c`, `javascript` or `typescript`. Each string can contain up to 50,000 characters. Include a typed Java or C++ declaration so CodeClub can infer the shared signature. |

Visibility follows the import and approval workflow. Omit `meta.visibility`. The API accepts a body of up to 2 MiB including its JSON wrapper. Keep a little space below 2 MiB in each file or split larger imports.

## Function-style problems

The first visible case’s input keys set the argument order. Match that order in every starter. Every visible and hidden case must use the same keys. For a function with no arguments use `"input": {}`. Supply typed JSON values in tests. For example, use `"expectedOutput": 2` for an integer and `"expectedOutput": "2"` for a string.

- **Java and C++** use typed methods inside `class Solution`. Give the method the exact `meta.functionName`. Use `std::vector<int>` or `int[]` for integer arrays, for example. C++ is checked first for signature inference, then Java.
- **Python** can use a top-level `def` or a method in a class. **JavaScript and TypeScript** use a named function declaration. Use the same name and argument order as the typed starter.
- **C** uses a function with the exact name. Arrays add native size arguments. A one-dimensional integer input uses `int* values, int size`. A matrix uses a data pointer, row count and column-size array. Returning an array also takes a result-size pointer. Returning a matrix takes result-size and column-size output pointers. Strings use `char*`, trees use `TreeNode*` and lists use `ListNode*`.
- The judge creates standard tree, list and graph node definitions for you. Use the native node type names in your signature and leave duplicate node definitions out of starters.

| Supported type | JSON value and declaration notes |
| --- | --- |
| `int`, `uint32`, `long` | Integers. `int` is signed 32-bit, `uint32` is unsigned 32-bit and `long` uses the JSON safe-integer range. Use `uint32_t` in C or C++ and `long long` for C/C++ 64-bit values. |
| `double`, `bool`, `char`, `string` | JSON number, boolean, single ASCII character and string, respectively. Java uses `boolean` and `String`. |
| `int[]`, `int[][]`, `char[]`, `char[][]`, `string[]`, `string[][]` | Arrays or arrays of arrays of the matching JSON value. Java supports matching arrays and recognized list types. C++ uses vectors. |
| `TreeNode` | LeetCode level order with `null` placeholders for missing children. For example, `[4,2,7,null,3]` has root 4 and places 3 at the right of 2. Use `[]` for an empty tree. |
| `ListNode`, `ListNode[]` | A linked list is an array of integers in order. Use `[]` for an empty list. An array of lists, such as `[[1,2],[],[3]]`, is supported as an input. |
| `GraphNode` | An adjacency list indexed from node 1. Use `Node` in native starters. |
| `void` | For a standalone function, mutate the single array, tree or list argument that represents the output. Put its final value in `expectedOutput`. |

## Class-style problems

Set `meta.functionName` to the exact class name, such as `TicketRoll`, and set `meta.operationSequence.enabled` to `true`. Include a typed Java or C++ class with a constructor and declarations for every method used in the tests. Python, JavaScript and TypeScript use a class with that name and the same methods. A C starter uses a `TicketRoll_create` function returning a `TicketRoll*` and `TicketRoll_<method>` functions that receive the instance pointer first.

The first entry in `operations` is the class name. Its matching entry in `arguments` contains the constructor arguments. Every later entry names one method and has its own argument array, including `[]` for calls with no arguments.

```json
{
  "input": {
    "operations": ["TicketRoll", "take", "remaining"],
    "arguments": [[7], [2], []]
  },
  "expectedOutput": [null, 5]
}
```

With `resultMode: "all"`, provide one output per method call, using `null` for a void method. The example assumes `take` returns void. With `resultMode: "returningOnly"`, omit outputs for void methods and use `[5]`. Omit a constructor result in either mode.

## Common errors

| Check report | What to fix |
| --- | --- |
| Invalid or already used `meta.slug` | Give each bundle a valid unique slug. Also check for duplicates in the same file. |
| Invalid field or difficulty | Use the named field’s required type or value. JSON has double-quoted keys and strings and disallows trailing commas. In the report, case and array indices begin at zero. |
| Starter signature could not be inferred | Check the Java or C++ declaration name, argument count and supported types. For classes, include the constructor and every method used in the cases. |
| Parameter keys do not match | Use the first visible case’s keys in every test, even when values differ. |
| Test is incompatible with the execution contract | Check the indicated case’s argument types and shape against the starter declarations. For classes, also check argument counts, method names and result mode. |
| Excluded language | Its starter declaration or generated driver did not match the inferred contract. Review the name, type and calling convention. Imports save the compatible languages. You need at least one. |

**Check** validates the bundle format, declarations and generated drivers. To validate behavior and expected outputs, open the imported problem and try a solution with **Run** and **Submit**.
