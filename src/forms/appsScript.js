// The Google Apps Script a server pastes into its Google Form (Extensions >
// Apps Script) so each response is sent to Rabble. It runs in the server's own
// Google account: Rabble never signs in to Google and never sees the form,
// only the responses the script sends.
//
// setup() adds the "on form submit" trigger (installable, since the simple
// one can't make web requests) and asks for the two permissions it needs:
// reading the form, and connecting to an outside address. Running it again
// replaces the trigger instead of adding a second one.

// The address responses go to.
export const formHookUrl = (baseUrl, id) => `${baseUrl.replace(/\/+$/, "")}/hooks/forms/${id}`;

// JSON.stringify gives a safe JavaScript string, quotes and all.
const literal = (text) => JSON.stringify(String(text));

export function appsScript({ baseUrl, feed }) {
  return `// Rabble form feed: ${feed.name.replace(/[\r\n]+/g, " ")}
// 1. Paste this into your Google Form: Extensions > Apps Script (replace what's there).
// 2. Pick "setup" in the function list at the top and press Run. Allow access.
// 3. Send a test response. Errors show under Executions (the list icon on the left).
// Keep the secret private: anyone with it can post in your channel.

const RABBLE_URL = ${literal(formHookUrl(baseUrl, feed.id))};
const RABBLE_SECRET = ${literal(feed.secret)};

function setup() {
  const form = FormApp.getActiveForm();
  ScriptApp.getProjectTriggers()
    .filter((trigger) => trigger.getHandlerFunction() === "sendToRabble")
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger("sendToRabble").forForm(form).onFormSubmit().create();
}

function sendToRabble(event) {
  const form = FormApp.getActiveForm();
  const response = event.response;
  const answers = response.getItemResponses().map((itemResponse) => {
    const item = itemResponse.getItem();
    const type = item.getType();
    let answer = itemResponse.getResponse();
    if (type === FormApp.ItemType.FILE_UPLOAD) {
      answer = [].concat(answer).map((id) => "https://drive.google.com/open?id=" + id);
    } else if (type === FormApp.ItemType.GRID || type === FormApp.ItemType.CHECKBOX_GRID) {
      const rows = type === FormApp.ItemType.GRID ? item.asGridItem().getRows() : item.asCheckboxGridItem().getRows();
      answer = [].concat(answer)
        .map((value, index) => (value ? rows[index] + ": " + [].concat(value).join(", ") : ""))
        .filter(String);
    } else if (Array.isArray(answer)) {
      answer = answer.map(String);
    } else {
      answer = String(answer);
    }
    return { question: item.getTitle(), answer: answer };
  });
  const result = UrlFetchApp.fetch(RABBLE_URL, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + RABBLE_SECRET },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      v: 1,
      form: { title: form.getTitle(), url: form.getEditUrl() + "#responses" },
      response: { submittedAt: response.getTimestamp().toISOString(), email: response.getRespondentEmail() },
      answers: answers,
    }),
  });
  if (result.getResponseCode() >= 300) {
    throw new Error("Rabble answered " + result.getResponseCode() + ": " + result.getContentText());
  }
}
`;
}
