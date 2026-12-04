// The Rabble support server's layout: roles, categories, channels, their
// permissions, Onboarding and the first messages. tools/setupServer.js builds
// it. Edit this file to change the layout, then run the setup again: it only
// adds or fixes what differs and never deletes anything.
//
// Names are how the setup finds things again, so renaming one here creates a
// new role or channel next time (rename it in Discord too, or both will stay).
//
// Permissions are names from discord.js PermissionFlagsBits. In overwrites,
// targets are role names from ROLES, "@everyone", or "@bot" (Rabble itself,
// so logs and panels keep working once the bot no longer has Administrator).

export const ChannelKind = Object.freeze({ TEXT: "text", VOICE: "voice", ANNOUNCEMENT: "announcement", FORUM: "forum" });

// What @everyone may do across the server. Everything else comes from roles.
// Leaves out Mention @everyone (on by default in new servers) and Create
// Private Threads.
export const EVERYONE_PERMISSIONS = [
  "ViewChannel", "CreateInstantInvite", "ChangeNickname", "SendMessages", "SendMessagesInThreads", "CreatePublicThreads",
  "EmbedLinks", "AttachFiles", "AddReactions", "UseExternalEmojis", "UseExternalStickers", "ReadMessageHistory",
  "UseApplicationCommands", "UseExternalApps", "SendVoiceMessages", "SendPolls",
  "Connect", "Speak", "Stream", "UseVAD", "UseSoundboard", "UseExternalSounds", "UseEmbeddedActivities", "RequestToSpeak",
];

const MODERATION = [
  "ViewAuditLog", "KickMembers", "BanMembers", "ModerateMembers", "ManageMessages", "PinMessages", "ManageThreads",
  "ManageNicknames", "MuteMembers", "MoveMembers",
];

// Top to bottom, all placed right under Rabble's own role. Roles only add to
// EVERYONE_PERMISSIONS. Colors are hex; 0 means no color.
export const ROLES = [
  { name: "Founder", color: 0xd9469f, hoist: true, permissions: ["Administrator"] },
  { name: "Developer", color: 0x7c5cff, hoist: true, permissions: ["ViewAuditLog", "ManageWebhooks", "ManageMessages", "PinMessages", "ManageThreads", "MentionEveryone", "ManageEvents", "CreateEvents"] },
  {
    name: "Admin", color: 0xef4444, hoist: true,
    permissions: [...MODERATION, "ManageGuild", "ManageRoles", "ManageChannels", "ManageWebhooks", "ManageGuildExpressions", "CreateGuildExpressions", "ManageEvents", "CreateEvents", "MentionEveryone", "DeafenMembers", "ViewGuildInsights", "BypassSlowmode"],
  },
  { name: "Moderator", color: 0xf97316, hoist: true, permissions: [...MODERATION, "BypassSlowmode"] },
  { name: "Support Team", color: 0x22c55e, hoist: true, permissions: ["PinMessages", "BypassSlowmode"] },
  { name: "Partner", color: 0x38bdf8, hoist: true, permissions: [] },
  // Rabble gives and takes this one itself (SUPPORTER_ROLE_ID), so don't hand it out by hand.
  { name: "Pro Supporter", color: 0xf5b942, hoist: true, permissions: [] },
  { name: "Beta Tester", color: 0x14b8a6, hoist: false, permissions: [] },
  { name: "Translator", color: 0xa78bfa, hoist: false, permissions: [] },
  // Ping roles: members pick them in Onboarding (Channels & Roles).
  { name: "Announcements Ping", color: 0, hoist: false, permissions: [] },
  { name: "Updates Ping", color: 0, hoist: false, permissions: [] },
  { name: "Status Ping", color: 0, hoist: false, permissions: [] },
  { name: "Events Ping", color: 0, hoist: false, permissions: [] },
];

// The role Rabble keeps in step with Pro subscriptions (SUPPORTER_ROLE_ID).
export const SUPPORTER_ROLE = "Pro Supporter";

const STAFF = ["Developer", "Admin", "Moderator", "Support Team"];
const TALK = ["SendMessages", "SendMessagesInThreads", "CreatePublicThreads", "CreatePrivateThreads"];
// What Rabble needs where @everyone can't see or post: post logs (by webhook),
// run ticket panels and clean up.
const BOT_ACCESS = [
  "ViewChannel", "SendMessages", "SendMessagesInThreads", "CreatePrivateThreads", "EmbedLinks", "AttachFiles",
  "ReadMessageHistory", "ManageMessages", "ManageThreads", "ManageWebhooks",
];

const readOnly = (...posters) => [
  { target: "@everyone", deny: TALK },
  ...posters.map((target) => ({ target, allow: ["SendMessages", "SendMessagesInThreads"] })),
  { target: "@bot", allow: BOT_ACCESS },
];
const privateTo = (...roles) => [
  { target: "@everyone", deny: ["ViewChannel"] },
  ...roles.map((target) => ({ target, allow: ["ViewChannel"] })),
  { target: "@bot", allow: BOT_ACCESS },
];
const SUPPORT_HELPERS = ["Support Team", "Moderator"].map((target) => ({ target, allow: ["ManageThreads", "ManageMessages"] }));

