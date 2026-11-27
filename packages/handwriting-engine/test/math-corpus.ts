/**
 * Hinweis: Kein String.raw mit Nicht-ASCII-Zeichen (Bun 1.4 maskiert sie dort als \uXXXX).
 * Synthetischer Mathe-Korpus (Klasse 3–10), selbst ausgedacht, keine echten Arbeitsblätter.
 * Markup-Text mit kurzer Aufgabenstellung; Mischung aus Alltagsnotation, `$…$`, `$$…$$`
 * und ```rechnen-Blöcken (Spec 03 §4, Spec 04 §6).
 */
export interface MathTask {
  id: string;
  grade: number;
  text: string;
}

const F = "```";
const BS = "\\";

export const MATH_CORPUS: MathTask[] = [
  // ---- Grundrechenarten, Alltagsnotation
  { id: "grund-add", grade: 3, text: "Rechne aus: 245 + 178 = 423" },
  { id: "grund-mal", grade: 3, text: "Löse: 7 * 8 = 56 und 9 * 6 = 54" },
  { id: "grund-div", grade: 4, text: "Teile: 144 : 12 = 12 und 81 : 9 = 9" },
  { id: "grund-klammer", grade: 5, text: "Berechne: (12 + 8) * 3 - 4 = 56" },
  // ---- Brüche
  { id: "bruch-einfach", grade: 5, text: "Addiere: 3/4 + 1/8 = 7/8" },
  { id: "bruch-gemischt", grade: 6, text: "Wandle um: 1 3/4 = 7/4" },
  { id: "bruch-mal", grade: 6, text: "Multipliziere: 2/3 * 3/5 = 2/5" },
  { id: "bruch-term", grade: 7, text: "Kürze: (a+b)/2 und 1/(x+1)" },
  // ---- Potenzen, Wurzeln
  { id: "potenz", grade: 6, text: "Potenzen: 2^3 = 8 und 10^2 = 100" },
  { id: "wurzel", grade: 8, text: "Wurzeln: sqrt(9) = 3 und sqrt(49) = 7" },
  // ---- Prozent
  { id: "prozent", grade: 6, text: "Berechne: 25 % von 80 sind 20 und 10 % von 350 sind 35" },
  // ---- Gleichungen
  { id: "gleichung", grade: 7, text: "Löse die Gleichung: 2x + 3 = 11, also x = 4" },
  // ---- Terme mit Klammern
  { id: "term-klammer", grade: 7, text: "Multipliziere aus: (a + b)(a - b) = a^2 - b^2" },
  // ---- TeX inline
  {
    id: "tex-frac",
    grade: 6,
    text: `Es gilt $${BS}frac{3}{4} + ${BS}frac{1}{8} = ${BS}frac{7}{8}$ für diese Aufgabe.`,
  },
  {
    id: "tex-wurzel3",
    grade: 9,
    text: String.raw`Die dritte Wurzel $\sqrt[3]{27} = 3$ ist eine ganze Zahl.`,
  },
  {
    id: "tex-pi",
    grade: 7,
    text: String.raw`Der Umfang ist $U = 2 \cdot \pi \cdot r$ mit dem Radius $r$.`,
  },
  {
    id: "tex-leq",
    grade: 7,
    text: String.raw`Ungleichung: $x \le 5$ und $y \ge 2$ gelten zugleich.`,
  },
  {
    id: "tex-griech",
    grade: 9,
    text: String.raw`Winkel $\alpha + \beta + \gamma = 180$ im Dreieck.`,
  },
  {
    id: "tex-left-right",
    grade: 9,
    text: String.raw`Setze ein: $\left( \frac{a}{b} + 1 \right) \cdot 2$ und $\left( x + 1 \right)^2$.`,
  },
  {
    id: "tex-flaeche",
    grade: 8,
    text: `Kreisfläche $A = ${BS}pi r^2$ und Volumen $V = a ${BS}cdot b ${BS}cdot c$.`,
  },
  // ---- Display
  {
    id: "display-binom",
    grade: 8,
    text: String.raw`Binomische Formel:

$$(a + b)^2 = a^2 + 2ab + b^2$$

Merke sie dir gut.`,
  },
  {
    id: "display-pq",
    grade: 9,
    text: String.raw`Die p-q-Formel lautet:

$$x_{1,2} = -\frac{p}{2} \pm \sqrt{\frac{p^2}{4} - q}$$`,
  },
  {
    id: "display-pyth",
    grade: 8,
    text: "Satz des Pythagoras:\n\n$$a^2 + b^2 = c^2$$\n\nBerechne c für a = 3 und b = 4.",
  },
  // ---- schriftliches Rechnen
  {
    id: "rechnen-add",
    grade: 3,
    text: `Schriftlich addieren:\n\n${F}rechnen\nü  1\n  345\n+ 128\n-----\n  473\n${F}`,
  },
  {
    id: "rechnen-sub",
    grade: 3,
    text: `Schriftlich subtrahieren:\n\n${F}rechnen\n  752\n- 389\n-----\n  363\n${F}`,
  },
  {
    id: "rechnen-mal",
    grade: 4,
    text: `Schriftlich multiplizieren:\n\n${F}rechnen\n 123 · 45\n ────────\n    492\n    615\n ────────\n   5535\n${F}`,
  },
  {
    id: "rechnen-div",
    grade: 4,
    text: `Schriftlich dividieren:\n\n${F}rechnen\n 156 : 12 = 13\n-12\n ──\n  36\n -36\n ───\n   0\n${F}`,
  },
  {
    id: "rechnen-div-rest",
    grade: 4,
    text: `Division mit Rest:\n\n${F}rechnen\n 157 : 12 = 13 R 1\n-12\n ──\n  37\n -36\n ───\n   1\n${F}`,
  },
  {
    id: "rechnen-auto",
    grade: 3,
    text: `Schriftlich addieren:\n\n${F}rechnen auto\n345 + 128 = 473\n${F}`,
  },
  {
    id: "rechnen-auto-mehr",
    grade: 4,
    text: `Mehrere Summanden:\n\n${F}rechnen auto\n10 + 5 - 3 = 12\n${F}`,
  },
];

/** Aufgaben mit schriftlichem Rechnen (Karo-Tests). */
export const ARITH_CORPUS: MathTask[] = MATH_CORPUS.filter((t) => t.id.startsWith("rechnen-"));
