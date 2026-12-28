/** Kurzfassung von Spec 03 für Assistenten (`get_notation_help`). Bei Änderungen am Parser mitpflegen. */
export const NOTATION_HELP = `# Eigenhand text notation

The text is set in the user's handwriting. Write plain text; line breaks inside a paragraph are kept, a blank line starts a new paragraph.

## Blocks
- "# Title" large heading, "## Title" underlined heading
- "- item" bullet list, "1. item" numbered list (flat, no nesting)
- "a) text" at the start of a line: labelled sub-task
- "---" horizontal line
- ">>" alone on a line: page break

## Inline
- "__text__" underline, "~~text~~" strike through
- Bold and italic do not exist in handwriting: ** and * markers are removed, the text stays.
- Avoid tables, links, code blocks and HTML; they are flattened to text. Avoid emoji: there are no strokes for them.
- A backslash keeps a character literal: \\$ \\_ \\# \\/ \\:

## Math, everyday notation (recognised automatically, no delimiters)
- 3/4 stacked fraction (no spaces), 1 3/4 mixed number, (a+b)/2
- 2^3, x^(n+1) exponents; x_1, a_(n) indices
- sqrt(9) square root, root(3, 8) cube root
- * becomes ·, 12 : 3 division, <= >= != ~= relations, -> => arrows, pi
- German decimal comma: 12,5

## Math, LaTeX subset
- $...$ inline, $$...$$ on its own line for a centred formula
- Supported: \\frac \\dfrac ^ _ \\sqrt \\sqrt[n] \\cdot \\times \\div \\pm \\mp \\le \\ge \\ne \\approx \\equiv \\rightarrow \\Rightarrow Greek letters \\sum \\int \\infty \\left( \\right) \\text \\overline \\underline \\angle \\perp \\parallel \\degree
- Not supported: environments such as \\begin{aligned} or matrices. Use one formula per line instead.

## Written arithmetic
One calculation per block, one character per square, aligned with spaces. Nothing is computed, write every row including the result.
\`\`\`rechnen
  345
+ 128
-----
  473
\`\`\`
`;