const tags = (...list) => list.map(([name, emoji, moderated = false]) => ({ name, emoji, moderated }));

// Categories top to bottom; channels inherit their category's overwrites and
// add their own (`overwrites`, which win where the two disagree). `aliases`
// are other names the same channel may already have (it gets renamed).
export const CATEGORIES = [
  {
    name: "🦋 START HERE",
    overwrites: readOnly("Admin", "Developer"),
    channels: [
      { name: "welcome", kind: ChannelKind.TEXT, topic: "What Rabble is, and where everything is.", message: "welcome" },
      { name: "rules", kind: ChannelKind.TEXT, topic: "Read these before you post.", message: "rules", rules: true },
      { name: "announcements", kind: ChannelKind.ANNOUNCEMENT, topic: "Rabble news. Follow this channel to get it in your own server." },
      { name: "changelog", kind: ChannelKind.ANNOUNCEMENT, topic: "Every Rabble update, as it ships. Follow it to get updates in your server." },
      { name: "status", kind: ChannelKind.ANNOUNCEMENT, topic: "Outages, maintenance and fixes." },
    ],
  },
  {
    name: "💬 COMMUNITY",
    overwrites: [],
    channels: [
      { name: "general", kind: ChannelKind.TEXT, topic: "Chat about anything. Bot questions go in #help." },
      { name: "showcase", kind: ChannelKind.TEXT, topic: "Show off your server, your Rabble setup, your welcome cards.", slowmode: 30 },
      {
        name: "suggestions", kind: ChannelKind.FORUM, topic: "One idea per post. Search first and upvote ideas you like with 👍.",
        reaction: "👍", tags: tags(["Feature", "✨"], ["Dashboard", "🖥️"], ["Music", "🎵"], ["Moderation", "🛡️"], ["Planned", "🗺️", true], ["Done", "✅", true], ["Not planned", "🚫", true]),
        overwrites: SUPPORT_HELPERS,
      },
      { name: "off-topic", kind: ChannelKind.TEXT, topic: "Anything that isn't about Rabble." },
      { name: "bot-commands", kind: ChannelKind.TEXT, topic: "Try Rabble's commands here.", slowmode: 3 },
    ],
  },
  {
    name: "🛟 SUPPORT",
    overwrites: [],
    channels: [
      { name: "faq", kind: ChannelKind.TEXT, topic: "Quick answers. Check here before you ask.", message: "faq", overwrites: readOnly("Support Team", "Admin", "Developer") },
      {
        name: "help", kind: ChannelKind.FORUM, topic: "One post per question. Say what you tried and add a screenshot if you can. Never share your bot token.",
        tags: tags(["Setup", "🧰"], ["Dashboard", "🖥️"], ["Moderation", "🛡️"], ["Tickets", "🎫"], ["Music", "🎵"], ["Leveling", "📈"], ["Pro & billing", "⭐"], ["Solved", "✅", true]),
        overwrites: SUPPORT_HELPERS,
      },
      {
        name: "bug-reports", kind: ChannelKind.FORUM, topic: "What happened, what you expected, steps to repeat it, your server ID and a screenshot.",
        tags: tags(["Bot", "🤖"], ["Dashboard", "🖥️"], ["Music", "🎵"], ["Confirmed", "🐛", true], ["Fixed", "✅", true], ["Can't reproduce", "❔", true]),
        overwrites: SUPPORT_HELPERS,
      },
      // Set up the ticket panel here: dashboard > Tickets, or /tickets.
      { name: "open-a-ticket", kind: ChannelKind.TEXT, topic: "Private help with billing, your account or a safety issue.", overwrites: readOnly() },
    ],
  },
  {
    name: "⭐ PRO LOUNGE",
    overwrites: privateTo(SUPPORTER_ROLE, "Partner", ...STAFF),
    channels: [
      { name: "pro-chat", kind: ChannelKind.TEXT, topic: "Thanks for supporting Rabble. Chat with other Pro members and the team." },
      { name: "pro-help", kind: ChannelKind.TEXT, topic: "Priority help for Pro members.", overwrites: SUPPORT_HELPERS },
    ],
  },
  {
    name: "🔊 VOICE",
    overwrites: [],
    channels: [
      { name: "Lounge", aliases: ["General"], kind: ChannelKind.VOICE },
      { name: "Music", kind: ChannelKind.VOICE },
    ],
  },
  {
    name: "🛡️ STAFF",
    overwrites: privateTo(...STAFF),
    channels: [
      { name: "staff-chat", kind: ChannelKind.TEXT, topic: "Staff only." },
      // Discord sends Community notices here.
      { name: "mod-updates", aliases: ["moderator-only"], kind: ChannelKind.TEXT, topic: "Discord's Community updates.", updates: true, overwrites: [{ target: "Moderator", deny: ["SendMessages"] }, { target: "Support Team", deny: ["ViewChannel"] }] },
      { name: "mod-log", kind: ChannelKind.TEXT, topic: "Rabble's moderation log.", overwrites: STAFF.map((target) => ({ target, deny: ["SendMessages"] })) },
      { name: "server-log", kind: ChannelKind.TEXT, topic: "Rabble's server log: joins, edits, deletes, role changes.", overwrites: STAFF.map((target) => ({ target, deny: ["SendMessages"] })) },
      { name: "ticket-log", kind: ChannelKind.TEXT, topic: "Ticket transcripts.", overwrites: STAFF.map((target) => ({ target, deny: ["SendMessages"] })) },
      { name: "Staff Voice", kind: ChannelKind.VOICE },
    ],
  },
  {
    name: "🧪 DEVELOPMENT",
    overwrites: privateTo("Developer"),
    channels: [
      { name: "dev-chat", kind: ChannelKind.TEXT, topic: "Developers only." },
      { name: "github", kind: ChannelKind.TEXT, topic: "GitHub activity (add a webhook: repo Settings > Webhooks, URL + /github)." },
      { name: "deploys", kind: ChannelKind.TEXT, topic: "What went live, and when." },
    ],
  },
];

