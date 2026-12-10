// What server owners and staff say about Rabble, shown on the home page under
// the features. Runs in the browser and in Node (tests): plain JavaScript only.
//
// The list is empty until real people say something: the section only shows
// when there is at least one entry. Never write one yourself. Add a quote
// only with the person's permission, in their own words.
//
// To add one:
//   1. Ask the person, and keep their yes (a message or an email).
//   2. Add an entry below. Order here is the order on the site.
// tests/testimonials.test.js checks the fields.
//
// Fields:
//   quote    what they said, as they said it, up to 280 characters. Shown in
//            the language it was written in, never translated.
//   name     who said it, the way they want to be named
//   role     what they are there, in English: "Owner", "Admin", "Moderator"
//   server   the community's name
//   members  about how many members it has (optional, a whole number)
//   tone     the card's colour: pink, purple, blue, cyan, green or amber
//
// Example (not shown; remove the comment marks and change the words):
//   { quote: "…", name: "…", role: "Owner", server: "…", members: 1200, tone: "purple" },

export const TESTIMONIAL_TONES = ["pink", "purple", "blue", "cyan", "green", "amber"];
export const MAX_QUOTE_LENGTH = 280;

export const TESTIMONIALS = [];

// What's wrong with an entry, as a list of plain sentences (empty when fine).
export function testimonialProblems(entry) {
  const problems = [];
  const text = (value) => typeof value === "string" && value.trim() === value && value.length > 0;
  if (!text(entry?.quote) || entry.quote.length > MAX_QUOTE_LENGTH) {
    problems.push(`A quote is 1 to ${MAX_QUOTE_LENGTH} characters.`);
  }
  for (const field of ["name", "role", "server"]) {
    if (!text(entry?.[field]) || entry[field].length > 60) {
      problems.push(`"${field}" is 1 to 60 characters.`);
    }
  }
  if (entry?.members !== undefined && !(Number.isInteger(entry.members) && entry.members > 0)) {
    problems.push('"members" is a whole number above 0, or left out.');
  }
  if (!TESTIMONIAL_TONES.includes(entry?.tone)) {
    problems.push(`"tone" is one of ${TESTIMONIAL_TONES.join(", ")}.`);
  }
  return problems;
}
