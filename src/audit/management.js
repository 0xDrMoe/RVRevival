// What /serveraudit asks the people who run a server, and how it keeps their
// answers.
//
// Permissions alone don't say why a server is set up the way it is. Seven
// people holding Administrator is a risk in one server and the whole point in
// another; a role with no permissions above the staff roles is an oversight,
// or the title that shows who is in charge. So where a check can't tell, it
// asks: the checks (audit/serverAudit.js and the modules beside it) register a
// question with `ask`, read the standing answer, and judge by it.
//
//   const interview = createInterview(savedAnswers, { guildId });
//   const titles = interview.ask(Question.TITLES, { kind: "pick", ... });
//   titles.chosen.has(role.id)      // a Set, empty until answered
//   interview.note("...")           // what an answer changed, for the overview
//   interview.questions             // everything asked, for the form and the report
//
// Two kinds of question:
//   choice   one of a few answers (a radio group); the answer is `value`
//   pick     any number from a list of roles, channels or bots (checkboxes);
//            the answer is `chosen`
//
// An answer is kept with what it was about (`offered`): the roles, channels,
// bots or people it covered. When something new turns up (another Administrator
// role, another new member of staff) the question is open again for the new
// part, and the old answer still stands for the rest.
//
// People are never saved by ID: personKey() turns one into a short code that
// only says "the same person as before".

import { createHash } from "node:crypto";

export const Question = Object.freeze({
  PROFILE: "profile",
  ADMIN_ROLES: "adminRoles",
  ADMIN_PEOPLE: "adminPeople",
  TITLES: "titles",
  WIDE_ROLES: "wideRoles",
  ADMIN_BOTS: "adminBots",
  PUBLIC_CHANNELS: "publicChannels",
  PINGABLE: "pingable",
  NEW_STAFF: "newStaff",
});

// What kind of server it is, by who is meant to get in.
export const Profile = Object.freeze({ PUBLIC: "public", INVITED: "invited", PRIVATE: "private", TEAM: "team" });
export const PROFILE_LABEL = Object.freeze({ public: "a public community", invited: "a community by invitation", private: "a private server", team: "a team or staff server" });

// Discord's limits for a question in a form.
export const MAX_TITLE = 45;
export const MAX_ABOUT = 100;
export const MAX_OPTION_TEXT = 100;
export const MAX_CHOICES = 10;
export const MAX_PICKS = 25;
// How many questions one form holds.
export const QUESTIONS_PER_FORM = 5;

const cut = (text, limit) => (String(text).length <= limit ? String(text) : String(text).slice(0, limit));

// A member as a short code: the same person gives the same code in the same
// server, and the code can't be turned back into who it is.
export const personKey = (guildId, userId) => `p${createHash("sha256").update(`${guildId}:${userId}`).digest("hex").slice(0, 12)}`;

// The saved answers, with anything unreadable left out: { [question id]: { value?, chosen?, offered, at } }
export function cleanAnswers(raw) {
  const answers = {};
  if (!raw || typeof raw !== "object") {
    return answers;
  }
  const ids = new Set(Object.values(Question));
  const strings = (list) => (Array.isArray(list) ? [...new Set(list.filter((entry) => typeof entry === "string" && entry.length <= 64))].slice(0, 200) : []);
  for (const [id, entry] of Object.entries(raw)) {
    if (!ids.has(id) || !entry || typeof entry !== "object") {
      continue;
    }
    const kept = { offered: strings(entry.offered), at: Number.isFinite(entry.at) ? entry.at : 0 };
    if (typeof entry.value === "string" && entry.value.length <= 64) {
      answers[id] = { ...kept, value: entry.value };
    } else if (Array.isArray(entry.chosen)) {
      answers[id] = { ...kept, chosen: strings(entry.chosen) };
    }
  }
  return answers;
}

// Options: guildId (for personKey), saved answers as cleanAnswers gives them.
export function createInterview(saved = {}, { guildId = "" } = {}) {
  const answers = cleanAnswers(saved);
  const questions = [];
  const notes = [];

  // Registers a question and returns its standing answer.
  //   kind      "choice" or "pick"
  //   title     the question (at most 45 characters), about (at most 100): one line under it
  //   detail    the longer explanation shown on the audit's card
  //   options   [{ value, label, description?, suggested? }]; `suggested` ticks an
  //             option of a pick that was never answered
  //   subjects  what a choice is about, as ids or personKey codes (a pick is about its options)
  // Returns { answered, open, value, chosen: Set, covers(id) }:
  //   answered  an answer is on record
  //   open      there is something it doesn't cover yet
  //   covers    whether the answer was given with this option or subject in view
  function ask(id, { kind, title, about = "", detail = "", options, subjects = null }) {
    const limit = kind === "pick" ? MAX_PICKS : MAX_CHOICES;
    const shown = options.slice(0, limit);
    const about_ = kind === "pick" ? shown.map((option) => option.value) : (subjects ?? []);
    const saved_ = answers[id];
    const values = new Set(shown.map((option) => option.value));
    const answered = Boolean(saved_) && (kind === "pick" ? Array.isArray(saved_.chosen) : typeof saved_.value === "string" && values.has(saved_.value));
    const offered = new Set(answered ? saved_.offered : []);
    const open = !answered || about_.some((subject) => !offered.has(subject));
    const chosen = new Set(answered && kind === "pick" ? saved_.chosen : []);
    const value = answered && kind === "choice" ? saved_.value : null;
    questions.push({
      id,
      kind,
      title: cut(title, MAX_TITLE),
      about: cut(about, MAX_ABOUT),
      detail,
      open,
      answered,
      subjects: about_,
      options: shown.map((option) => ({
        value: option.value,
        label: cut(option.label, MAX_OPTION_TEXT),
        description: option.description ? cut(option.description, MAX_OPTION_TEXT) : null,
        // What the form shows ticked: the standing answer, or the audit's own guess for what it never asked about.
        selected: kind === "pick" ? (offered.has(option.value) ? chosen.has(option.value) : option.suggested === true) : value === option.value,
      })),
    });
    return { answered, open, value, chosen, covers: (subject) => offered.has(subject) };
  }

  return { ask, note: (line) => notes.push(line), questions, notes, personKey: (userId) => personKey(guildId, userId) };
}

// The answer to `question` as words, for the card and the report files.
export function answerText(question) {
  if (!question.answered) {
    return "Not answered yet";
  }
  const picked = question.options.filter((option) => option.selected).map((option) => option.label);
  if (question.kind === "choice") {
    return picked[0] ?? "Not answered yet";
  }
  return picked.length > 0 ? picked.join(", ") : "None of them";
}

// What the form sent back for `question`, as an answer to save; null when it
// isn't one (a value the question never offered). `values` are the option
// values the person left ticked.
export function toAnswer(question, values, now = Date.now()) {
  const allowed = new Set(question.options.map((option) => option.value));
  const given = [...new Set((values ?? []).filter((value) => allowed.has(value)))];
  if (question.kind === "choice") {
    return given.length === 1 ? { value: given[0], offered: question.subjects, at: now } : null;
  }
  return { chosen: given, offered: question.subjects, at: now };
}

// Questions in forms of five, in the order they were asked: [[question, ...], ...]
export function questionForms(questions) {
  const forms = [];
  for (let start = 0; start < questions.length; start += QUESTIONS_PER_FORM) {
    forms.push(questions.slice(start, start + QUESTIONS_PER_FORM));
  }
  return forms;
}
