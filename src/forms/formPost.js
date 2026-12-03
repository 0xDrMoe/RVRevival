// What a form feed receives and what it posts.
//
// parseSubmission checks a response sent by the form's script (appsScript.js)
// and returns it tidied up, or { error } saying what's wrong with it:
//
//   {
//     v: 1,
//     form: { title, url },                     url: the form's own page, optional
//     response: { submittedAt, email },         both optional
//     answers: [{ question, answer }],          answer: text or a list of texts
//   }
//
// buildFormPost turns one into a Discord message: an embed with one field per
// question. Discord caps embeds (25 fields, 1024 characters an answer, 6000 in
// all), and nothing is ever cut short with "…": answers that don't fit are
// left out of the embed and every answer goes in an attached response.txt.

import { pingMentions, pingRoleIds } from "../utils/pingRoles.js";

export const MAX_ANSWERS = 200;
export const MAX_QUESTION_LENGTH = 2000;
export const MAX_ANSWER_LENGTH = 20_000;
export const MAX_FORM_TITLE_LENGTH = 300;
// Room for the whole response; the server-wide limit is lower.
export const FORM_BODY_LIMIT = 512 * 1024;
export const RESPONSE_FILE_NAME = "response.txt";

const EMBED_TOTAL = 6000;
const EMBED_FIELDS = 25;
const FIELD_NAME = 256;
const FIELD_VALUE = 1024;
const EMBED_TITLE = 256;
const FOOTER_TEXT = 2048;
// Kept free in the embed for the note about response.txt.
const NOTE_ROOM = 200;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
// The form's own page; anything else is dropped rather than linked.
const FORM_URL = /^https:\/\/docs\.google\.com\/forms\/[\w\-/]+(?:#responses)?$/;

const isText = (value) => typeof value === "string";
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function parseSubmission(body) {
  if (!isPlainObject(body)) {
    return { error: "The body must be a JSON object." };
  }
  const form = isPlainObject(body.form) ? body.form : {};
  const response = isPlainObject(body.response) ? body.response : {};
  const title = isText(form.title) ? form.title.trim() : "";
  if (title.length > MAX_FORM_TITLE_LENGTH) {
    return { error: `form.title is longer than ${MAX_FORM_TITLE_LENGTH} characters.` };
  }
  if (!Array.isArray(body.answers) || body.answers.length > MAX_ANSWERS) {
    return { error: `answers must be a list of at most ${MAX_ANSWERS}.` };
  }
  const answers = [];
  for (const [index, item] of body.answers.entries()) {
    const where = `answers[${index}]`;
    if (!isPlainObject(item) || !isText(item.question) || item.question.length > MAX_QUESTION_LENGTH) {
      return { error: `${where}.question must be text of at most ${MAX_QUESTION_LENGTH} characters.` };
    }
    const list = Array.isArray(item.answer) ? item.answer : [item.answer ?? ""];
    if (!list.every(isText)) {
      return { error: `${where}.answer must be text or a list of texts.` };
    }
    const parts = list.map((part) => part.trim()).filter(Boolean);
    const answer = parts.length > 1 ? parts.map((part) => `• ${part}`).join("\n") : (parts[0] ?? "");
    if (answer.length > MAX_ANSWER_LENGTH) {
      return { error: `${where}.answer is longer than ${MAX_ANSWER_LENGTH} characters.` };
    }
    answers.push({ question: item.question.trim() || `Question ${index + 1}`, answer });
  }
  const submitted = isText(response.submittedAt) || typeof response.submittedAt === "number" ? new Date(response.submittedAt) : null;
  const email = isText(response.email) && EMAIL.test(response.email.trim()) ? response.email.trim() : null;
  return {
    submission: {
      title: title || null,
      url: isText(form.url) && FORM_URL.test(form.url) ? form.url : null,
      submittedAt: submitted && Number.isFinite(submitted.getTime()) ? submitted.getTime() : null,
      email,
      answers,
    },
  };
}

// Masked links ([text](url)) from whoever filled the form shouldn't dress up
// a link in a staff channel; the address shows as typed instead.
const plain = (text) => text.replaceAll("](", "]\\(");

const answerText = (answer) => (answer ? plain(answer) : "*No answer*");

// The full response as text, for response.txt.
function responseFile(feed, submission, number, showEmail) {
  const lines = [feed.name];
  if (submission.title) {
    lines.push(`Form: ${submission.title}`);
  }
  lines.push(`Response #${number}`);
  if (submission.submittedAt) {
    lines.push(`Submitted: ${new Date(submission.submittedAt).toISOString()}`);
  }
  if (showEmail) {
    lines.push(`From: ${submission.email}`);
  }
  submission.answers.forEach((item, index) => {
    lines.push("", `${index + 1}. ${item.question}`, item.answer || "(no answer)");
  });
  return `${lines.join("\n")}\n`;
}

// Options: number (this response's number for the feed), color (the
// fallback colour when the feed has none), test (a made-up response from the
// dashboard's Test button: it says so, and still pings the roles so the ping
// can be checked). Returns { payload, files,
// allowedRoles }: post with the feed's role allowed to ping, and nothing else.
export function buildFormPost(feed, submission, { number, color = 0x8b5cf6, test = false }) {
  const showEmail = feed.showEmail && Boolean(submission.email);
  const description = [test ? "**Test response** from the dashboard: made up, nobody filled the form." : `Response **#${number}**`];
  if (showEmail) {
    description.push(`From: ${submission.email}`);
  }
  const embed = {
    title: feed.name.length <= EMBED_TITLE ? feed.name : "Form response",
    color: feed.color ?? color,
  };
  if (submission.url) {
    embed.url = submission.url;
  }
  if (submission.title && submission.title.length <= FOOTER_TEXT) {
    embed.footer = { text: submission.title };
  }
  if (submission.submittedAt) {
    embed.timestamp = new Date(submission.submittedAt).toISOString();
  }

  let used = embed.title.length + (embed.footer?.text.length ?? 0) + description.join("\n").length + NOTE_ROOM;
  const fields = [];
  let leftOut = 0;
  for (const item of submission.answers) {
    const value = answerText(item.answer);
    const size = item.question.length + value.length;
    if (fields.length < EMBED_FIELDS && item.question.length <= FIELD_NAME && value.length <= FIELD_VALUE && used + size <= EMBED_TOTAL) {
      fields.push({ name: item.question, value });
      used += size;
    } else {
      leftOut += 1;
    }
  }
  if (submission.answers.length === 0) {
    description.push("*This response has no answers.*");
  }
  const files = [];
  if (leftOut > 0) {
    description.push(
      leftOut === 1
        ? `1 answer is too long for Discord, so every answer is in **${RESPONSE_FILE_NAME}**.`
        : `${leftOut} answers are too long for Discord, so every answer is in **${RESPONSE_FILE_NAME}**.`,
    );
    files.push({ name: RESPONSE_FILE_NAME, data: Buffer.from(responseFile(feed, submission, number, showEmail), "utf8") });
  }
  embed.description = description.join("\n");
  if (fields.length > 0) {
    embed.fields = fields;
  }
  // Every role the feed pings; @everyone (the role with the server's ID) never.
  const ping = pingMentions(pingRoleIds(feed), feed.guildId, { everyone: false });
  const payload = { embeds: [embed] };
  if (ping.text) {
    payload.content = ping.text;
  }
  return { payload, files, allowedRoles: ping.allowedMentions.roles };
}

// A made-up response for the dashboard's Test button.
export function sampleSubmission(feed) {
  return {
    title: feed.formTitle ?? feed.name,
    url: null,
    submittedAt: Date.now(),
    email: "someone@example.com",
    answers: [
      { question: "Discord username", answer: "rabble_fan" },
      { question: "How old are you?", answer: "18 or older" },
      { question: "Which days can you help?", answer: "• Friday\n• Saturday" },
      { question: "Why do you want to join?", answer: "This is a test response from the dashboard, to check the channel, colour and ping." },
    ],
  };
}
