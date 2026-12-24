// The form /serveraudit opens to ask the people who run a server how it is
// run (audit/management.js): up to five questions, each with its standing
// answer already ticked.
//
// A question with one answer is a radio group, and one with several is a
// group of checkboxes (a menu when there are more than ten to choose from).
// `plain: true` builds every question as a menu instead, for when Discord
// turns the newer fields down (messages/forms.js showForm).

import { CheckboxGroupBuilder, CheckboxGroupOptionBuilder, LabelBuilder, ModalBuilder, RadioGroupBuilder, RadioGroupOptionBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from "discord.js";

// How many checkboxes one group holds.
const MAX_CHECKBOXES = 10;

function option(Builder, entry) {
  const built = new Builder().setLabel(entry.label).setValue(entry.value).setDefault(entry.selected === true);
  return entry.description ? built.setDescription(entry.description) : built;
}

function menu(question) {
  const several = question.kind === "pick";
  return new StringSelectMenuBuilder()
    .setCustomId(question.id)
    .setRequired(!several)
    .setMinValues(several ? 0 : 1)
    .setMaxValues(several ? question.options.length : 1)
    .addOptions(question.options.map((entry) => option(StringSelectMenuOptionBuilder, entry)));
}

function field(question, plain) {
  const label = new LabelBuilder().setLabel(question.title);
  if (question.about) {
    label.setDescription(question.about);
  }
  if (plain || (question.kind === "pick" && question.options.length > MAX_CHECKBOXES)) {
    return label.setStringSelectMenuComponent(menu(question));
  }
  if (question.kind === "pick") {
    return label.setCheckboxGroupComponent(
      new CheckboxGroupBuilder()
        .setCustomId(question.id)
        .setRequired(false)
        .setMinValues(0)
        .setMaxValues(question.options.length)
        .addOptions(question.options.map((entry) => option(CheckboxGroupOptionBuilder, entry))),
    );
  }
  return label.setRadioGroupComponent(
    new RadioGroupBuilder()
      .setCustomId(question.id)
      .setRequired(true)
      .addOptions(question.options.map((entry) => option(RadioGroupOptionBuilder, entry))),
  );
}

// Options: customId, title (at most 45 characters), questions (at most five), plain.
export function questionForm({ customId, title, questions, plain = false }) {
  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title)
    .addLabelComponents(questions.map((question) => field(question, plain)));
}

// What a submitted form holds for `question`: the values left ticked, or null
// when the form didn't ask it. Reads a radio group, checkboxes and a menu alike.
export function formValues(interaction, question) {
  const answered = interaction.fields?.fields?.get(question.id);
  if (!answered) {
    return null;
  }
  if (Array.isArray(answered.values) || typeof answered.values?.[Symbol.iterator] === "function") {
    return [...answered.values];
  }
  return typeof answered.value === "string" && answered.value !== "" ? [answered.value] : [];
}
