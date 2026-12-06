# PYQ import format

Settings → **Import PYQs** accepts a JSON array of question objects, or an object
with a `questions` array. Paste it or pick a file.

Rows are **matched to the seeded syllabus by name**, not by id. `subject`,
`chapter` and `topic` must equal the seeded strings exactly (case-sensitive,
punctuation included). A row whose chapter or topic does not match is skipped and
counted in the "skipped" total — nothing is half-imported.

To see valid names, open `src/seed/syllabus.ts`, or the Syllabus page in the app.

## Fields

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | string | no | Any stable id. Re-importing the same id replaces the row. Defaults to a timestamp id. |
| `subject` | string | yes | `Physics`, `Chemistry` or `Mathematics` |
| `chapter` | string | yes | Must match a seeded chapter name |
| `topic` | string | yes | Must match a seeded micro-topic name inside that chapter |
| `exam` | string | no | `main`, `advanced` or `archive`. Default `main` |
| `year` | number | no | Exam year |
| `shift` | string | no | e.g. `S1`, `S2` |
| `difficulty` | number | no | 1-5, default 3. Drives the speed-drill clock |
| `qtype` | string | no | `single`, `multi`, `integer`, `subjective`. Default `single` |
| `stem` | string | yes | LaTeX allowed inside `$...$` or `$$...$$` |
| `options` | string[] | no | Empty for `integer` / `subjective` |
| `answer` | string | yes | See below |
| `solution` | string | no | Full worked solution (Socratic level 3) |
| `concept` | string | no | Socratic level 1: the principle, no numbers |
| `hint` | string | no | Socratic level 2: the first step, unsolved |

### Answer encoding

- `single`: the **zero-based index** of the correct option as a string — `"0"` is A, `"2"` is C.
- `multi`: comma-separated zero-based indices — `"0,2"`. Order does not matter.
- `integer`: the numeric value as a string — `"6"`, `"-2"`. Compared numerically.
- `subjective`: free text; graded by you, not the app.

If `concept` / `hint` are omitted the Socratic panel shows empty stages, so fill
them in: they are the difference between a hint and a spoiler.

## Example

```json
[
  {
    "id": "main-2023-s1-014",
    "subject": "Physics",
    "chapter": "Kinematics",
    "topic": "Projectile motion",
    "exam": "main",
    "year": 2023,
    "shift": "S1",
    "difficulty": 3,
    "qtype": "single",
    "stem": "A ball is projected at $30^\\circ$ to the horizontal with $u = 20\\ \\text{m/s}$. Its range on level ground is:",
    "options": ["17.3 m", "34.6 m", "40.0 m", "20.0 m"],
    "answer": "1",
    "concept": "Range of a projectile on level ground, $R = u^2 \\sin 2\\theta / g$.",
    "hint": "Compute $\\sin 2\\theta$ for $\\theta = 30^\\circ$ before substituting.",
    "solution": "$\\sin 60^\\circ = 0.866$, so $R = 400(0.866)/10 \\approx 34.6\\ \\text{m}$."
  },
  {
    "id": "adv-2022-p1-003",
    "subject": "Mathematics",
    "chapter": "Vectors",
    "topic": "Vector algebra and dot product",
    "exam": "advanced",
    "year": 2022,
    "difficulty": 5,
    "qtype": "integer",
    "stem": "If $\\vec a \\cdot \\vec b = 0$ and $|\\vec a| = 2$, $|\\vec b| = 3$, then $|\\vec a \\times \\vec b|$ equals:",
    "options": [],
    "answer": "6",
    "concept": "Orthogonal vectors: the cross product magnitude is the area of the rectangle they span.",
    "hint": "Use $|\\vec a \\times \\vec b| = |\\vec a||\\vec b|\\sin\\theta$ with $\\theta = 90^\\circ$.",
    "solution": "$2 \\times 3 \\times 1 = 6$."
  }
]
```

## Notes

- **Copyright**: JEE question papers are published by NTA and the IITs. Import
  only what you have the right to store. The bundled demo questions are original
  items written for this project, not reproductions.
- **Images**: not supported in v0.1.0. Diagram-based questions need a local asset
  bundle and a `image` field; that is a roadmap item.
- **LaTeX**: escape backslashes for JSON (`\\sin`, not `\sin`).
- Bulk import of a few thousand rows is fine; each row is one `INSERT` inside a
  single persist.
