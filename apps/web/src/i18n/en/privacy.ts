import type { privacy as De } from "../de/privacy";

export const privacy: typeof De = {
  stored: "What is stored",
  stored1: "Your email address and display name, for signing in.",
  stored2: "Profiles with name, school grade and writing hand.",
  stored3:
    "Handwriting samples: the individual strokes (position, time and, where available, pressure and tilt), no photos.",
  stored4: "Your documents (text, pages, settings) and the export files created from them.",
  stored5: "Uploaded worksheets, so that you can write on them.",
  stored6: "Sign-in data (sessions, passkeys). There are no passwords.",
  access: "Who has access",
  access1: "Only you can see your profiles and documents. Every person has their own account.",
  access2:
    "The operator of this app can technically access the data on the server and does so only for operation and troubleshooting.",
  access3:
    "The app does not pass anything on to third parties by itself and does not use any AI services. It creates handwriting solely from your own strokes.",
  access4:
    "The only exception is at your own request: if you connect an AI assistant yourself (e.g. Claude), its provider receives the titles and texts of your documents and the names of your profiles, but no handwriting samples. You can disconnect it at any time under Settings.",
  rights: "Export and deletion",
  rights1: "Under Settings you can download all your data as a ZIP file.",
  rights2:
    "You can delete profiles, documents or your whole account. For the account there is a waiting period of 7 days during which you can cancel. After that everything is permanently gone.",
  rights3: "You can withdraw your consents at any time under Settings.",
  demo: "Demo on the start page",
  demo1:
    "If the start page shows a demo, it runs entirely in your browser: your text stays on your device and is not sent to the server.",
  demo2:
    "Nothing is stored and no text is logged. The demo uses a synthetic sample font, not a person’s handwriting.",
  demo3:
    "Visitors of the start page do not get any cookies, and there is no tracking and no analytics.",
  rules: "Terms of use",
  rules1: "Only use your own handwriting or that of people who have explicitly agreed.",
  rules2:
    "Do not create other people’s signatures and do not imitate anyone’s handwriting in order to deceive.",
  rules3:
    "Do not pass off generated texts as handwritten if that would be deceptive, for example in exams or in absence notes without the knowledge of the people concerned.",
  rules4: "Access is only for the people who were invited. Do not share your account.",
  rules5: "In case of violations, the operator can suspend an account.",
  authoritative: "This is a translation. The German version is authoritative.",
};
