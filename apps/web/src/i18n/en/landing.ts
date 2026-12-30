import type { LandingTexts } from "../de/landing";

export const landing: LandingTexts = {
  path: "/en",
  privacyPath: "/en/privacy",
  otherLang: "de",
  otherLabel: "Deutsch",
  otherPath: "/",
  otherPrivacyPath: "/privacy",

  idHow: "how-it-works",
  idPrinciples: "principles",

  skip: "Skip to content",
  toTop: "Eigenhand – back to top",
  toHome: "Eigenhand – to the start page",
  mainNav: "Main navigation",
  legalNav: "Legal",
  home: "Home",
  signIn: "Sign in",
  privacy: "Privacy",
  imprint: "Legal notice",
  tagline: "Eigenhand · typed text in your own handwriting",
  unofficial: "Unofficial project, not affiliated with Goodnotes.",

  aboutProject: "About the project",
  aboutProjectUrl: "https://ludoo.dev/en/projects/eigenhand",

  how: "How it works",
  demo: "Demo",

  badge: "For family and friends · by invitation",
  h1a: "Typed text.",
  h1b: "In your handwriting.",
  intro:
    "Eigenhand turns text into your own handwriting, as a Goodnotes file with real, editable strokes. For notes, worksheets and math on the iPad with Apple Pencil.",
  tryDemo: "Try the demo",
  contact: "Request access",
  inviteOnly: "Access is by invitation only.",
  heroCaption: "Example · strokes stay editable in Goodnotes",

  step1: "Record your handwriting",
  step1Text:
    "Fill in a sample sheet once with your Apple Pencil. It becomes your personal set of characters, made from real strokes, without AI.",
  step2: "Type or paste text",
  step2Text:
    "On blank, lined or squared paper, or straight onto a photographed worksheet. Fractions and formulas work too.",
  step3: "Open it in Goodnotes",
  step3Text:
    "Export a .goodnotes file with real ballpoint strokes that you can keep editing. A PDF is always available as a fallback.",

  demoTitle: "Try it out",
  demoIntro:
    "Type some text and watch it turn into handwriting. The demo uses a synthetic sample font, not a person’s handwriting.",

  principles: "Your handwriting is yours",
  noAi: "No AI",
  noAiText: "No cloud AI, no training on your handwriting. Pages are built from your real strokes.",
  encrypted: "Encrypted",
  encryptedText: "Samples and files are stored encrypted, with a separate key for each account.",
  deletable: "Delete anytime",
  deletableText: "Export all your data or delete your account with one click in the settings.",
  circle: "Small circle",
  circleText: "Run privately for family and friends. Access by invitation only.",

  placeholder:
    "The demo puts your text on an A5 page in a synthetic sample font, and you can download it as a PDF. Your text never leaves your browser.",
  needsJs: "The demo needs JavaScript. The page shown here is an example.",
  previewNote: "A5 preview · synthetic sample font, not a person’s handwriting.",
  yourText: "Your text",
  count: (n, max) => `${n} / ${max} characters`,
  paper: "Paper",
  blank: "Blank",
  lined: "Lined",
  grid: "Squared",
  download: "Download as PDF",
  downloading: "Creating PDF …",
  pdfError: "The PDF could not be created. Please try again.",
  local: "Your text never leaves your browser. Nothing is stored.",
  previewLabel: "Preview of the page in a synthetic sample font",
  overflow: "The rest of your text does not fit on the page and is cut off.",

  heroSample:
    "Shopping for Saturday:\n\nApples and pears\n\nBread from the bakery\n\nA gift for Grandma\n\nMath: 12 + 7 = 19",
  heroSampleLabel: "Example page: shopping list in synthetic handwriting",
  demoSample: "Dear Grandma,\nthank you for the lovely gift!\nSee you on Sunday, Lena",
  demoSampleLabel: "Example page: letter to Grandma in synthetic handwriting",
};