// Native Onboarding (Server Settings > Onboarding). Only set when it isn't
// switched on yet, so changes made in Discord stay.
export const ONBOARDING_PROMPTS = [
  {
    title: "What do you want to hear about?",
    singleSelect: false,
    required: false,
    options: [
      { title: "Announcements", description: "Big Rabble news", emoji: "📢", roles: ["Announcements Ping"] },
      { title: "Updates", description: "New features and fixes as they ship", emoji: "🆕", roles: ["Updates Ping"] },
      { title: "Status", description: "Outages and maintenance", emoji: "🚦", roles: ["Status Ping"] },
      { title: "Events", description: "Community events and giveaways", emoji: "🎉", roles: ["Events Ping"] },
    ],
  },
];

// First messages, posted only into an empty channel. {#name} becomes a channel
// link, {dashboard} the dashboard address. Each stays under 2,000 characters.
export const MESSAGES = {
  welcome: `# Welcome to Rabble 🦋
Rabble is an all-in-one Discord bot by Cedar Tech Solutions: moderation, logs, tickets, leveling, music and more, all set up from a web dashboard.

**Get started**
- Add Rabble and open the dashboard: {dashboard}
- Read the guide: {dashboard}/guide
- See what's new: {dashboard}/changelog
- Check if the bot is up: {dashboard}/status

**Find your way**
- {#rules}: read these first
- {#faq}: quick answers
- {#help}: questions about the bot, one post each
- {#bug-reports}: something is broken
- {#suggestions}: ideas for new features
- {#open-a-ticket}: private help with billing, your account or safety

Pick which pings you get under **Channels & Roles** at the top of the channel list.`,

  rules: `# Server rules
1. **Be respectful.** No harassment, hate speech, slurs or personal attacks.
2. **Keep it safe for work.** No NSFW, gore or shock content, including in names and avatars.
3. **No spam or advertising.** No server invites, self-promotion or DM ads.
4. **Use the right channel.** Bot questions go in {#help}, bugs in {#bug-reports}, ideas in {#suggestions}.
5. **Protect private info.** Never post a bot token, password, payment details or anyone's personal info. Staff will never ask for them.
6. **No scams or impersonation.** Staff have coloured roles in the member list. If someone DMs you claiming to be staff, check first.
7. **English in public channels**, so everyone can follow and staff can moderate.
8. **Follow Discord's rules:** https://discord.com/terms and https://discord.com/guidelines
9. **Listen to staff.** If you disagree with a decision, open a ticket in {#open-a-ticket} instead of arguing in chat.

**What happens if you break them:** a warning, then a timeout, then a ban. Serious cases (scams, threats, hate) can skip straight to a ban. Bans can be appealed with the link in the ban DM.`,

  faq: `# Frequently asked questions
**How do I add Rabble?**
Go to {dashboard}, press Add to Discord and pick your server. Then set it up from the dashboard.

**Is Rabble free?**
Yes. Every feature is free. Pro raises limits and adds extras, and it supports development: {dashboard}/pro

**Where do I set things up?**
On the dashboard. The guide explains every page and command: {dashboard}/guide

**The bot isn't responding.**
Check {#status} and {dashboard}/status first. Then make sure Rabble can see the channel and has the permissions the dashboard page asks for. Still stuck? Post in {#help}.

**I found a bug.**
Post in {#bug-reports} with what happened, what you expected, the steps to repeat it and your server ID.

**I have a billing question.**
Open a private ticket in {#open-a-ticket}. Never post receipts or card details in public channels.

**What data does Rabble keep?**
See the privacy policy: {dashboard}/privacy`,
};
