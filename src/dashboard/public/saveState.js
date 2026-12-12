// What a settings page has left to save. No page elements here, so the rules
// can be tested on their own (tests/dashboardSaveState.test.js).
//
// A setting on the page counts as changed when what the form reads now differs
// from both of these:
//   - what the server has saved, and
//   - what the form read when the page opened, or when it was last saved.
// The second one matters because a form and the server can write the same
// thing two ways (the form reads "everything at its default" as nothing, the
// server sends every default filled in). Comparing with the saved value alone
// made such a setting look changed for ever, so the save bar never went away.

// Compares values the way the server stores them: empty lists are "not set",
// and neither list order nor key order matters.
export function normalized(value) {
  if (Array.isArray(value)) {
    return value.length > 0 ? `[${value.map(normalized).sort().join(",")}]` : "null";
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${normalized(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

// `fields` maps each setting to a function reading its value from the form,
// `settings` is what the server has saved.
//   changes(form) → { setting: value } for what is left to save
//   settle(form)  → takes the form as it stands for the saved state, and
//                   returns a function to call with the server's settings once
//                   it has saved them. Call settle(form)() when the page is
//                   drawn, and settle(form) just before sending a save, so
//                   anything typed while the save is on its way still counts
//                   as a change.
export function createSaveState(fields, settings) {
  const saved = { ...settings };
  let settled = {};
  const read = (form) => Object.entries(fields).map(([key, readField]) => [key, readField(form)]);
  return {
    changes(form) {
      return Object.fromEntries(
        read(form).filter(([key, value]) => {
          const now = normalized(value);
          return now !== normalized(saved[key]) && now !== settled[key];
        }),
      );
    },
    settle(form) {
      const seen = Object.fromEntries(read(form).map(([key, value]) => [key, normalized(value)]));
      return (settings = null) => {
        if (settings) {
          Object.keys(saved).forEach((key) => delete saved[key]);
          Object.assign(saved, settings);
        }
        settled = seen;
      };
    },
  };
}
