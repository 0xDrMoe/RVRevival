// The /poll command and the vote buttons under each poll.
//
//   /poll create question:<…> option-1:<…> option-2:<…> [option-3 … option-10]
//                [duration:1d] [choices:2] [anonymous] [hide-results] [role] [channel]
//   /poll edit poll:<…> [question] [duration] [choices] [hide-results] [role]
//              [option + text] [add-option] [remove-option]
//   /poll end poll:<…>               close it now and post the results
//   /poll reopen poll:<…> [duration] open an ended poll again
//   /poll delete poll:<…>            remove the poll, its message and its votes
//   /poll results poll:<…>           the results so far, privately (with who voted for what)
//   /poll list                       the open polls and the latest ended ones
//
// Needs Manage Messages or the mod role. Members vote by clicking an option
// (again to take the vote back). Polls are saved in data/bot.db and closed on
// time by polls/pollScheduler.js.

import { AttachmentBuilder, ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { isModerator } from "../moderation/checks.js";
import { limitValues, refusesMore } from "../plans/plans.js";
import {
  BUTTON_PREFIX,
  buildPollMessage,
  currentPollMessage,
  endPoll,
  fetchPollMessage,
  MAX_OPTION_LENGTH,
  MAX_OPTIONS,
  MAX_POLL_MS,
  MAX_QUESTION_LENGTH,
  MIN_OPTIONS,
  MIN_POLL_MS,
  parseButtonId,
  pollLanguage,
  refreshPollMessage,
  votersText,
} from "../polls/polls.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { parseDuration } from "../utils/duration.js";

const COMMAND_NAME = "poll";
const POST_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
// What /poll edit and /poll reopen take as a duration to mean "no end time".
const NO_END_WORDS = new Set(["none", "off", "never", "0"]);
// /poll list shows this many ended polls, and stays under Discord's embed size.
const LISTED_ENDED = 5;
const LIST_BUDGET = 3800;

function withDescription(builder, key) {
  return builder.setDescription(translate("en", key)).setDescriptionLocalizations(discordLocalizations(key));
}

const pollOption = (option) => withDescription(option.setName("poll"), "pollPollOptionDescription").setRequired(true).setAutocomplete(true);
const durationOption = (option, key) => withDescription(option.setName("duration"), key).setMaxLength(20);
const choicesOption = (option) => withDescription(option.setName("choices"), "pollChoicesOptionDescription").setMinValue(1).setMaxValue(MAX_OPTIONS);
const optionNumbers = Array.from({ length: MAX_OPTIONS }, (_, index) => index + 1);

export function buildPollCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);
  return withDescription(command, "pollCommandDescription")
    .addSubcommand((sub) => {
      withDescription(sub.setName("create"), "pollCreateDescription").addStringOption((option) =>
        withDescription(option.setName("question"), "pollQuestionOptionDescription").setRequired(true).setMaxLength(MAX_QUESTION_LENGTH),
      );
      // Required options have to come before the optional ones.
      for (const number of optionNumbers.slice(0, MIN_OPTIONS)) {
        sub.addStringOption((option) =>
          withDescription(option.setName(`option-${number}`), "pollAnswerOptionDescription").setRequired(true).setMaxLength(MAX_OPTION_LENGTH),
        );
      }
      for (const number of optionNumbers.slice(MIN_OPTIONS)) {
        sub.addStringOption((option) =>
          withDescription(option.setName(`option-${number}`), "pollAnswerOptionDescription").setMaxLength(MAX_OPTION_LENGTH),
        );
      }
      return sub
        .addStringOption((option) => durationOption(option, "pollDurationOptionDescription"))
        .addIntegerOption(choicesOption)
        .addBooleanOption((option) => withDescription(option.setName("anonymous"), "pollAnonymousOptionDescription"))
        .addBooleanOption((option) => withDescription(option.setName("hide-results"), "pollHideResultsOptionDescription"))
        .addRoleOption((option) => withDescription(option.setName("role"), "pollRoleOptionDescription"))
        .addChannelOption((option) =>
          withDescription(option.setName("channel"), "pollChannelOptionDescription").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        );
    })
    .addSubcommand((sub) =>
      withDescription(sub.setName("edit"), "pollEditDescription")
        .addIntegerOption(pollOption)
        .addStringOption((option) => withDescription(option.setName("question"), "pollEditQuestionOptionDescription").setMaxLength(MAX_QUESTION_LENGTH))
        .addStringOption((option) => durationOption(option, "pollEditDurationOptionDescription"))
        .addIntegerOption(choicesOption)
        .addBooleanOption((option) => withDescription(option.setName("hide-results"), "pollHideResultsOptionDescription"))
        .addRoleOption((option) => withDescription(option.setName("role"), "pollEditRoleOptionDescription"))
        .addIntegerOption((option) => withDescription(option.setName("option"), "pollEditOptionNumberDescription").setMinValue(1).setMaxValue(MAX_OPTIONS))
        .addStringOption((option) => withDescription(option.setName("text"), "pollEditTextOptionDescription").setMaxLength(MAX_OPTION_LENGTH))
        .addStringOption((option) => withDescription(option.setName("add-option"), "pollEditAddOptionDescription").setMaxLength(MAX_OPTION_LENGTH))
        .addIntegerOption((option) =>
          withDescription(option.setName("remove-option"), "pollEditRemoveOptionDescription").setMinValue(1).setMaxValue(MAX_OPTIONS),
        ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("end"), "pollEndDescription").addIntegerOption(pollOption))
    .addSubcommand((sub) =>
      withDescription(sub.setName("reopen"), "pollReopenDescription")
        .addIntegerOption(pollOption)
        .addStringOption((option) => durationOption(option, "pollReopenDurationOptionDescription")),
    )
    .addSubcommand((sub) => withDescription(sub.setName("delete"), "pollDeleteDescription").addIntegerOption(pollOption))
    .addSubcommand((sub) => withDescription(sub.setName("results"), "pollResultsDescription").addIntegerOption(pollOption))
    .addSubcommand((sub) => withDescription(sub.setName("list"), "pollListDescription"))
    .toJSON();
}

const timestamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;
const messageLink = (poll) => (poll.messageId ? `https://discord.com/channels/${poll.guildId}/${poll.channelId}/${poll.messageId}` : `<#${poll.channelId}>`);
const sameLabel = (a, b) => a.toLowerCase() === b.toLowerCase();
const hasDuplicates = (labels) => labels.some((label, index) => labels.findIndex((other) => sameLabel(other, label)) !== index);

// A typed duration: { endsAt } (null for no end), or { problem } with the refusal key.
function readDuration(text, now, { allowNone = false } = {}) {
  if (text === null || text === undefined) {
    return {};
  }
  if (allowNone && NO_END_WORDS.has(text.trim().toLowerCase())) {
    return { endsAt: null };
  }
  const delay = parseDuration(text);
  if (!delay) {
    return { problem: "pollBadDuration" };
  }
  if (delay < MIN_POLL_MS || delay > MAX_POLL_MS) {
    return { problem: "pollOutOfRange" };
  }
  return { endsAt: now + delay };
}

// Options:
//   polls   the PollStore (only needed to run the command, not to register it)
//   guildSettings (for the mod role), logger, forcedLanguage, now
export function createPollCommand({ polls, guildSettings, logger, forcedLanguage, now = Date.now }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values = {}) => {
      const payload = { content: text(key, values), allowedMentions: { parse: [] } };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      }
      return result(status, key, values);
    };

    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!isModerator(interaction, PermissionFlagsBits.ManageMessages, guildSettings)) {
      return answer(Status.REFUSED, "modNoPermission", { permission: text("permManageMessages") });
    }
    const guild = interaction.guild;
    const guildId = interaction.guildId;
    const subcommand = interaction.options.getSubcommand();
    const postLanguage = pollLanguage(guild, forcedLanguage);

    if (subcommand === "list") {
      const running = polls.running(guildId);
      const ended = polls.ended(guildId).slice(0, LISTED_ENDED);
      if (running.length === 0 && ended.length === 0) {
        return answer(Status.SUCCESS, "pollListEmpty");
      }
      const line = (poll) => {
        const values = { id: poll.id, question: poll.question, link: messageLink(poll), voters: polls.countVoters(poll.id) };
        if (poll.endedAt !== null) {
          return text("pollListEndedLine", { ...values, when: timestamp(poll.endedAt, "R") });
        }
        return poll.endsAt === null ? text("pollListLineNoEnd", values) : text("pollListLine", { ...values, when: timestamp(poll.endsAt, "R") });
      };
      const lines = [];
      if (running.length > 0) {
        lines.push(text("pollListTitle", { count: running.length }), ...running.map(line));
      }
      if (ended.length > 0) {
        lines.push(...(lines.length > 0 ? [""] : []), text("pollListEndedTitle"), ...ended.map(line));
      }
      // Whole lines only: a list that's too long says how many it left out.
      const shown = [];
      let length = 0;
      for (const entry of lines) {
        if (length + entry.length + 1 > LIST_BUDGET) {
          break;
        }
        shown.push(entry);
        length += entry.length + 1;
      }
      if (shown.length < lines.length) {
        shown.push(text("pollListMore", { count: lines.length - shown.length }));
      }
      await interaction.reply({ embeds: [{ description: shown.join("\n") }], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.SUCCESS);
    }

    if (subcommand === "create") {
      const question = interaction.options.getString("question", true).trim();
      const labels = optionNumbers.map((number) => interaction.options.getString(`option-${number}`)?.trim()).filter(Boolean);
      if (!question || labels.length < MIN_OPTIONS) {
        return answer(Status.REFUSED, "pollTooFewOptions", { min: MIN_OPTIONS });
      }
      if (hasDuplicates(labels)) {
        return answer(Status.REFUSED, "pollDuplicateOptions");
      }
      const createdAt = now();
      const duration = readDuration(interaction.options.getString("duration"), createdAt);
      if (duration.problem) {
        return answer(Status.REFUSED, duration.problem);
      }
      const open = polls.countRunning(guildId);
      if (refusesMore(guildId, "polls", open + 1, open)) {
        return answer(Status.REFUSED, "pollTooMany", limitValues(language, guildId, "polls"));
      }
      const channel = interaction.options.getChannel("channel") ?? interaction.channel;
      const me = guild.members.me;
      if (!channel?.isTextBased?.() || !me || !channel.permissionsFor(me)?.has(POST_PERMISSIONS)) {
        return answer(Status.FAILED, "pollCannotPost", { channel: `<#${channel?.id ?? interaction.channelId}>` });
      }
      const role = interaction.options.getRole("role");

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const poll = polls.create({
        guildId,
        channelId: channel.id,
        authorId: interaction.user.id,
        question,
        options: labels,
        maxChoices: Math.min(interaction.options.getInteger("choices") ?? 1, labels.length),
        anonymous: interaction.options.getBoolean("anonymous") ?? false,
        hideResults: interaction.options.getBoolean("hide-results") ?? false,
        requiredRoleId: role && role.id !== guildId ? role.id : null,
        createdAt,
        endsAt: duration.endsAt ?? null,
      });
      let message;
      try {
        message = await channel.send(buildPollMessage(poll, { language: postLanguage }));
      } catch (error) {
        polls.delete(poll.id);
        if (isPermissionError(error)) {
          return answer(Status.FAILED, "pollCannotPost", { channel: `<#${channel.id}>` });
        }
        throw error;
      }
      polls.setMessage(poll.id, message.id);
      logger.info("Poll posted", { guildId, poll: poll.id, endsAt: poll.endsAt });
      const values = { id: poll.id, question, channel: `<#${channel.id}>` };
      return poll.endsAt === null
        ? answer(Status.SUCCESS, "pollCreatedNoEnd", values)
        : answer(Status.SUCCESS, "pollCreated", { ...values, when: timestamp(poll.endsAt, "R") });
    }

    const poll = polls.get(interaction.options.getInteger("poll", true));
    if (!poll || poll.guildId !== guildId) {
      return answer(Status.REFUSED, "pollNotFound");
    }
    const values = { id: poll.id, question: poll.question };

    if (subcommand === "results") {
      const tally = polls.tally(poll.id);
      const voters = polls.countVoters(poll.id);
      // Staff see the numbers even while the poll hides them from members.
      const { embeds } = buildPollMessage({ ...poll, hideResults: false }, { language, tally, voters });
      const files =
        !poll.anonymous && voters > 0
          ? [new AttachmentBuilder(Buffer.from(votersText(poll, polls.voters(poll.id)), "utf8"), { name: `poll-${poll.id}-voters.txt` })]
          : [];
      await interaction.reply({ embeds, files, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.SUCCESS, "pollResultsShown", values);
    }

    if (subcommand === "delete") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      polls.delete(poll.id);
      const { message } = await fetchPollMessage(guild, poll);
      await message?.delete().catch((error) => logger.debug("Couldn't delete a poll's message", { guildId, poll: poll.id, error }));
      logger.info("Poll deleted", { guildId, poll: poll.id });
      return answer(Status.SUCCESS, "pollDeleted", values);
    }

    if (subcommand === "end") {
      if (poll.endedAt !== null) {
        return answer(Status.REFUSED, "pollAlreadyEnded", values);
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const ended = await endPoll({ poll, guild, store: polls, logger, forcedLanguage, now });
      return ended ? answer(Status.SUCCESS, "pollEndedNow", values) : answer(Status.REFUSED, "pollAlreadyEnded", values);
    }

    if (subcommand === "reopen") {
      if (poll.endedAt === null) {
        return answer(Status.REFUSED, "pollNotEnded", values);
      }
      const duration = readDuration(interaction.options.getString("duration"), now(), { allowNone: true });
      if (duration.problem) {
        return answer(Status.REFUSED, duration.problem);
      }
      const open = polls.countRunning(guildId);
      if (refusesMore(guildId, "polls", open + 1, open)) {
        return answer(Status.REFUSED, "pollTooMany", limitValues(language, guildId, "polls"));
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const found = await fetchPollMessage(guild, poll);
      if (!found.message) {
        return answer(Status.FAILED, "pollMessageGone", values);
      }
      const reopened = polls.reopen(poll.id, duration.endsAt ?? null);
      if (!reopened) {
        return answer(Status.REFUSED, "pollNotEnded", values);
      }
      await found.message.edit(currentPollMessage(reopened, polls, postLanguage));
      logger.info("Poll reopened", { guildId, poll: poll.id, endsAt: reopened.endsAt });
      return reopened.endsAt === null
        ? answer(Status.SUCCESS, "pollReopenedNoEnd", values)
        : answer(Status.SUCCESS, "pollReopened", { ...values, when: timestamp(reopened.endsAt, "R") });
    }

    // edit
    if (poll.endedAt !== null) {
      return answer(Status.REFUSED, "pollEditEnded", values);
    }
    const options = interaction.options;
    const question = options.getString("question")?.trim() || null;
    const choices = options.getInteger("choices");
    const hideResults = options.getBoolean("hide-results");
    const role = options.getRole("role");
    const renameNumber = options.getInteger("option");
    const renameText = options.getString("text")?.trim() || null;
    const addLabel = options.getString("add-option")?.trim() || null;
    const removeNumber = options.getInteger("remove-option");
    const duration = readDuration(options.getString("duration"), now(), { allowNone: true });
    if (duration.problem) {
      return answer(Status.REFUSED, duration.problem);
    }
    if ((renameNumber === null) !== (renameText === null)) {
      return answer(Status.REFUSED, "pollEditOptionPair");
    }
    const nothing =
      question === null && choices === null && hideResults === null && !role && renameNumber === null && addLabel === null && removeNumber === null && duration.endsAt === undefined;
    if (nothing) {
      return answer(Status.REFUSED, "pollEditNothing");
    }
    // Option numbers are the ones on the poll before this edit.
    for (const number of [renameNumber, removeNumber]) {
      if (number !== null && number > poll.options.length) {
        return answer(Status.REFUSED, "pollNoSuchOption", { number, count: poll.options.length });
      }
    }
    let nextOptions = poll.options.map((option, index) => (index + 1 === renameNumber ? { ...option, label: renameText } : option));
    const removedOptionIds = removeNumber === null ? [] : [poll.options[removeNumber - 1].id];
    nextOptions = nextOptions.filter((option) => !removedOptionIds.includes(option.id));
    if (addLabel !== null) {
      // Never an ID the poll has used, so no old vote can count for the new option.
      nextOptions.push({ id: Math.max(0, ...poll.options.map((option) => option.id)) + 1, label: addLabel });
    }
    if (nextOptions.length < MIN_OPTIONS) {
      return answer(Status.REFUSED, "pollTooFewOptions", { min: MIN_OPTIONS });
    }
    if (nextOptions.length > MAX_OPTIONS) {
      return answer(Status.REFUSED, "pollTooManyOptions", { max: MAX_OPTIONS });
    }
    if (hasDuplicates(nextOptions.map((option) => option.label))) {
      return answer(Status.REFUSED, "pollDuplicateOptions");
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const edited = polls.update(
      {
        ...poll,
        question: question ?? poll.question,
        options: nextOptions,
        maxChoices: Math.min(choices ?? poll.maxChoices, nextOptions.length),
        hideResults: hideResults ?? poll.hideResults,
        requiredRoleId: role ? (role.id === guildId ? null : role.id) : poll.requiredRoleId,
        endsAt: duration.endsAt === undefined ? poll.endsAt : duration.endsAt,
      },
      { removedOptionIds },
    );
    const { message } = await refreshPollMessage({ poll: edited, guild, store: polls, forcedLanguage });
    logger.info("Poll edited", { guildId, poll: poll.id });
    const editedValues = { id: edited.id, question: edited.question };
    return message ? answer(Status.SUCCESS, "pollEdited", editedValues) : answer(Status.SUCCESS, "pollEditedNoMessage", editedValues);
  }

  // Suggests open polls (edit, end), ended ones (reopen) or both (delete, results).
  async function autocomplete(interaction) {
    const typed = String(interaction.options.getFocused() ?? "").toLowerCase();
    const subcommand = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const list =
      subcommand === "reopen"
        ? polls.ended(guildId)
        : subcommand === "edit" || subcommand === "end"
          ? polls.running(guildId)
          : [...polls.running(guildId), ...polls.ended(guildId)];
    const choices = list
      .filter((poll) => !typed || String(poll.id) === typed || poll.question.toLowerCase().includes(typed))
      .slice(0, 25)
      .map((poll) => ({ name: `#${poll.id} ${poll.question}`.slice(0, 100), value: poll.id }));
    await interaction.respond(choices);
  }

  // A member clicking an option (or clicking it again to take the vote back).
  // Not posted in the logs channel: a busy poll would flood it, and an
  // anonymous poll's votes must not show up there.
  async function handleButton(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values = {}) => translate(language, key, values);
    const tell = async (content) => {
      const payload = { content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
      await (interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload));
    };
    const parsed = parseButtonId(interaction.customId);
    const poll = parsed ? polls.get(parsed.pollId) : undefined;
    if (!interaction.inCachedGuild() || !poll || poll.guildId !== interaction.guildId) {
      return tell(text("pollGone"));
    }
    if (poll.endedAt !== null || (poll.endsAt !== null && poll.endsAt <= now())) {
      return tell(text("pollClosed"));
    }
    if (poll.requiredRoleId && !interaction.member.roles.cache.has(poll.requiredRoleId)) {
      return tell(text("pollNeedsRole", { role: `<@&${poll.requiredRoleId}>` }));
    }
    const option = poll.options.find((entry) => entry.id === parsed.optionId);
    if (!option) {
      return tell(text("pollOptionGone"));
    }
    const { action, optionIds } = polls.castVote(poll, interaction.user.id, option.id, now());
    if (action === "full") {
      return tell(text("pollChoicesFull", { count: poll.maxChoices }));
    }
    // The click's own answer redraws the poll, so the numbers are right at once.
    await interaction
      .update(currentPollMessage(poll, polls, pollLanguage(interaction.guild, forcedLanguage)))
      .catch((error) => logger.debug("Couldn't redraw a poll after a vote", { guildId: poll.guildId, poll: poll.id, error }));
    const key = action === "removed" ? "pollVoteRemoved" : action === "switched" ? "pollVoteSwitched" : "pollVoted";
    const lines = [text(key, { option: option.label })];
    if (poll.maxChoices > 1 && optionIds.length > 0) {
      const picked = poll.options.filter((entry) => optionIds.includes(entry.id)).map((entry) => `**${entry.label}**`);
      lines.push(text("pollYourVotes", { options: picked.join(", "), count: optionIds.length, max: poll.maxChoices }));
    }
    return tell(lines.join("\n"));
  }

  return {
    name: COMMAND_NAME,
    data: buildPollCommandData(),
    execute,
    autocomplete,
    componentPrefixes: {
      [BUTTON_PREFIX]: { label: "Poll vote button", handle: handleButton },
    },
  };
}
