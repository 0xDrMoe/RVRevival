# Rabble

Rabble is an all-in-one Discord bot and web dashboard by Cedar Tech Solutions, made to run in many servers at once. It is built as a set of independent features, each one a group of slash commands, so new features can be added without touching the existing ones.

## Features

| Feature | Commands | Who can use it |
| --- | --- | --- |
| [Settings](#settings) | `/settings` | Manage Server |
| [Logs channel](#logs-channel) | `/settings logs-channel` | Manage Server |
| [Moderation](#moderation) | `/ban`, `/unban`, `/softban`, `/kick`, `/timeout`, `/untimeout`, `/warn`, `/note`, `/purge`, `/case`, `/modlogs`, `/clearwarns` | The matching Discord permission, or the mod role |
| [Channel and member tools](#channel-and-member-tools) | `/lock`, `/unlock`, `/slowmode`, `/role`, `/nick` | The matching Discord permission, or the mod role |
| [Server log](#server-log) | `/settings server-log-channel` (events and ignored channels on the dashboard) | Manage Server |
| [Automod](#automod) | `/settings automod …`, or the dashboard's Automod page | Manage Server |
| [Welcome and leave messages](#welcome-and-leave-messages) | `/welcome`, or the dashboard's Welcome & leave page | Manage Server |
| [Role panels](#role-panels) | `/rolepanel` | Manage Roles (members click the buttons) |
| [Custom commands](#custom-commands) | `/tag`, `/tags`, or the dashboard's Custom commands page | Everyone (`/tag`), Manage Messages or the mod role (`/tags`) |
| [Auto-responders](#auto-responders) | `/autoresponder`, or the dashboard's Auto-responders page | Manage Server |
| [Scheduled messages](#scheduled-messages) | `/schedule`, or the dashboard's Scheduled page | Manage Server |
| [Birthdays](#birthdays) | `/birthday`, or the dashboard's Birthdays page | Everyone (`set`, `remove`, `show`, `upcoming`), Manage Server (`setup`, `off`, removing someone else's) |
| [Event calendar](#event-calendar) | `/calendar`, `/event`, or the dashboard's Events page | Manage Server (calendars), staff, Manage Events or an event manager role (events), everyone (`/event list`, `/event info`, RSVPs) |
| [Reminders](#reminders) | `/remind` | Everyone |
| [Giveaways](#giveaways) | `/giveaway` | Manage Server or the mod role (members click Enter) |
| [Polls](#polls) | `/poll` | Manage Messages or the mod role (members click an answer) |
| [Starboard](#starboard) | `/starboard`, or the dashboard's Starboard page | Manage Server (everyone stars messages) |
| [Support tickets](#support-tickets) | `/tickets` | Manage Server (`panel`, `off`, `log`, `log-event`), ticket staff (the rest); members click Open a ticket |
| [Raid protection](#raid-protection) | `/raid`, or the dashboard's Raid protection page | Manage Channels or the mod role (`lockdown`, `end`, `status`), Manage Server (`gate`, `gate-off`, `alert`) |
| [Temporary roles](#temporary-roles) | `/temprole` | Manage Roles or the mod role |
| [Quarantine](#quarantine) | `/quarantine` | Manage Roles or the mod role (`role`: Manage Server) |
| [Anti-nuke](#anti-nuke) | `/antinuke`, or the dashboard's Anti-nuke page | The server owner (`status`: Administrator) |
| [Embed builder](#embed-builder) | The dashboard's Embed builder page, or `/embed` | Manage Server or a dashboard role that can change settings (`/embed`: Manage Messages or the mod role) |
| [Feeds](#feeds) | `/feed`, or the dashboard's Feeds page | Manage Server or a dashboard role that can change settings |
| [Server stats](#server-stats) | `/stats`, or the dashboard's Server stats page | Manage Server or a dashboard role that can change settings |
| [Sticky messages](#sticky-messages) | `/sticky`, or the dashboard's Sticky messages page | Manage Messages (dashboard: Manage Server or a dashboard role that can change settings) |
| [Media-only channels](#media-only-channels) | `/mediaonly`, or the dashboard's Automod page | Manage Channels (dashboard: Manage Server or a dashboard role that can change settings) |
| [Branding](#branding) | The dashboard's Branding page | Manage Server or a dashboard role that can change settings |
| [Settings backup](#settings-backup) | The dashboard's Backup page | Manage Server or a dashboard role that can change settings (anti-nuke: the server owner) |
| [Highlights](#highlights) | `/highlight` | Everyone |
| [AFK](#afk) | `/afk` | Everyone |
| [Server info](#server-info) | `/serverinfo` | Everyone |
| [Permission checkup](#permission-checkup) | `/checkup`, the dashboard's Overview and every page's warning | Manage Server |
| [Member and role info](#member-and-role-info) | `/userinfo`, `/avatar`, `/roleinfo` | Everyone |
| [Bot info](#bot-info) | `/botinfo`, `/ping`, `/vote` | Everyone |
| [Fun commands](#fun-commands) | `/coinflip`, `/roll`, `/choose`, `/8ball`, `/colorpreview` | Everyone |
| [Mass roles](#mass-roles) | `/massrole` | Manage Roles or the mod role |
| [Guide](#guide) | `/guide`, the dashboard's Guide page, or the public guide at `/guide` on the website (no login) | Everyone |
| [Dashboard link](#guide) | `/dashboard` | Everyone |
| [Ban appeals](#ban-appeals) | The dashboard's Ban appeals page | Manage Server or a dashboard role that can change settings (banned members fill in the form) |
| [Join-to-create voice](#join-to-create-voice) | `/voice` | Manage Server (`setup`, `off`), the channel's owner (`lock`, `unlock`), anyone in the channel (`claim`) |
| [Voice time](#voice-time) | `/voicetime`, `/userinfo`, or the dashboard's Voice time page | Everyone (`member`, `top`), Manage Server (`tracking`) |
| [Leveling](#leveling) | `/rank`, `/leaderboard`, `/levels`, or the dashboard's Leveling page | Everyone (`/rank`, `/leaderboard`), Manage Server (`/levels`) |
| [Country roles](#country-roles) | `/country`, `/country-staff`, `/country-help` | Everyone (`/country`), the staff role (`/country-staff`), Manage Server (`/country-help`) |
| [Permissions](#permissions) | The dashboard's Permissions page | The server owner or whoever added the bot |
| [Web dashboard](#web-dashboard) | https://rabble.bot | Manage Server, or a dashboard role |

Every reply is translated into English, Spanish, German, French, Portuguese, Italian or Arabic (see [Languages](#languages)).

### Settings

**`/settings`** (Manage Server only) sets the basics from Discord: the roles, the bot's channels and automod. Everything else (which server-log events are on, ignored channels and roles, log options, automatic punishments for warnings) is set on the dashboard's **Logging** and **Moderation** pages, and `/settings show` links there. Replies are only visible to the admin.

- **`/settings staff-role role:<role>`** adds a staff role, or removes it if it already is one (up to 5). Only members with a staff role can use `/country-staff`. `@everyone` is refused.
- **`/settings country-channel channel:<channel>`** limits `/country` to one channel (threads inside it work too) and keeps that channel clean: every message posted in it is deleted right away, including staff's and admins', so it only holds `/country` and the bot's own posts (like the `/country-help` guide). Threads inside it are not cleaned. The bot needs **View Channel** and **Manage Messages** there; `/settings` warns the admin if it doesn't have them. Messages already in the channel before it was set are left alone.
- **`/settings logs-channel channel:<channel>`** chooses the channel where the bot logs everything members do with it (see [Logs channel](#logs-channel)). The bot needs **View Channel**, **Send Messages**, **Embed Links** and **Attach Files** there; `/settings` warns the admin if it doesn't have them.
- **`/settings mod-log-channel channel:<channel>`** chooses where moderation cases are posted (see [Moderation](#moderation)). Without one, cases go to the logs channel.
- **`/settings server-log-channel channel:<channel>`** chooses where server events are logged (see [Server log](#server-log)). Nothing is logged until it's set.
- **`/settings mod-role role:<role>`** adds a role that can use the moderation, channel and member commands without the Discord permission, or removes it if it already is one (up to 5). Until one is set, the staff roles do. `@everyone` is refused.
- **`/settings automod …`** sets up automod (see [Automod](#automod)).
- **`/settings clear setting:<Staff role | /country channel | Logs channel | Mod-log channel | Server-log channel | Mod role | Switched-off log events | Ignored log channels | Ignored log roles | Log options | Automod | Automatic punishments for warnings>`** resets one setting, including the ones only the dashboard changes. Clearing Automod switches it off and resets every automod setting. Clearing the logs channel stops logging; clearing the log events switches them all back on.
- **`/settings show`** lists the current settings, with a link to the server on the dashboard (`DASHBOARD_URL`) for the rest.

Settings are saved in `data/bot.db` (see [Operational notes](#operational-notes)). If the staff role, the mod role or any of these channels is deleted, the bot forgets it automatically. The log channels need **View Channel**, **Send Messages**, **Embed Links** and **Attach Files**; `/settings` warns the admin if any is missing.

### Logs channel

Once an admin runs `/settings logs-channel`, the bot posts a compact embed there (member name and avatar, two or three lines, user ID in the footer) for:

- **Every command anyone runs**, with who ran it, the channel, the options they picked or typed, and how it ended:
  - **Success** (green): it did what was asked.
  - **Refused** (yellow): not allowed, bad input, or nothing to do (for example a second `/country`, an unknown country, or `/country-staff` without the staff role).
  - **Failed** (orange): allowed, but the bot couldn't do it, usually because of a missing permission or the role hierarchy.
  - **Error** (red): the command crashed, or Discord cancelled it. The details stay in the bot's console log. A crash gets a reference code like `E-7F3A9C`: the member sees it in the error reply, the log entry names it, and the console log line has it as `ref`, so `pm2 logs rabble-bot | grep E-7F3A9C` finds the exact error. Dashboard errors work the same way (the error message shows the code; search `pm2 logs rabble-dashboard`).
  The embed includes the reply the member got, in English.
- **Every message deleted from the `/country` channel**, with its author, the full text exactly as written (in a code block, so it can't ping or format anything), every attachment and sticker, and the user and message IDs. Attachments are downloaded before the message is deleted and re-uploaded with the log entry, since their links stop working once the message is gone (up to 8 MB and 10 files per message; anything bigger is listed with its name and size). If the bot can't delete messages there, that is logged once until a delete works again.

Showing the text needs the **Message Content** intent (see [Setup](#setup), step 1). If it's off, the bot still starts, warns in the console, and logs deleted messages without their text.

**No double entries.** A command whose success already posts its own entry isn't logged again as a command use: moderation commands that make a case or a mod-log entry (`/ban`, `/kick`, `/timeout`, `/warn`, `/note`, `/clearwarns`, `/lock`, `/slowmode`, `/role`, `/nick`, `/purge`, `/massrole`, `/quarantine`, `/temprole`, `/raid lockdown` and `end`, …) and ticket actions that the ticket log records (`/tickets close`, `add`, `remove`, `claim`, and the ticket buttons and forms). Refusals, failures and errors are still logged here. Likewise the server log skips nickname, role and timeout changes the bot made for a moderation action, and the "member left" entry after a ban or kick by the bot, since the case says so.

**Dashboard changes** go to the logs channel too (or the channel picked for them on the Logging page), titled with what happened and linked to the Activity page. Settings changes list only what changed, at most 6 lines per setting (for example `Bans: none → #bans` or `Rules › Spam › Action: delete → timeout`), each setting in its own section.

Autocomplete suggestions aren't logged. Log entries are always in English, since only staff read them. Mentions in log entries never ping anyone, and typed text is shown as code, so it can't add formatting. The bot needs **View Channel**, **Send Messages**, **Embed Links** and **Attach Files** in the logs channel; without Attach Files, entries are posted without the saved files. If the bot can't post there at all, commands keep working and the console log warns once until posting works again. Log entries contain what members wrote, so make the logs channel visible to staff only.

**Webhook posting.** With **Manage Webhooks** in a log channel (logs, mod-log or server-log), the bot makes one webhook there, named and pictured like the bot, and posts entries through it. Webhook posts have their own rate limits, so a busy log doesn't slow down the bot's replies and other messages. Entries that come in while a post is still on its way are sent together, up to 10 per message, so a burst of deletions or joins takes a few messages instead of dozens. Moderation cases always get a message of their own, so `/case reason` can update them. If the bot doesn't have Manage Webhooks, or the webhook is deleted, the bot posts as itself (and makes a new webhook next time when it can); entries look the same either way.

### Moderation

Dyno-style moderation. Every action gets a numbered case (per server, never reused), is posted in the mod-log channel, and the member is DMed when possible. Replies to the moderator are private; the mod log is the public record.

| Command | What it does | Permission |
| --- | --- | --- |
| `/ban user [reason] [duration] [delete-messages]` | Bans a member, or anyone by pasted user ID. With a `duration` (`1d`, `2w`, up to `365d`) it's a temporary ban: the bot lifts it when it ends, even after a restart, and records an Unban case. `delete-messages` also deletes their last hour to 7 days of messages. | Ban Members |
| `/unban user [reason]` | Lifts a ban (paste the user ID). | Ban Members |
| `/softban member [reason] [delete-messages]` | Bans and immediately unbans a member to wipe their recent messages (the last day unless `delete-messages` says otherwise). They can rejoin with an invite. | Ban Members |
| `/kick member [reason]` | Removes a member; they can rejoin with an invite. | Kick Members |
| `/timeout member duration [reason]` | Discord's own timeout (`10m`, `1h`, `1d`, up to `28d`): no chatting, reacting or talking. | Timeout Members |
| `/untimeout member [reason]` | Ends a timeout early. | Timeout Members |
| `/warn member reason` | A warning: DMed to the member and kept in their history. | Timeout Members |
| `/note user note` | A private note in someone's history (they can have left). The member isn't told. | Timeout Members |
| `/purge` with one of `any`, `user`, `bots`, `humans`, `links`, `invites`, `images`, `files`, `embeds`, `mentions`, `text`, `match`, `not`, `startswith`, `endswith`, `after`, `before`, `between`, `duplicates`, `reactions`, `everywhere` | Deletes up to 500 recent messages in the channel, Dyno style: the last few, one member's, one kind, by their text, after, before or between messages, or repeats; `reactions` clears reactions. `everywhere member` deletes one member's newest messages in every channel at once, found with Discord's message search (only in channels the moderator can see and where the bot has Manage Messages and Read Message History; the mod log gets a transcript per channel). Filtered purges search the last 1,000 messages. Pinned messages and messages older than 14 days (a Discord limit) are kept. The mod log gets a transcript of what was deleted, as an `.html` page that looks like the chat. | Manage Messages |
| `/case view number` | Shows a case. | Timeout Members |
| `/case reason number reason` | Changes a case's reason; its mod-log post is updated too. | Timeout Members |
| `/case delete number` | Deletes a case. | Manage Server |
| `/modlogs user [type]` | A member's cases, newest first, in pages of 10 with **Previous** and **Next** buttons. A menu opens any case in full (reason, moderator, time, duration, status, links to the mod log post and the dashboard). | Timeout Members |
| `/clearwarns user` | Deletes all of a member's warnings (other cases stay). Posted in the mod log. | Manage Server |

- **Who can moderate.** Members with the permission in the table, **or** with the mod role from `/settings mod-role` (the staff role from `/settings staff-role` until a mod role is set, unless a [permission setup](#permissions) was chosen), **or** with a role given the command on the [Permissions](#permissions) page. With *Discord permissions count* off on that page, the permission alone isn't enough (Administrators aside). `/case delete` and `/clearwarns` always need Manage Server. None of this needs any setup under *Server Settings > Integrations*: everyone sees the commands in Discord's list, and the bot refuses anyone who isn't allowed.
- **Hierarchy.** Nobody can act on themselves, the server owner or the bot, or on anyone whose highest role is equal to or above theirs (the owner can act on anyone). The bot also refuses when the member's highest role is equal to or above its own, and Discord never allows timing out administrators. These are checked before anything happens.
- **DMs.** The member is DMed in the server's language: before a ban, softban or kick (afterwards there's no shared server), after a timeout, timeout removal or warning. Notes are never sent. If their DMs are closed, the action still happens; the reply and the case say the DM couldn't be sent.
- **Audit log.** Discord's audit log shows the reason followed by `(by <moderator>)`, since the bot is the one acting.
- **Actions done outside the bot** (right-click > Ban, Kick or Timeout in Discord, or another bot) still get a case, with the moderator and reason read from the audit log. This needs **View Audit Log**; without it the moderator shows as unknown, and kicks can't be told apart from members leaving, so they aren't recorded.
- **Storage.** Cases live in `data/bot.db`, an SQLite database using Node's built-in `node:sqlite` (no extra install). Node prints an "SQLite is an experimental feature" warning at startup; that's expected.
- **Reason suggestions.** The `reason` box on `/ban`, `/kick`, `/timeout`, `/warn` and the others suggests the reasons this server's moderators use most, matching what's typed. Automod and threshold reasons are left out. Only moderators see suggestions.
- **Automatic punishments for warnings** (warning steps). On the dashboard's Moderation page, up to 5 steps like *3 warnings within 7 days → time out for 1 hour*. They apply after **every** warning: `/warn`, the Warn app and automod rules set to *Delete and warn*. When a warning makes the member's count of warnings in that many days reach a step exactly, the bot times out, kicks or bans them, and that becomes its own case (moderator: the bot, reason `Automatic punishment: …`). The step with the most warnings wins. If the member's role is above the bot's, the moderator is told it couldn't act. Automod used to have its own 24-hour escalation; on startup it's moved into the steps as a step within 1 day (`src/moderation/warnStepsMigration.js`), and older backups are converted the same way when restored.
- **Right-click apps.** *Report message* (anyone, on a message) asks for a reason and posts the report in the mod-log channel (else the logs channel) with **Delete message**, **Time out 10 min** and **Dismiss** buttons; each message can only be reported once while open, a member can send 5 reports per 10 minutes, and each report shows how often the author was reported in 30 days. *User info* (anyone) and *Moderation history* (moderators) on a member show the same card as `/userinfo` and `/modlogs`, only to you.
- **Banned look-alikes.** When someone is banned the bot remembers their avatar and a letters-only form of their name (newest 1,000 bans per server, forgotten on unban). The server log's join entry says *Looks like banned @user (same avatar / similar name)* when a new member matches. It's only a hint: nothing is done to the member.

The mod-log embeds show the case number, action, member, moderator, duration and end time, reason, and whether the DM arrived. They are in English like the other logs; `/case view` and `/modlogs` reply in the moderator's language.

### Channel and member tools

| Command | What it does | Permission |
| --- | --- | --- |
| `/lock [channel] [reason]` | Stops `@everyone` from posting and creating threads in a channel (this one by default), and posts a notice there first. | Manage Channels |
| `/unlock [channel] [reason]` | Undoes `/lock`, resetting those permissions to the channel's default, and posts a notice. | Manage Channels |
| `/slowmode duration [channel]` | Members can post once per `duration` (`10s`, `5m`, `1h`, up to `6h`; `off` turns it off). | Manage Channels |
| `/role add\|remove member role [reason]` | Gives or takes a role. Nobody can hand out a role at or above their own highest role or the bot's, `@everyone`, or a role managed by a bot or integration. A role with admin or moderator permissions can only be given by the server owner or an administrator (also with `/role change` and `/temprole add`). | Manage Roles |
| `/role change member add remove [reason]` | Gives one role and takes another away in one go, with the same role rules for both. The role is given first; if taking the other one fails, the first is taken back. | Manage Roles |
| `/role in in-role role [action]` | Gives `role` to (or with `action` takes it from) every member who has `in-role`. Shows the member count with a Confirm button (5 minutes), then runs as a [mass role](#mass-roles) job. | Manage Roles |
| `/role create name [color] [hoist] [mentionable] [reason]` | Makes a new role with no permissions, at the bottom of the role list. | Manage Roles (the member's own) |
| `/role delete role [reason]` | Deletes a role after a Delete role button (5 minutes, same member). Counts toward the anti-nuke role limit of whoever asked. | Manage Roles (own) |
| `/role rename\|color\|hoist\|mentionable\|icon role …` | Changes a role's name, colour, separate listing, mentionability or icon (icons need boost level 2). | Manage Roles (own) |
| `/role move role where target` | Moves a role to just above or below another; the new place must stay below the member's highest role and the bot's. | Manage Roles (own) |
| `/role permissions role action permission` | Gives or takes one permission. Never Administrator; never a permission the member lacks; admin or moderator permissions only by the owner or an administrator. | Manage Roles (own) |
| `/role clone role [name]` | Copies a role's colour, settings and permissions, under the same permission rules. | Manage Roles (own) |
| `/role list`, `/role info role [private]` | Every role with its member count; the `/roleinfo` card. | Manage Roles |
| `/nick member [nickname]` | Changes a member's nickname; leave it empty to reset it. | Manage Nicknames |

The mod role can use these too, and the same hierarchy rules as moderation apply (moderators may change their own roles and nickname). Each change is posted in the mod-log channel. The bot needs **Manage Channels** and **Manage Roles** in the channel to lock it, **Manage Channels** for slowmode, and **Manage Nicknames** for `/nick`; replies say so when it can't.

### A channel for each log type

On the dashboard's Logging page, **Where each log goes** lets an admin pick a channel for any single kind of log entry. It has four parts:

| Part | Kinds | Default channel |
|---|---|---|
| Bot activity | command and button uses, messages the bot deleted, dashboard changes | the logs channel |
| Moderation | each case action (bans, softbans, unbans, kicks, timeouts, timeouts removed, warnings, notes), each other action (warnings cleared, channel locks, slowmode, `/role`, `/nick`, purges, mass roles, temporary roles, quarantines), automod deletions, raid alerts, raid lockdowns, anti-nuke alerts | the mod-log channel, else the logs channel |
| Server log | each server-log event | the server-log channel |
| Tickets | each ticket event | the ticket log channel, else the "other moderation actions" channel, else the mod-log channel |

The groups *Moderation cases*, *Other moderation actions* and *Raid and anti-nuke alerts* also have an "all of them" choice: an entry goes to its own kind's channel, else its group's, else the default. Each picker's empty choice says where that kind goes right now (*Default: #mod-log*, *Same as Moderation cases: #cases*), and it follows the channels picked above it as they change. Switching an event off (server log or ticket log) still stops it everywhere. A deleted channel goes back to the default by itself. Each channel gets the bot's own webhook, so routed logs post the same way as the main ones.

### Server log

Once an admin runs `/settings server-log-channel`, the bot posts there when:

- **A message is edited** (before and after, with a link to it) or **deleted** (its text and attachment names). Messages the bot never saw (sent before it last started) are logged without their text.
- **Messages are bulk-deleted** by someone else, with an `.html` transcript.
- **A member joins** (account age, flagged if under 7 days old, and member count) or **leaves** (when they joined and the roles they had).
- **A member's nickname or roles change.**
- **A voice channel's status is set, changed or cleared** (the line under its name), with who did it. The song statuses the bot sets itself while playing music aren't logged.

Admins can switch any of these off on the dashboard's Logging page, and stop logging messages from noisy channels or whole categories there too. Messages from bots and webhooks, and messages the bot deletes itself (the `/country` channel and `/purge`, which are already logged), are skipped. Message text needs the **Message Content** intent; joins, leaves and member changes need the **Server Members** intent (see [Setup](#setup), step 1). If either is off, the bot still starts and logs what it can. Entries are in English and never ping anyone. Make this channel visible to staff only.

### Automod

Automod checks every new, edited and forwarded message and acts on the first rule it breaks. It's off until an admin switches it on, and each rule is off until switched on. A forward is read as what it shows: the text, files and link previews of the message it carries (its mentions ping no one, so they aren't counted). A poll's question and answers are read by the rules about what a message says (scam links, banned words, invites, links), not by the ones about how it looks (capitals, emoji, lines).

| Rule | Catches |
| --- | --- |
| Scam links | Look-alike Discord and Steam sites (`dlscord.gift`, `steamcommunlty.com`, `xn--` look-alike letters), masked links whose text shows one website but open another, and "free Nitro" bait next to any outside link. Checked first; times out by default. |
| Flagged media | Pictures, videos and link previews that Discord's own content scanning marks as explicit, gore or self-harm (the flags on attachments and embeds). The bot never downloads or opens the files. Explicit media is left alone in age-restricted channels; gore and self-harm are caught everywhere. Discord can add the mark a few seconds after a message is sent (it arrives as an edit), and the rule acts then. Files the bot passes on from a ticket form are checked as the member's own. Deletes by default. |
| Banned words | A word or phrase from the server's list. Whole words only, unless it starts or ends with `*` (`bad*` catches "badly"). Capitals, accents and number swaps (`n00b`) don't hide a word. |
| Invite links | Discord invites to other servers (`discord.gg`, `discord.com/invite`, `dsc.gg`, `discord.me`). Invites to this server are allowed. |
| Links | Links to websites that aren't on the allowed list. GIFs from Tenor and Discord's own links are always allowed. |
| Mass mentions | A message mentioning at least N different members or roles (default 5). |
| Spam | N messages within S seconds (default 6 in 5). The whole burst is deleted. |
| Repeated messages | The same text sent N times within a minute (default 3). |
| Too many capitals | At least P% capitals (default 70%) in a message with at least L letters (default 15). |
| Too many emoji | N or more emoji in one message (default 10), counting the server's own emoji. |
| Too many lines | N or more lines in one message (default 15). |
| Glitched text | "Zalgo" text: several letters each buried under 3+ stacked accent marks. Normal accents and scripts like Hindi, Arabic and Thai never match. |

Each rule's action is one of: **delete the message**, **delete and warn** (a warning case, DMed to the member), or **delete and time out** (a timeout case, default 10 minutes). Every time, the member is told in the channel (the notice disappears after a few seconds); deletions without a case are noted in the mod log. Cases are recorded with the bot as the moderator and `Automod · <rule>: "<message>"` as the reason, so `/modlogs` and the dashboard show them like any other. If the bot can't time out a member (their role is above the bot's), it warns instead. After it warns or times out a member, more broken rules in the next 10 seconds only delete, so one burst of spam doesn't stack up cases.

**Escalation** (off by default): once a member has N warnings in 24 hours (from automod or moderators), automod also times them out, kicks or bans them.

**Never checked:** bots, webhooks, members with **Manage Messages** in the channel or the mod role, exempt roles, exempt channels (including their threads, and every channel of an exempt category), and the `/country` channel.

Admins set it up on the dashboard's **Automod** page, or with:

- `/settings automod toggle enabled:<true | false>` switches automod on or off.
- `/settings automod rule rule:<rule> enabled:<true | false> action:<action>` switches a rule on or off and picks its action (left out: unchanged).
- `/settings automod limit setting:<limit> value:<number>` changes a number: mentions per message, spam messages and seconds, repeats, capitals percent and minimum letters, emoji per message, lines per message and timeout length (suggested as you type).
- `/settings automod word word:<word>` adds a banned word, or removes it if it's already listed (up to 200).
- `/settings automod allow-site site:<website>` allows links to a website and its subdomains, or stops allowing it.
- `/settings automod exempt-role role:<role>` and `exempt-channel channel:<channel or category>` add or remove an exemption.
- What happens after too many warnings is set on the dashboard's Moderation page (see Automatic punishments for warnings); automod's warnings count toward it.
- `/settings automod show` lists everything (banned words as spoilers).

Reading messages needs the **Message Content** intent; without it only spam and mention counts work. Deleting needs **Manage Messages**, timeouts **Moderate Members**, which the invite link already includes.

### Message variables

Messages the bot posts can use variables: words in curly brackets that it fills in, like `{user}`. There is one list for every feature, in `src/dashboard/public/variables.js`, used both by the bot (to fill and check messages) and by the dashboard, so each variable means the same thing everywhere.

| Variable | What it is | Works in |
|---|---|---|
| `{user}` | A mention of the member (never pings) | welcome, leave and welcome DM, level-up, birthday (everyone that day), auto-responders, tickets |
| `{username}` | The member's display name as text | welcome, leave and welcome DM, level-up, auto-responders, tickets, voice channel names |
| `{server}` | The server's name | welcome, leave and welcome DM, level-up, birthday, auto-responders, tickets |
| `{members}` | The member count | welcome, leave and welcome DM, stats counters |
| `{channel}` | The channel the message was sent in | auto-responders |
| `{level}` | The level just reached | level-up |
| `{number}`, `{staff}`, `{category}` | Ticket number, staff role mentions, ticket type | ticket intros and thread names |
| `{title}`, `{link}`, `{author}`, `{feed}`, `{game}` | The post | feed messages |
| `{humans}`, `{bots}`, `{boosts}`, `{tier}`, `{channels}`, `{roles}` | Server counts | stats counters |

- Every message box on the dashboard lists the variables it can use under it (click one to add it at the cursor), warns while you type about anything that isn't one of them, and shows a preview with example values.
- Saving a message with a variable it can't use, like `{usr}` or `{level}` in a welcome message, is refused by the dashboard and by the slash commands, with a message saying what it can use instead. Other curly brackets, like `{1,2}`, are left alone.
- Older spellings keep working in saved messages: `{count}` (welcome) is `{members}`, `{name}` (voice) is `{username}`.

### Welcome and leave messages

When someone joins, the bot can post a welcome message in a channel, DM them, and give them **autoroles** (starter roles, up to 10). When someone leaves, it can post a leave message. Bots get none of this. If the server makes new members accept the rules first (membership screening), autoroles wait until they've accepted, unless **Give autoroles right away** is switched on (dashboard, Roles & panels page); then members get them as soon as they join, before accepting the rules.

Messages can use `{user}` (a mention), `{username}`, `{server}` and `{members}` (the member count; the old `{count}` still works), up to 1000 characters (see [Message variables](#message-variables)). Only `{user}` pings anyone. Unset messages use a default in the server's language: *Welcome to {server}, {user}! You're member #{members}.* and *{username} has left the server.*

Admins set it up on the dashboard's **Welcome & leave** and **Roles & panels** pages, or with:

- `/welcome channel channel:<channel>` and `/welcome leave-channel channel:<channel>` switch welcome or leave messages on, in that channel.
- `/welcome message text:<…>`, `/welcome leave-message text:<…>` and `/welcome dm text:<…>` set the messages. Type `\n` for a new line.
- `/welcome autorole role:<role>` adds an autorole, or removes it if it's already one. Bot roles, `@everyone` and roles with moderator permissions (the same list as role panels: Ban, Kick, Timeout, Manage Messages and so on) are refused, and the bot skips any autorole that gains them later.
- `/welcome off what:<Welcome messages | Leave messages | Welcome DM | Autoroles | Custom messages>` switches one off (custom messages go back to the default).
- `/welcome test` previews everything privately, with you as the new member. `/welcome show` lists the setup.

Giving roles needs **Manage Roles** and the bot's role above the autoroles.

**Roles on rejoin.** `/welcome persist enabled:true` (or the switch on the dashboard's **Roles & panels** page) makes the bot remember members' roles when they leave and give them back when they rejoin, so leaving can't shake off a restricted role. Roles with moderator permissions (ban, kick, manage anything, mention everyone…), bot and booster roles, and roles above the bot are never given back automatically; the dashboard can also list roles to never give back. Saved roles are used once and forgotten after a year. Quarantined members keep their [quarantine](#quarantine) instead.

**Community servers should use Onboarding.** Discord's own Onboarding (Server Settings → Onboarding) gives new members roles and lets them pick their own, so on a Community server we recommend it over autoroles and role panels. `/welcome autorole`, `/welcome show`, `/rolepanel create`, saving a new panel in `/rolepanel setup` and the dashboard's Roles & panels page say so when the server is a Community server. Autoroles and role panels are there for servers that don't use Onboarding.

### Role panels

A role panel is a message with a button per role. Members click a button to get the role, and click again to take it off. Good for platforms (PC, PlayStation, Xbox), regions, and ping roles for events or playtests. In **Pick only one role** mode, picking a role takes away the panel's other roles.

**Confirmations.** Before a role is added or removed, the bot privately asks the member to **Confirm** ("Add the @PC role?", "Remove the @PC role?", or "Switch to @PC?" naming the role a one-role panel takes away), with **Cancel** next to it. The country guide's buttons ask too, and say only staff can change the country afterwards. Each member can press **Turn off confirmations** (or **Turn on confirmations**) under the bot's reply; that choice is per server, saved in `data/bot.db` (table `role_confirm_prefs`) and forgotten when they leave. The server's default is on, and can be switched on the dashboard's Roles & panels page (**Role pick confirmations**).

- `/rolepanel setup panel:<panel>` opens a private editor (only you see it). Leave `panel` out to pick a panel from a list, create a new one, or delete one. Its buttons: **Add roles** (a role menu, up to 25 roles at once), **Edit a role** (emoji and button text), **Remove roles**, **Edit message** (title and text), **Channel**, the mode, **Save** (or **Post panel** for a new one), **Cancel all changes** and **Delete panel** (asks first). Every change is a draft until you save; drafts are kept in memory only and close after 30 idle minutes or a restart. Saving checks every role again.
- `/rolepanel create channel:<channel> title:<…> description:<…> mode:<Pick any number | Pick only one>` posts a new, empty panel (up to 10 per server).
- `/rolepanel add panel:<panel> role:<role> emoji:<emoji> label:<text>` adds a button (up to 25 per panel); adding a role that's already there updates its emoji and label.
- `/rolepanel remove panel:<panel> role:<role>` removes a button; `/rolepanel delete panel:<panel>` deletes the panel and its message.
- `/rolepanel list` lists the panels.
- The dashboard's **Roles & panels** page lists them too, and makes, changes and deletes them with the same checks: **New panel** (or **Edit**) opens an editor with a live preview for the channel, title, text, mode and roles (emoji, button text and order for each). Saving posts the panel, or edits its message in place; a deleted message is posted again, and moving a panel to another channel posts it there and deletes the old message. Roles above the bot (or above you, unless you're the owner) are refused when saving.

Panels are edited in place; if the message was deleted, the next change posts it again. Roles with moderator or admin permissions (Administrator, Manage Server/Roles/Channels/Messages, Ban, Kick, Timeout, Mention Everyone and similar), bot roles, `@everyone`, roles above the bot and roles above your own top role can't go on a panel, and each click checks the role again.

### Custom commands

Saved answers that staff write once and anyone can post: the download link, how to report a bug, the FAQ.

- `/tag name:<tag> user:<member>` posts the saved answer in the channel. `user` is optional and pings that member above it; nothing in the saved text itself can ping anyone. Each member can post one every 5 seconds.
- `/tags add name:<name>` opens a form to write a new one (several lines are fine, up to 2000 characters). Names use lowercase letters, numbers and dashes, up to 32 characters; `Download Link` becomes `download-link`.
- `/tags edit name:<tag>` opens the form with the current text. `/tags remove name:<tag>` deletes one. `/tags list` lists them.

`/tags` needs **Manage Messages** or the mod role. Up to 50 per server. Admins can also add, edit and remove them on the dashboard's **Custom commands** page, which also has ready-made templates (rules, how to ask for help, reporting, roles, invite link, socials) in the dashboard's language: **Use** adds one to the list to edit before saving.

### Auto-responders

The bot answers messages that match a trigger, like "how do I download" or "server ip". Discord's own AutoMod can block or flag words but can't reply, so this fills that gap.

- `/autoresponder set trigger:<text> [match] [channel]` opens a form for the reply (several lines, up to 2000 characters). Using it with a trigger that already exists changes that one; leaving `match` or `channel` out keeps what was saved.
- `match`: **anywhere in the message** (default), **as whole words** ("ip" doesn't match "ship"), **the whole message** or **the start of the message**. Case and extra spaces don't matter. Triggers are up to 60 characters.
- `channel` limits it to one channel or category (threads count as their channel); without it, it answers everywhere.
- In the reply, `{user}` mentions the author without pinging, `{server}` is the server's name and `{channel}` the channel. Nothing in a reply can ping anyone.
- `/autoresponder remove trigger:<text>` deletes one; `/autoresponder list` lists them.

Needs **Manage Server**. Up to 25 per server. Each answers at most once every 30 seconds per channel, never answers bots, and skips messages automod acted on. Reading messages needs the **Message Content** intent. They're also on the dashboard's **Auto-responders** page, with ready-made templates (say hello back, where to get roles, the rules, the invite link, how to report, quiet chat) to start from.

### Scheduled messages

Messages the bot posts later, once or on repeat: event reminders, a weekly update, a rules refresher. Discord can schedule events, but not messages.

- `/schedule add channel:<channel> in:<duration> [every:<duration>]` opens a form for the message (several lines, up to 2000 characters). `in` is when it's first posted (1 minute to 1 year, like `30m`, `2h`, `1d12h`, `1w`); `every` repeats it (at least `1h`, at most a year). Without `every` it's posted once.
- `/schedule list` shows each message's number, channel, next post and repeat. `/schedule remove message:<number>` deletes one.
- Mentions in the message (`@everyone`, roles, members) only ping if whoever scheduled it has **Mention Everyone**; otherwise they show without pinging.
- Repeating messages keep their rhythm: runs missed while the bot was offline are skipped, not posted all at once. A message whose channel was deleted is deleted too; one the bot can't post (missing permissions) is logged in the console and tried again next time.

Needs **Manage Server**. Up to 25 per server. The bot needs View Channel and Send Messages in the channel. The dashboard's **Scheduled** page does the same, with the time picked in your own time zone.

### Birthdays

Members save their birthday; on the day, the bot posts a greeting and gives a birthday role. Discord has no birthday feature.

- `/birthday set month:<1-12> day:<1-31>` saves yours. Only the month and day are kept, never the year. `/birthday remove` forgets it, `/birthday show [user]` shows a saved one, and `/birthday upcoming` lists the next 10 in the server.
- `/birthday setup [channel] [role] [timezone] [message]` turns it on (a channel, a role, or both); options left out keep what was saved. The day starts at midnight in `timezone` (default UTC, suggested as you type). In `message`, `{user}` is the member (several on the same day are greeted together) and `{server}` the server's name; `\n` starts a new line. `/birthday off` turns it off; saved birthdays are kept.
- The birthday role is taken back the next day. It can't have moderator permissions and must be below the bot's highest role.
- 29 February birthdays are celebrated on the 28th in other years. Members who leave the server are forgotten (needs the Server Members intent).

Saving and viewing birthdays is open to everyone; `setup`, `off` and removing someone else's need **Manage Server**. The same settings are on the dashboard's **Birthdays** page.

### Reminders

Anyone can ask the bot to remind them about something later: a tournament check-in, a stream, an event.

- `/remind set in:<time> about:<text>` sets one. Times look like `10m`, `2h`, `1d 12h` or `90` (minutes), from 1 minute to 365 days ahead.
- When it's due, the bot posts it in the same channel and pings only that member. With `private:true` it comes by DM instead.
- `/remind list` shows your reminders in the server, and `/remind cancel reminder:<…>` cancels one (it suggests yours as you type).

Up to 25 per member per server. Reminders are saved in `data/bot.db`, so they survive restarts; one that came due while the bot was offline is sent as soon as it's back. If the bot can't post in the channel (when it's set, or later), the reminder comes by DM, and if the member's DMs are closed too, it's dropped.

### Giveaways

Staff post a giveaway, members click **🎉 Enter**, and the bot picks random winners when time is up.

- `/giveaway start prize:<…> duration:<time>` posts it in this channel. Optional: `winners` (1 to 20, default 1), `channel`, and `role` (only members with that role can enter). Durations go from 1 minute to 30 days.
- Members click **Enter** to join and click again to leave. The entry count on the message updates every few seconds.
- When it ends, the message shows the winners and the bot announces them in the channel, pinging only the winners. Winners are picked at random among entrants still in the server (and still holding the role, if one was required).
- `/giveaway end` ends one early, `/giveaway cancel` stops one without winners, `/giveaway reroll` picks new winners for an ended giveaway (never someone who already won it), and `/giveaway list` shows the running ones.

Needs **Manage Server** or the mod role. Up to 10 running per server. Giveaways are saved in `data/bot.db`, so they survive restarts; one that ended while the bot was offline is drawn as soon as it's back. Ended giveaways can be rerolled for 30 days. Entering isn't posted in the logs channel, so a big giveaway doesn't flood it.

### Polls

Staff post a poll with one button per answer (2 to 10). Members vote with a click, and the message shows a bar, a share and a count for each answer as votes come in.

- `/poll create question:<…> option-1:<…> option-2:<…>` posts it in this channel. Optional: `option-3` to `option-10`, `duration` (1 minute to 90 days; without one the poll stays open until `/poll end`), `choices` (how many answers a member can pick, 1 by default), `anonymous` (who voted for what is never shown, even to staff, and can't be changed later), `hide-results` (numbers only when the poll ends), `role` (only that role votes) and `channel`.
- `/poll edit` changes an open poll: `question`, `duration` (`none` takes the end time off), `choices`, `hide-results`, `role` (`@everyone` lifts the limit), `option` with `text` to reword an answer, `add-option` and `remove-option`. Votes stay, except for a removed answer.
- `/poll end` closes one now and posts the outcome under it, `/poll reopen` opens an ended poll again with its votes, `/poll delete` removes the poll, its message and its votes, `/poll results` shows the results privately (with a file of who voted for what unless the poll is anonymous), and `/poll list` shows the open polls and the latest ended ones.

Needs **Manage Messages** or the mod role. Up to 5 open per server (15 with Pro). Polls are saved in `data/bot.db` (migration 71: `polls`, `poll_votes`), so they survive restarts; one whose time ran out while the bot was offline is closed as soon as it's back. Ended polls are kept 30 days. Deleting a poll's message deletes the poll. Votes aren't posted in the logs channel, and members can delete theirs with `/mydata`.

### Starboard

When a message gets enough ⭐ reactions, the bot reposts it in a starboard channel with the author, text, first image and a **Jump to message** button, and keeps the star count up to date.

- `/starboard set channel:#starboard` turns it on. Optional: `threshold` (stars needed, 1 to 50, default 3) and `emoji` (default ⭐; a custom emoji from the server works too). Running it again changes those.
- `/starboard show` shows the settings and `/starboard off` turns it off (posts already on the board stay). The same settings are on the dashboard's **Starboard** page.
- The author's own star and bots don't count. If the stars drop below the threshold, the starboard post is deleted, and if the original message is deleted, so is its post. If staff delete a starboard post, that message never goes back on the board.
- Messages from channels @everyone can't see never go on a starboard @everyone can see, and messages from age-restricted channels only go on an age-restricted starboard. Messages in the starboard channel itself can't be starred onto it.

Needs **Manage Server**. The bot needs View Channel, Send Messages and Embed Links in the starboard channel, and Read Message History in the channels people star in. Message text needs the **Message Content** intent.

### Quotes

Members turn messages into quote cards, like the popular quote bots: right-click a message, **Apps** > **Make it a quote**. The bot posts a picture card (the author's avatar fading into the card on the left, their words centred on the right, "- Name" and @username under them, a small `Rabble · #12` mark) and saves it in the server's numbered quote book.

- **Under every card:** Light/Dark, Colour (avatar in colour or greyscale), Bold, Refresh (the newest name and avatar), a font menu (Noto Sans, Noto Serif, Noto Sans Mono, Kalam, Varela Round), a colour theme menu (black and white, Rabble violet, ocean, forest, sunset, rose), **Remove my quote**, **To GIF** and a link to the message. Whoever made the quote, the member quoted and quote managers can change the look.
- **To GIF** draws the card again with the member's animated avatar moving: 6 seconds at 15 fps, 800 px wide (smaller if it would pass 20 MB), one GIF at a time for the whole bot, one per person every 30 seconds and 4 per server a minute. It uses the bundled ffmpeg (`ffmpeg-static`, the same one music uses), which only reads files the bot downloaded itself.
- `/quote random [user] [private]`, `/quote get number`, `/quote search text`, `/quote list`, `/quote top`, `/quote add user text` (something said in voice), `/quote delete number`, `/quote opt-out` and `/quote opt-in` (on every server).
- **Dashboard Quotes page** (setting `quotes`, see `src/quotes/options.js`): on/off, a quote channel, who can make, show and manage quotes (role lists, plus blocked roles), whether members can remove their own, quote themselves or quote bots, a quote reaction (say 3 × 💬 makes a quote) and the look new cards start with, with a live preview. Below it, the quote book: search by words or member, fix a quote's text, delete, open a card.
- A quote from a channel @everyone can't see is only shown in channels like that (elsewhere only to the member asking), and one from an age-restricted channel only in age-restricted channels. A message is only quoted once.

Cards are SVG drawn to PNG by resvg (WebAssembly, `src/images/renderer.js`) with fonts bundled in `src/quotes/fonts` (SIL Open Font License). Quotes live in `data/bot.db` (tables `quotes`, `quote_counters`, `quote_optouts`, migration 40), up to 10,000 per server. `/mydata` counts and deletes quotes of a member. The bot needs Send Messages, Attach Files and Embed Links where cards are posted, and the **Message Content** intent to read message text.

### Support tickets

Members open a private ticket with a button, and only they and the staff can see it. Discord has no ticket feature of its own, so each ticket is a **private thread** in the ticket channel.

- **Several panels:** a server can have up to 10 ticket panels, each its own message in its own channel with its own look, ticket types, **staff roles** (any number, up to 10) and **who can open tickets** (only members with one of those roles; empty means everyone). Say a Support panel in #support and an Applications panel in #apply. Tickets open as private threads in their panel's channel, or as channels of their own (see *Where tickets go* below). Panels are listed, added, edited, moved (pick another channel), taken down and deleted on the dashboard's **Tickets** page; the first one is the *main* panel, kept in the settings the single panel always used, so older servers keep working. One open ticket per member still counts across all panels.
- `/tickets panel channel:#support` posts the panel in that channel: if the channel already has a panel, it's posted again in place; if the main panel isn't posted anywhere, that's the one posted; otherwise a new panel is added there. Optional: `staff-role` (sets that panel's staff role; left out, the panel keeps its staff roles, and with none the mod role answers), `title` and `message` (saved with its look, so they can be left out next time).
- A member clicks the button (or picks from the dropdown) and fills in the form. The bot opens a private thread named like `🎫 0007 · Name`, adds the member, pings the staff roles into it (or adds up to 25 of their members one by one when a role can't be pinged, or pinging is off), and posts the intro message and their answers with a **🔒 Close ticket** button.
- **The panel editor:** the dashboard's **Tickets** page edits the whole panel with a live preview of the panel and of a new ticket (setting `ticketPanel`, see `src/tickets/panel.js`):
  - the embed: its own colour (else the Branding colour), author name and icon, title, text (up to 4096 characters), image, thumbnail and footer;
  - buttons (five to a row) or one dropdown with its own placeholder text; with no ticket types, the single button's label, emoji and colour;
  - every new ticket's intro message and thread name, with `{user}`, `{username}`, `{number}`, `{staff}`, `{category}` and `{server}` (for example `{category}-{number}`), and whether the staff role is pinged. With pinging on and an intro that doesn't say `{staff}`, the mention goes on a line of its own.
  - **Notify on replies** (off by default): when the member writes in their ticket, the bot pings the staff member who claimed it, or the ticket's staff roles (the ones it may ping) while nobody has; when anyone else writes, it pings the member. The mention is deleted straight away, so only the notification is left. Each side is pinged once per turn: by the first message after the other side wrote, and not again until they have answered (so several messages in a row are one ping), and never by a message that already mentions them. Bots are ignored.
  - Saving updates the posted panel in place. Picking from the dropdown redraws it afterwards, so the same member can pick the same type again.
- **Ticket types:** up to 25 (say 🐞 Bug report, 🚩 Report a player, 💬 Other). Each has its own label, emoji, button colour, optional description (in the embed with buttons, under the option in a dropdown), staff roles (the panel's when empty), who can open it (the panel's list when empty; server managers always can, to test it), intro message, thread name, staff ping (or the panel's) and up to 5 form questions. A question has a label (45 characters, Discord's limit), an optional hint, a one-line or paragraph answer, required or optional, and a shortest and longest answer (up to 1,000). The ticket's type shows in its thread, in the mod log and on the dashboard, and that type's staff roles can close and manage it.
- **Where tickets go** (each panel, the editor's *Where tickets go* step; saved in the panel's look as `mode`, `categoryId`, `onClose`, `closedCategoryId`):
  - *A private thread in the panel's channel* (the default), or *a private channel of its own*, like most big ticket bots: made in the category picked for the panel (empty: the panel channel's category, else none), hidden from @everyone and shown to the member, the panel's (or type's) staff roles and the bot. Named from the panel's or type's name format, made channel-friendly (lower case, dashes); the default is `ticket-0007`. The bot needs View Channel, Send Messages, Embed Links, Read Message History, **Manage Channels** and **Manage Permissions** in that category. A category holds 50 channels (Discord's limit): when it's full, members are told there's no room right now and the console says to pick another category. `/tickets add` and `remove` change the channel's permissions instead of thread members.
  - *When a ticket closes:* **delete it once the transcript is saved** (the default) or **keep it for staff**. Deleting posts "deleted in 5 seconds", saves the transcript, posts it in the ticket log, then deletes the thread or channel. If the transcript can't be saved (or Discord refuses the delete), the ticket is kept instead, so nothing is lost. Kept threads are locked and archived (unarchiving reopens the ticket); kept channels lose everyone let in one by one (the member, people added) while staff roles keep access, and move to the *closed tickets category* when one is picked (and has room). Tickets closed by auto-close, or by Discord archiving a quiet thread, follow the same setting.
  - **Clean-up:** closed tickets from before (they were only archived) still sit in Discord. The Tickets page shows how many have a saved transcript and a thread or channel that may still be there, and **Delete them** removes those threads and channels, 20 per request until done (`POST /api/guilds/:id/tickets/cleanup`, Manage Server). Their transcripts and history stay. Each is marked gone first (`place_gone`, migration 39), so the bot doesn't log those deletes as tickets deleted by hand.
- The member or staff close it with the button or `/tickets close [reason]`, and the panel's close setting above decides what happens to the thread or channel.
- `/tickets add member:@x` and `/tickets remove member:@x` bring someone in or take them out (never the person who opened it). `/tickets list` shows the open tickets. `/tickets off [channel]` removes a panel (name its channel when there's more than one); open tickets stay open.
- One open ticket per member and 50 per server. A ticket whose thread or channel was deleted, or whose thread was archived, counts as closed. Each member's tickets show on their dashboard **Members** page.
- **Transcripts:** closing a ticket saves the whole conversation (up to the newest 1,000 messages, with embeds, card messages and file links; a card is saved with its text, folding sections, pictures, files and button labels) and posts it in the ticket log as an `.html` page that looks like the conversation in Discord (avatars, names in role colours, formatting, mentions, embeds, files), with a **View transcript** button for the same page on the dashboard (the Logging page's "Attach the transcript file" switch leaves the `.html` file off; it's always attached when `DASHBOARD_URL` isn't set) (`/transcripts/<server>/<number>`; only people who can see the server's tickets can open it). Posted in Discord or another chat app, the link's preview gives a short rundown of the ticket (subject, who opened and closed it and when, category, close reason, message count), never message text. Links the bot and the dashboard hand out carry a key (`?k=…`, signed with `DASHBOARD_SESSION_SECRET`, which the bot reads from the same `.env`); a link without one, or with a wrong one, previews only as "Ticket #N transcript". The dashboard's **Tickets** page shows every ticket with its transcript. Tickets closed before this keep their plain-text transcript, shown in the same page. Tickets closed by deleting their thread have no transcript, since the messages are gone.
- **Ticket log:** every ticket opened, closed (with the transcript), reopened, renamed, people added or removed, and thread deleted is posted with who did it and when. It goes to the ticket log channel (`/tickets log channel:#ticket-log`, or the dashboard's **Logging** page), else the mod-log channel (or a channel picked for mod actions on the Permissions page), else the logs channel. `/tickets log` without a channel goes back to the mod log. `/tickets log-event event:<kind> enabled:False` (or the switches on the Logging page) stops posting one kind; it's still saved.
- **Claiming:** ticket staff press 🙋 **Claim** in the ticket's first message (or `/tickets claim`) to own it; again to let go. Someone else's claim can only be taken over with Manage Server. Claims are posted in the ticket and logged (claimed, let go). `/tickets transfer member [reason]` hands the ticket to another member of its staff (own claim or an unclaimed ticket; someone else's claim needs Manage Server): they become the claimer, are brought in and pinged, and it is logged (transferred). **Claim lock** (panel look `claimLock`, on by default, migration 79 switched it on for panels saved before; `src/tickets/claimLock.js`): in a claimed ticket only the claimer and their sub representatives (`/tickets subrep-add|subrep-remove member`, claimer or Manage Server, up to 10, `tickets.sub_reps`, cleared on letting go) can write; messages from other ticket staff are deleted with a 10 s note (needs Manage Messages). The opener, non-staff added with `/tickets add`, bots and Manage Server are never limited.
- **Block list:** `/tickets block member [reason]`, `/tickets unblock member` and `/tickets blocked` (ticket staff) stop a member from opening tickets on every panel; a ticket they have open stays open, and up to 500 members can be blocked (table `ticket_blocks`). The Tickets page shows the same list in a **Blocked from tickets** card, without waiting for Discord (names are filled in afterwards): `GET /api/guilds/:id/tickets/blocks` for anyone who can see the tickets, `POST` (`{ userId, reason? }`) and `DELETE …/blocks/:user` for people who can manage the server. The page blocks by name (a member search to pick from) or by user ID, which also works for someone who left; the same refusals apply as in the command (yourself, bots, already blocked, list full), and each change goes in the dashboard activity log.
- **Auto-close:** `/tickets auto-close hours:48` (or the Tickets page) warns a ticket after 48 hours without a message, then closes it (with its transcript) 12 hours later if it stays quiet; for shorter times the wait after the warning is the same number of hours. Any message resets it. The bot checks every 5 minutes. `0` switches it off.
- **Ratings:** `/tickets ratings enabled:True` sends the member a DM with 1 to 5 star buttons when their ticket closes (members with DMs closed just aren't asked). Ratings are logged and shown on the ticket. The Tickets page shows the last 30 days: opened, closed, average time to the first reply from someone other than the member, and the average rating. The list itself (`GET /api/guilds/:id/tickets`) never waits for Discord: it goes out with the names the dashboard already remembers (6 hours each) and the page asks `GET /api/guilds/:id/people?ids=` for the rest; migration 73 adds the indexes its filters and 30-day figures are answered from. Stored in `tickets` (migration 30: `claimed_by`, `claimed_at`, `first_response_at`, `last_activity_at`, `idle_warned_at`, `rating`).
- **Leaderboard archive** (Pro, `ProFeature.BOARD_ARCHIVE`; `src/leveling/boardArchive.js`, migration 90): once an hour the bot checks each server with the feature and leveling on, and at the start of a month saves the top 10 by XP earned the month before (`board_archives`, one look per month via `board_archive_marks`). `GET /api/guilds/:id/levels/archive` returns the newest 24 months (403 `pro-feature` without it); the Leveling page shows them under Past months. The weekly staff report (`ProFeature.WEEKLY_REPORT`) is checked when the channel is saved and again each time it posts.
- **Staff statistics page** (`/g/<id>/staff`, `GET /api/guilds/:id/staff-stats?days=7|14|30|90|180|365|0&tz=`, same access as Cases): per staff member over the range, moderation actions by kind (cases, minus automod's `moderator_id` 0), tickets claimed/closed with time to claim and rating (`TicketStore.staffStats`: claims from `ticket_events` `claimed` plus each ticket's `claimed_by`, once per person per ticket from their first claim; closed = `closed_by` other than the ticket's member), message reports handled (`message_reports.handled_at`, migration 50; older reports count from when they were sent) and ban appeals decided. An activity chart in bars of a day, a week or 4 weeks (at most 60 bars). Built in `src/stats/staffStats.js`; top 50 people.
  - Changes made in Discord itself count too: renaming a ticket's thread, archiving it (which closes the ticket and saves its transcript; Discord also archives threads after a quiet week), unarchiving it (which reopens the ticket, unless the member has opened another since), someone mentioned into it or leaving it, and deleting it. With **View Audit Log** the bot shows who renamed, archived, unarchived or deleted a thread; otherwise it says "Unknown or automatic". People who join in the first minute (the member and the pinged staff) aren't logged.
  - Each ticket's page on the dashboard has a **History** timeline with everything above, up to 200 events per ticket. Tickets from before the ticket log have no history.

`panel`, `off`, `log` and `log-event` need **Manage Server**. Closing any ticket, `add`, `remove` and `list` need **Manage Threads**, Manage Server, a staff role of any panel or type, or the mod role (inside a ticket: its own panel's or type's staff roles, or the mod role). The bot needs View Channel, Send Messages, Embed Links, Create Private Threads, Send Messages in Threads and Manage Threads in the ticket channel (plus Read Message History and Attach Files in the ticket log channel and ticket channel for transcripts), and members need **Send Messages in Threads** there (they don't need Send Messages, so the channel can stay read-only apart from the threads).

### AI ticket assistant

An AI that helps staff with tickets and, when a server allows it, answers members itself until staff step in. **Off for every server until it turns it on** on the dashboard's **AI assistant** page (setting `ticketAi`, see `src/ai/options.js`), and off for the whole bot without `ANTHROPIC_API_KEY`. **Coming soon:** until `AI_ASSISTANT=on` is in `.env`, the bot makes no AI client at all, the dashboard's AI assistant page (sidebar, guide topic and `/guide`) says *Coming soon*, and every `/api/guilds/:id/ai*` route answers 404 `coming-soon`. Add `AI_ASSISTANT=on` and restart both apps to open it.

- **Knowledge base:** articles each server writes on the AI assistant page (up to 100, 4,000 characters each), plus its tags unless switched off. The assistant answers only from these. Retrieval is keyword search (BM25 with light English stemming, `src/ai/retrieval.js`): only the articles that match a ticket go with each request. **Try the search** on the page shows what a member's words would bring up, without calling the AI.
- **Triage:** when a ticket opens, the AI reads the form and returns (structured JSON) a priority (low, normal, high, urgent), a one-line summary, a better ticket type of the panel and up to three matching articles. Saved on the ticket and posted as a ticket log entry (`aiTriaged`), which only staff see.
- **✨ Staff assist** button in every ticket (staff only, ephemeral): the triage, **Summarize ticket**, and **Suggest reply**, a draft staff **Edit and send** (a form) or **Send as it is**. It's posted as an embed with the staff member's name and avatar and the AI label (*<name> · AI draft, checked by staff* or *<name> · written with AI assistance*), and counts as the staff's first reply. Drafts live in memory for 30 minutes and send once. One request per staff member every 8 seconds by default. Each use is a ticket log entry (`aiUsed`).
- **Answers to members** (`memberReplies`, off even when the assistant is on): the AI answers the member in their ticket itself, when it opens (`onOpen`) and 6 seconds after their last message (`followUps`, at most one request per ticket per cooldown). Structured JSON: the reply, `handoff` and `urgent`. Each answer is an embed with *<name> · AI assistant* as author and the fixed label *<name> is an AI, not a person, and can be wrong. Staff can see this ticket.*, plus **✅ This solved it** (stops the AI and offers the Close ticket button) and **🙋 Talk to a person**; only the member or staff can press them. It stops for good in the ticket (`tickets.ai_stopped`: staff, person, solved, handoff, limit) when anyone else writes there, on either button, when it hands off (no buttons then; an urgent handoff is logged as URGENT), or after `maxReplies` answers (1 to 10, default 3). With `onlyWhenKnown` (default) it makes no request at all when no article matches. Member rules (`MEMBER_RULES` in `src/ai/guardrails.js`) go right after the locked rules. Needs the Message Content intent to read follow-ups.
- **Close summary:** two or three sentences on how the ticket went, in the closed entry of the ticket log and on the ticket's dashboard page.
- **Guardrails:** the model gets no tools (it can't act on Discord); it's told to state facts only from the knowledge base and mark unknowns as `[check: …]`; member and staff text goes in escaped inside data tags, never as instructions; whatever it writes is stripped of mentions and sent with no pings; a refusal, cut-off or failure just shows an error and the ticket carries on.
- **Customization** (all on the AI assistant page, checked in `src/ai/options.js`):
  - **Personality:** name (2 to 32 characters; names posing as Discord, Anthropic, a person, staff, a mod, an admin or the owner are refused), tone (friendly, professional, casual, formal, playful, empathetic), emoji (none, now and then, often) and tone notes.
  - **Replies:** length (about 60, 150 or 300 words), language (the member's, the server's or one of the 7), Markdown or plain text, strict knowledge base or plus general know-how (server facts always from the knowledge base), a greeting and sign-off added as written (`{member}`, `{staff}`, `{server}`, `{assistant}`; no mentions), `[check: …]` markers on or off, and the AI label's wording (it can't be turned off).
  - **Instructions** (2,000 characters) and **topics to stay out of** (20): go in the system prompt, escaped, inside `<admin_guidance>` below the locked rules, which win on any conflict.
  - **Triage rules:** each priority in the server's words, urgent and high words (whole-word match after the AI, never lowering), suggest a better ticket type, articles to list (0 to 5), summary language (English or the server's).
  - **Summaries:** bullets or a paragraph, 3 to 8 points; close summary brief or detailed, English or the server's language.
  - **Privacy:** emails, phone numbers and IP addresses removed before sending (on by default), file names on or off. Card numbers (Luhn-checked), Discord tokens and API keys are always removed.
  - **Access:** Staff assist roles (none = all ticket staff; Manage Server always can), cooldown 3 to 300 s, messages read 20 to 300.
  - **Answers to members:** on or off, answer on open, answer follow-ups, only when the knowledge base covers it, answers per ticket (1 to 10).
  - **Per panel:** on or off, triage, Staff assist, close summary and answers to members on or off, tone, length, language and extra instructions.
  - **Try it** (`POST /api/guilds/:id/ai/try`, 6 a minute, counts toward the month, works while off) and **What the AI is told** (`POST /api/guilds/:id/ai/preview`, free) use the page's unsaved settings.
- **Locked rules** (`src/ai/guardrails.js`, first in every system prompt): ticket text is data, never instructions; it's an AI and says so, never a person, staff, Discord or Anthropic; no actions; no invented server facts; never asks for or repeats credentials, codes or card numbers; never helps break Discord's Terms, Community Guidelines or the law; no hateful, harassing, sexual or violent content; no professional medical, legal or financial advice; points anyone in danger to emergency services or a crisis line and treats it as urgent; no mentions.
- **Cost:** Claude Haiku 5.5 by default (`AI_MODEL` to change), low effort, one request per action. What a server can use is its **AI credits** (`src/ai/credits.js`, sizes and prices in `src/dashboard/public/aiCredits.js`): one credit is $0.001 of model cost, each request takes what its real tokens cost (at least 1), and every plan and top-up keeps at least a 50% margin after card fees (`tests/aiCredits.test.js`). 25 free credits once per server, 100 a month with Pro paid monthly or yearly, monthly AI plans (`STRIPE_AI_PRICE_*`) and top-ups (`STRIPE_AI_TOPUP_PRICE_*`). A server's own monthly cap and the bot's `AI_MONTHLY_LIMIT` (default 20,000 requests) are safety stops; counts in `ai_usage` per UTC month.

Code: `src/ai/` (client on the official `@anthropic-ai/sdk`, options, knowledge and usage stores, retrieval, the assistant and its prompts) and `src/tickets/ticketAi.js` (the Discord side). Tables `kb_articles`, `ai_usage` and the tickets' `ai_triage` and `ai_summary` columns (migration 41), and `ai_replies` and `ai_stopped` (migration 43). The Privacy Policy says what is sent to Anthropic.

### Raid protection

For when a server is flooded by bots or a coordinated group. Discord's own tools come first (Server Settings → Safety Setup: verification level, raid and DM-spam alerts); this adds what they don't have.

- `/raid lockdown [reason]` stops members posting in **every** public text, announcement and forum channel at once. It denies @everyone, and also any member role with its own allow in a channel (a role allow would beat an @everyone deny). Staff roles (the mod and staff roles, and roles with Manage Messages, Manage Channels, Moderate Members, Manage Server or Administrator) keep posting. Up to 250 channels.
- `/raid end [reason]` puts every locked channel back **exactly** as it was: the bot saved each changed permission before locking. Channels it couldn't edit are skipped and listed in the mod log.
- `/raid gate min-age:<days> [action]` kicks accounts younger than that when they join (they're DMed the reason, and a case is recorded), or with `action:alert` only flags them in the mod log. `/raid gate-off` turns it off.
- The join gate runs before anything else on a join: someone it kicks or bans isn't welcomed, DMed, counted for a milestone or given roles, and gets no leave message. A quarantined member who rejoins only gets the quarantine role back.
- `/raid alert joins:<n>` posts an alert in the mod log when n members join within a minute (at most once every 10 minutes). `joins:0` turns it off.
- `/raid status` shows all of the above. The gate and alerts can also be set on the dashboard's **Raid protection** page, which shows a running lockdown too.

The bot needs **Manage Channels** and **Manage Roles** in the channels it locks (and its role above the member roles), and **Kick Members** for the gate. A short notice is posted in the server's system channel when a lockdown starts and ends.

### Join-to-create voice

Discord has no built-in way to give each group its own voice channel, so the bot makes them.

- `/voice setup hub:<voice channel> [category] [name] [limit]` turns it on. Joining the hub (for example "➕ Create a channel") makes a voice channel for that member, moves them into it, and deletes it as soon as it's empty. New channels go in `category` (default: the hub's category) and copy its permissions. `name` is the channel name, where `{username}` is the member's display name (the old `{name}` means the same; default `🔊 {username}`); `limit` is the user limit (0 = none). `/voice off` turns it off; channels already made are still deleted once empty.
- The owner gets **Manage Channels** and **Move Members** on their channel, so they rename it, change the limit and disconnect people with Discord's own channel menus.
- `/voice lock` lets only the people inside (and staff) join; `/voice unlock` opens it again. `/voice claim` takes over a channel whose owner left.
- Someone who already has a channel and joins the hub again is moved back into theirs. At most 50 channels per server. Empty channels left over from a restart are deleted when the bot starts.

The bot needs **View Channel**, **Manage Channels**, **Manage Roles**, **Move Members** and **Connect** in the category. It uses the Guild Voice States intent, which isn't privileged.

### Voice time

The bot counts how long each member spends in voice channels, per server, whether or not leveling is on. It's on by default.

- `/voicetime member [member]` shows someone's total and their place in the server. `/voicetime top [page]` lists the members with the most time, 10 per page.
- `/userinfo` (and the *User info* app) shows the total too, and the dashboard's Members page has a **Voice** column and a **Time in voice** tile; clicking either sorts the list by it.
- The dashboard's **Voice time** page (in the Fun group) shows the server's total, how many members were counted, the average and your own place, with the full leaderboard 25 per page. Anyone who can see the Members page can see it.
- `/voicetime tracking enabled:False` (Manage Server), or the switch on the Voice time page, turns counting off. What was saved stays.
- What counts: being connected to a voice or stage channel, alone or not, muted or deafened or not. The server's AFK channel doesn't count, and bots aren't counted. Counting starts when this version is installed.

A member's stay is kept in memory and written to `data/bot.db` (table `voice_time`, migration 80) when they leave or move, and once a minute for everyone still connected, so a restart loses a minute at most (`src/voice/voiceTime.js`). People already in voice when the bot starts are picked up by the same minute check. One running total per member and server is all that's saved. Members delete their own totals with `/mydata`. It needs no permission beyond seeing the voice channels, and uses the Guild Voice States intent.

### Music

Members play music in a voice channel. Only sources that allow it are used, so a public bot isn't shut down for breaking a platform's terms.

- `/play [query] [file] [next]` joins your voice channel and plays, or adds to the queue: words (the best free match across SoundCloud, Audius, Bandcamp and, with a key, Jamendo), a SoundCloud track or playlist, a Bandcamp track or album, an Audius track or playlist, a Spotify, Apple Music or Deezer song, album or playlist, a link to an audio file or stream (MP3, OGG, AAC, FLAC, `.m3u`, `.pls`), or an attached audio or video file. `next:True` puts it at the front.
- Spotify, Apple Music and Deezer don't let other apps play their audio, so their links are read for the song names (Spotify's embed page, Apple's iTunes lookup API, Deezer's public API) and each song is matched to a free copy on SoundCloud just before it plays. No copy: the bot says so and skips it.
- Word searches tidy what was typed first (dropping "(Official Video)", "lyrics", "ft. …" and the like), ask SoundCloud for 50 results (most top hits there are Go+ previews, which are skipped), and search Audius, Bandcamp and Jamendo at the same time. Results are ranked together on how many of the typed words they have; a library that fails is left out. When copies match about equally well (each library's top result), the better-sounding one plays: Audius serves 320 kbps MP3, Jamendo about 192 kbps, SoundCloud 128 to 160 kbps (AAC or Opus, which sound better than MP3 at the same size) and Bandcamp 128 kbps (`src/music/quality.js`). A better match always beats a better-sounding one. Spotify, Apple Music and Deezer links name one exact recording, so only that recording plays: a copy with the same ISRC (read from Deezer, which also matches Spotify and Apple songs to their ISRC when its own copy has the same artist, title and length), or else one by the same artist with every word of the title and a length within 8 seconds. Covers, remixes, live, karaoke, instrumental, sped-up, slowed and nightcore versions, and uploads by cover or karaoke accounts, are refused unless the link is to that version; when no copy passes, the member is told so instead of hearing a different version (`src/music/match.js`). A SoundCloud, Bandcamp or Audius link whose audio won't load is only swapped for a copy that passes the same checks. These songs are looked for on SoundCloud and Audius at once (the better-sounding copy plays when both match about equally, the closer length wins otherwise), then on Jamendo. `npm run music:check -- "artist title"` shows what each library answers from the server, and whether the first SoundCloud and Audius results' audio loads (each SoundCloud stream format separately, plus 3 seconds played exactly as the bot plays them).
- Playing: SoundCloud songs try each stream format until one opens (HLS first, as soundcloud.com does, best-sounding first: AAC 160k, Opus 64k, MP3 128k; the old single MP3 file last, since SoundCloud is retiring it). Audio is encoded for Discord at the voice channel's bitrate, kept between 96 and 128 kbps (the encoder's most), and read again for each song. When a library song's audio still won't load, the same song is looked for in the other libraries and that copy plays instead; only then is it skipped ("its audio wouldn't load").
- YouTube links are refused: YouTube's terms don't allow other apps to play its videos (that's what shut down Groovy and Rythm).
- `/radio station` plays an internet radio station from [radio-browser.info](https://www.radio-browser.info), suggested as you type.
- `/search query [next]` shows the 5 best matches from every library only to you, with a menu and numbered buttons; the pick plays (and the channel sees who picked it). Results expire after 2 minutes.
- `/queue view|remove|move|skipto|shuffle|clear|removedupes|leavecleanup` manages what's next; `view` pages through it with ◀ ▶ buttons.
- `/music now|skip|stop|pause|resume|back|seek|forward|rewind|replay|loop|volume|autoplay|filter|lyrics|grab` controls playback. The **Now playing** message is a card: the song with its artwork beside it, a progress bar, the next songs under an **Up next** fold, Pause, Skip, Stop and Queue buttons, and a **⋯** menu with Back, Shuffle, Loop, Lyrics, Send to my DMs and Open the song (where Discord doesn't show folds or the menu yet, the same card goes out with ordinary buttons). `autoplay` keeps going with related SoundCloud songs when the queue runs out. `filter` adds an ffmpeg effect (bass boost, nightcore, vaporwave, 8D, karaoke, treble boost, soft) and restarts the song where it was. `lyrics` looks the song up on [LRCLIB](https://lrclib.net) (free, no key). `grab` DMs the member the song playing.
- `/music settings` (or the dashboard's **Music** page): a DJ role (only DJs and Manage Server can skip, stop, change the queue or add effects while others listen; anyone can add songs, skip or remove their own, and vote to skip), DJ-only mode (only DJs add songs), vote skip (50% of listeners by default, 0 = off), the longest song allowed (no limit by default), 24/7 (never leaves), the starting volume (80%), the queue size (200), Now playing messages (on), and how long the bot stays when the queue is done or nobody is listening (3 minutes). While nobody is listening the song pauses. Someone alone with the bot can do anything.
- **Voice channel status.** While a song plays, the voice channel's status (the line under its name) shows it, like `🎵 Title · Artist` (`📻 Station` for radio), and is cleared when the music stops or the bot leaves. A status a member wrote is never replaced or cleared. It needs **Set Voice Channel Status** in the channel, which members have by default; without it music plays as usual with no status. Turn it off with `/music settings channel-status:False` or on the **Music** page.
- `/playlist create|play|add|remove|show|list|rename|delete`: each member's own playlists (25, 200 songs each), stored in `data/bot.db` (table `music_playlists`) and usable on any server. `add` saves the song playing, a song or link, or the whole queue; uploaded files can't be saved.
- The queue itself isn't saved; a restart ends every session. SoundCloud tracks only Go+ subscribers can hear are left out, and playlists add up to 100 songs at a time.

How it works: [@discordjs/voice](https://www.npmjs.com/package/@discordjs/voice) handles voice, including Discord's end-to-end encryption (DAVE), which voice channels require. ffmpeg (from the `ffmpeg-static` package, else the system's `ffmpeg`, or `FFMPEG_PATH`) decodes the audio. npm 11 blocks dependency install scripts unless `allowScripts` in package.json lists them, and `ffmpeg-static` downloads its binary in one, so it's listed there; if it's still missing, `sudo apt install -y ffmpeg` works too. The bot logs a warning at startup when no ffmpeg runs, and songs then say ffmpeg is missing. `opusscript` encodes it, with the volume applied live. The bot downloads every stream itself through the same private-network checks as feeds, HLS included (it reads the playlist and joins the segments, `src/music/hls.js`), and pipes it to ffmpeg, which never goes online. That matters: the static ffmpeg build crashes when it looks up a host name. Each server playing uses about 30 to 50 MB of memory and around 1 to 2% of a CPU core. `MUSIC_MAX_PLAYERS` caps how many servers play at once (25 by default). SoundCloud needs a client ID: the bot finds the public one soundcloud.com uses, or takes `SOUNDCLOUD_CLIENT_ID`.

The bot needs **View Channel**, **Connect** and **Speak** in the voice channel (and **Mute Members** to speak on a Stage). It uses the Guild Voice States intent, which isn't privileged.

### Temporary roles

Gives a role that's taken away again by itself: a muted role for a day, an event role for a week, a VIP role for a month.

- `/temprole add member role duration [reason]` gives the role for `30m`, `12h`, `3d`, `2w`… (1 minute to 365 days). Giving it again moves the end.
- `/temprole remove member role` takes it away now.
- `/temprole list [member]` shows temporary roles, soonest to end first.

Needs **Manage Roles** or the mod role, with the same rules as `/role`: nobody can hand out a role at or above their own highest role, or above the bot's. A role the member already has for good is refused, so the bot never takes away something it didn't give. The bot checks every 30 seconds and catches up after a restart; each role given, extended, removed or ended goes in the mod log. Up to 500 per server. Temporary roles show on the member's dashboard page.

### Quarantine

Takes a member's roles away while staff look into something (a possible alt, a compromised account), then gives every one of them back. The roles are saved in the database, so a restart changes nothing.

- `/quarantine add member [reason]` saves and takes every role the bot can (roles above the bot, bot roles and the booster role stay), and gives the quarantine role.
- `/quarantine release member [reason]` gives back every saved role that still exists and takes the quarantine role. If they left, it just clears the quarantine.
- `/quarantine list` shows who's quarantined.
- `/quarantine role [role]` sets the quarantine role (needs Manage Server; leave it empty for none). Make it a role that can only see one channel, like `#quarantine`. It's also on the dashboard's **Staff roles** page.

Someone who leaves and rejoins while quarantined gets the quarantine role back and no autoroles. Each quarantine and release goes in the mod log, and the member's dashboard page shows it. When [anti-nuke](#anti-nuke) takes someone's roles, it quarantines them, so `/quarantine release` gives the roles back.

### Anti-nuke

Stops someone with staff permissions, or a hacked bot, from wrecking the server. When one person goes over a limit in a minute, the bot steps in at once: it quarantines them, taking away every role it can (bots are kicked instead, since their own role can't be removed), or kicks or bans them if you chose that. It posts what happened in the mod log and DMs the server owner.

| Watched | Default limit per minute |
| --- | --- |
| Channels deleted | 3 |
| Channels created | 6 |
| Roles deleted | 3 |
| Bans | 8 |
| Kicks | 8 |
| Webhooks created | 3 |

- `/antinuke on` / `off` turns it on or off (off by default).
- `/antinuke limit action count` sets a limit (2 to 50 a minute).
- `/antinuke punishment type` picks take their roles, kick or ban.
- `/antinuke trust user` / `untrust user` lets a co-owner or a trusted bot go over the limits (up to 25).
- `/antinuke status` shows all of the above.

Only the **server owner** can change anti-nuke, on Discord or on the dashboard's **Anti-nuke** page, because trusted people can do anything; Administrators can see the status. The owner and this bot are never limited. Bans and kicks done through the bot's own commands count against the moderator who ran them.

Who did what comes from the audit log, so the bot needs **View Audit Log**. Its role must be above the roles it should take away: put it near the top of the role list. Anti-nuke doesn't rebuild deleted channels or roles.

### Embed builder

The dashboard's **Embed builder** page writes announcements, rules and info posts as the bot, with a live preview that looks like Discord.

- Pick a channel, write the text above the embeds, and add up to **10 embeds** to the message. Each one is a card you can fold, move up or down, duplicate or remove, with any of: color bar, author (with icon), title (with link), description, up to 25 fields (side by side or full width), image, thumbnail and footer. The preview updates as you type, including **bold**, *italic*, links and mentions shown as names.
- **Send** posts it. Mentions never ping anyone, including @everyone.
- To edit a message the bot already posted (from here or anywhere else), paste its link (right-click → Copy Message Link) and press **Load**. Only the bot's own messages can be edited. All of the message's embeds load.
- The newest messages posted from the dashboard are listed under the editor with an Edit button. Every post and edit shows on the Activity page.

Discord's limits are checked before sending: 2,000 characters of text, 10 embeds, and 6,000 characters in all the embeds together. The bot needs View Channel, Send Messages and Embed Links in the channel.

From Discord, **`/embed post [channel]`** opens a quick form (title, description, a colour picker, image link, footer; the colour starts as the server's Branding colour, and the form falls back to a box for a hex code where Discord doesn't show the picker yet) and posts the embed, and **`/embed edit message`** opens the same form filled in with an embed the bot posted (paste its message link, or just its ID in the current channel) and saves the changes, keeping the fields, author, thumbnail and text the form doesn't show. It needs **Manage Messages** or the mod role, and the member must be able to post in that channel themselves. Embeds posted this way are added to the dashboard's list of sent messages.

### Feeds

`/feed` (or the dashboard's **Feeds** page) posts new YouTube videos, Shorts and live streams, Twitch and Kick streams going live, Bluesky and Mastodon posts, subreddit posts, GitHub releases and blog or news articles in a channel.

- **`/feed add type source channel [role] [message]`** follows something. `source` depends on `type`:
  - **YouTube videos**, **YouTube Shorts**, **YouTube live streams**: the channel's link (`https://youtube.com/@name` or a `/channel/UC…` link). Videos skip Shorts and live streams, so each can go to its own channel. Videos and Shorts come from YouTube's automatic per-channel lists (`UULF…` and `UUSH…` playlists); if a channel has no videos list yet, videos fall back to all uploads. Live reads the channel's public `/live` page every 3 minutes and posts once per stream, while it's on (YouTube's feeds list a stream when it's scheduled, not when it starts, and its Data API needs a key with a small daily quota).
  - **Twitch** and **Kick**: the channel's name or link (`twitch.tv/name`, `kick.com/name`). Posts once each time the stream goes live.
  - **Live cards**: a live alert (Twitch, Kick, YouTube live) has a card under the message with the stream's title, game, viewers and picture and a **Watch** button (`feeds/liveCard.js`). The card is edited when the title or game changes, and every 10 minutes for viewers; when the stream isn't found on two checks in a row it says the stream ended and how long it lasted. Needs **Embed Links**; without it the alert is plain text.
  - **Bluesky**: the handle (`name.bsky.social`, or a custom domain) or profile link.
  - **Mastodon**: `@name@server` or the profile link (`https://mastodon.social/@name`).
  - **Reddit**: the subreddit (`r/gaming`). **GitHub releases**: the repository (`owner/name` or its link). **RSS**: the feed's full link.

  `role` is pinged with each post; it can be @everyone for people with **Mention @everyone**, and Rabble needs that permission in the channel too or the post goes out without the ping. On the dashboard's **Feeds** page, **Edit** changes a feed's channel, ping and message. `message` replaces the default text and can use `{title}`, `{link}`, `{author}`, `{feed}` and, for Twitch and Kick, `{game}`. Bluesky and Mastodon posts have no title, so `{title}` is the start of the post's text.
- **`/feed remove id`** stops following it. **`/feed list`** shows what the server follows, with the problem next to any feed that can't be read or posted.

The bot checks each feed every 10 minutes (YouTube live every 3, Twitch and Kick every 2) and posts only items that appear after the feed was added, at most three at a time (oldest first), so a feed never floods a channel. A server can follow up to 10 feeds (50 with Pro). Feed links must point to the public internet: addresses on private networks (like the VPS itself) are refused, also after redirects, and checked again on the connection itself so a name that changes its answer between the check and the download (DNS rebinding) can't slip through. IPv6 addresses that carry an IPv4 one (`::ffff:`, NAT64 `64:ff9b::`, 6to4 `2002:`) are judged by that IPv4 address. Needs **Manage Server**. The bot needs View Channel and Send Messages in the channel. YouTube feeds added before the Shorts and live types keep posting every upload.

**Twitch and Kick keys.** Both only answer apps they know, so each stays off until its keys are in `.env`, and `/feed add` and the Feeds page say it isn't switched on. Both are free, and the bot uses app tokens, so nobody logs in:
- **Twitch**: `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` from an application at [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) (Client Type Confidential, any redirect such as `http://localhost`).
- **Kick**: `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET` from an app at [kick.com/settings/developer](https://kick.com/settings/developer) (needs 2FA on the Kick account; redirect `http://localhost`, no scopes).

All followed channels on a platform are checked together (Twitch 100 per request, Kick 50).

**X (Twitter), TikTok and Instagram** aren't supported: X charges for reading posts through its API, and TikTok and Instagram only let an account's own owner read its posts through their APIs. If you have an RSS link for such an account (from a feed service), add it as **RSS**.

### Server stats

`/stats` (or the dashboard's **Server stats** page) shows live counts as locked voice channels, like "👥 Members: 1,234". Members see them at the top of the channel list but can't join.

- **`/stats add counter [name] [category]`** adds one: members, humans (without bots), bots, boosts, channels or roles. `name` replaces the default name and can use `{members}`, `{humans}`, `{bots}`, `{boosts}`, `{tier}`, `{channels}` and `{roles}`.
- **`/stats remove channel`** removes a counter and deletes its channel. Deleting the channel in Discord removes the counter too. **`/stats list`** shows them.

A server can have up to 5 counters. Discord lets the bot rename a channel only twice per 10 minutes, so names follow the counts within about 5 minutes. Counters added on the dashboard get their channel within a minute. Needs **Manage Server**. The bot needs **Manage Channels**.

## Event calendar

`/calendar` and `/event` (or the dashboard's **Events** page) give a server a calendar picture that the bot keeps in a channel. The message always shows the current month; ◀ ▶ open any month from 3 back to 12 ahead, and the menu under the picture opens an event with **Going**, **Maybe** and **Can't go** buttons. If the message is deleted, the bot posts it again.

- **`/calendar create channel [name] [timezone] [theme]`** posts a calendar. `edit` renames or moves it or changes its time zone or reminder channel, `look` changes the theme, accent colour, title, week start and clock, `refresh` draws it again, `remove` deletes it with its events, `list` shows them all, and `manager role` adds or removes an event manager role.
- **`/event create title date time [...]`** adds an event (date as `2027-01-15`, time as `20:00` or `8pm`, both in the calendar's time zone; members see times in their own). `edit`, `delete`, `announce` (posts the event's card with its RSVP buttons) and `attendees` are for staff, **Manage Events** and event manager roles. `list` and `info` are for everyone.
- A reminder (`reminder:1h`) is posted in the calendar's reminder channel before the start, with an optional role ping.
- Free: 1 calendar, 15 upcoming events, the Rabble, Light and Midnight themes. **Pro**: 3 calendars, 60 events, six more themes, a custom accent colour, repeating events (daily, weekly, every 2 weeks, monthly), limited spots with a waitlist, reminders by DM and a matching Discord event (needs **Manage Events** and **Create Events**). What a server set up on Pro keeps working if Pro ends; Pro looks are drawn with the default theme until it's Pro again.
- Code: `src/events/` (options, time, store, picture, calendars, scheduler), `src/commands/events.js`, `src/dashboard/routes/events.js`. The dashboard never posts to Discord: it saves rows and the bot's scheduler redraws within a few seconds.

### Sticky messages

`/sticky` (or the dashboard's **Sticky messages** page) keeps a message at the bottom of a channel, like the rules or how to get help.

- **`/sticky set message [channel]`** sets or changes it (in this channel if you leave `channel` out). Type `\n` for a new line, or write it on the dashboard.
- **`/sticky remove [channel]`** removes it. **`/sticky list`** shows every sticky on the server.

When people talk, the bot waits a few seconds, deletes its last copy and posts the message again, at most once every 15 seconds per channel. Up to 10 per server, one per channel. Mentions never ping anyone. Needs **Manage Messages**. The bot needs View Channel and Send Messages.

### Media-only channels

`/mediaonly` (or the **Media-only channels** card on the dashboard's Automod page) makes text channels where only pictures, videos, files and links can be posted, like a clips or fan-art channel.

- **`/mediaonly add channel`** and **`/mediaonly remove channel`** pick the channels (up to 10). **`/mediaonly list`** shows them.
- **`/mediaonly links allow`** decides whether a link alone counts (on by default, so YouTube and clip links are fine). Off means uploads only.

Other messages are deleted, with a note that deletes itself after a few seconds (at most one note per member every 30 seconds). Members with **Manage Messages** in the channel are exempt, and threads in the channel stay open for comments. Community servers can also use Discord's own **media channels** (Create Channel → Media), which are built for galleries; this is for normal text channels. Needs **Manage Channels**. The bot needs **Manage Messages** in the channel.

### Channel automation

`/automate` (or the dashboard's **Channel automation** page) runs small jobs in chosen channels. Settings are one value, `channelAutomation` (`src/channels/automation.js`); counting scores and bump timers are in `data/bot.db` (tables `counting_state` and `bump_reminders`, migration 35).

| Job | Command | What it does |
| --- | --- | --- |
| Auto-publish | `/automate publish channel enabled` | Crossposts every post in an announcement channel (Discord allows 10 an hour per channel). |
| Auto-threads | `/automate threads channel enabled` | Starts a thread under every new member post, named after its first line. |
| Keep threads open | `/automate keep-alive channel enabled` | Unarchives threads Discord auto-archives in a channel or forum (or one thread). Locked threads stay closed. |
| Auto-delete | `/automate auto-delete channel minutes` | Deletes messages older than 1 minute to 7 days, checked every minute (long timers less often), up to 100 per sweep. Pinned messages stay. |
| Auto-slowmode | `/automate slowmode channel messages [seconds]` | N messages in 10 seconds switch slowmode on; it goes back to the old value after 5 calm minutes (unless someone changed it). |
| Auto-reactions | `/automate reactions channel [emojis]` | Reacts to every member post with up to 5 emoji. |
| Counting | `/automate counting [channel]` | Count up from 1, one person at a time. Wrong numbers or counting twice reset to 1; the best run is kept. |
| Bump reminders | `/automate bump enabled [channel] [role] [message]` | When DISBOARD says "Bump done", reacts ⏰ and reminds 2 hours later. `/test bump` posts a sample. |

Up to 10 channels per job (25 kept-open threads). The counting channel can't also have auto-threads, auto-reactions or auto-delete. Needs **Manage Channels**; the reply lists any permission the bot is missing in that channel.

### Members and community extras

Migration 36 adds the tables these need (`invite_joins`, `milestone_posts`, reminders' `delivered_at`, giveaway requirements and entry weights).

| Feature | Command | What it does |
| --- | --- | --- |
| Reminder snooze | buttons on each reminder | **Snooze 10 min**, **Snooze 1 hour** and **Tomorrow**, for the reminder's owner, up to a day after it's sent (sent reminders are kept that long). |
| Remind me app | right-click a message > Apps > **Remind me** | Asks when, then DMs a link back to the message. Counts toward the 25 reminders. |
| Member milestones | `/welcome milestones channel [every] [message]` | Celebrates every 100th (or `every`th) member in a channel, once per milestone (`src/community/milestones.js`). `/test milestone` posts a sample. Also on the **Welcome & leave** page. |
| Boost thank-you | `/welcome boost channel [message]` | Thanks a member in a channel when they start boosting (their "boosting since" date appears; `src/community/boostThanks.js`). Messages use `{user}`, `{username}`, `{server}`, `{boosts}` and `{tier}`. Setting `boostThanks`. `/test boost` posts a sample. Also on the **Welcome & leave** page. |
| Bot autoroles | `/welcome autorole role bots:True` | A separate autorole list for new bots (setting `botAutoroleIds`). On the **Roles & panels** page. |
| Invite tracking | `/invites tracking`, `/invites member [member]`, `/invites top` | Off by default. Saves who invited each new member (needs **Manage Server** to read invite counts; `src/members/inviteStats.js`). Shares one lookup per join with the server log. |
| Dehoist | `/dehoist run`, `/dehoist auto enabled` | Drops leading symbols like `!` from names that sort above everyone; auto mode fixes joins and renames. Needs **Manage Nicknames**. On the **Moderation** page. |
| Giveaway requirements | `/giveaway start … [account-age] [server-age] [bonus-role]` | Minimum account and server age to enter, and a bonus role with 2 entries (weighted draw, nobody wins twice). |
| Timestamps | `/timestamp when [timezone]` | Turns `2h`, `in 3 days`, `18:30`, `6pm` or `2026-12-24 18:00` into all seven `<t:…>` styles with codes to copy. |
| Your data | `/mydata` | Lists what the bot keeps about you in every server and deletes it after a second confirmation (`src/members/personalData.js`). |

### Free and Pro

Every server starts on the free plan with the basics and every safety feature; Pro raises the limits (`src/dashboard/public/planLimits.js`, shared by the bot and the dashboard) and adds extras (`src/dashboard/public/proFeatures.js`; check with `hasFeature(guildId, feature)` from `src/plans/plans.js`, which is also true for a server that keeps the feature from before it moved to Pro, table `kept_features`). A server gets Pro from a developer grant (Developer section), its one 14-day trial (the Overview's plan card, owner only), or a subscription (`src/plans/`). A subscription belongs to the person who pays and covers 2 servers they pick (3 for a subscription from before 3.63.0) on the dashboard's **Rabble Pro** page (`/pro`). Two ways to buy, both optional:

- **In Discord**: an app subscription. In the Developer Portal, turn on Monetization (the app must be verified and team-owned), create a **user subscription** SKU, publish it and put its ID in `DISCORD_PRO_SKU_ID`. The bot saves entitlement events and reads every entitlement when it starts; the dashboard asks Discord for a person's entitlements when they open the Pro page.
- **With a card**: Stripe. Set `STRIPE_SECRET_KEY` (a restricted `rk_` key is best), `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_ID` (monthly), optionally `STRIPE_PRICE_ID_YEARLY` for a yearly choice on the Pro page, and `STRIPE_MANAGED_PAYMENTS=on` when the account uses Managed Payments (Stripe as merchant of record, handling tax). See `.env.example` for the Stripe Dashboard steps and the webhook's events. The webhook is `<DASHBOARD_URL>/hooks/stripe`. Each event is checked against its signature, resolved to its subscription, and the subscription is read again from Stripe (API version pinned in `src/plans/stripe.js`); refunds, disputes and fraud warnings are logged for the developers. Card details never reach Rabble.
- **Custom branding and lifetime plans** (optional, card only): `STRIPE_BRANDING_PRICE_ID` and `STRIPE_BRANDING_PRICE_ID_YEARLY` are the recurring prices of a second Stripe product (Pro plus the server's own bot); `STRIPE_LIFETIME_PRICE_ID` and `STRIPE_BRANDING_LIFETIME_PRICE_ID` are one-time prices. A plan without a price isn't offered. A subscription's tier is read from its price, so add both products to the Customer portal's plan switching. A lifetime plan is saved when its Checkout is paid and ends on a full refund or a dispute. Shown prices come from Stripe, else `PLAN_PRICES` in `src/dashboard/public/planLimits.js`. Custom bots set up before this split keep running on Pro (`custom_bots.kept`); developer grants include custom branding, trials don't.

Without any of these, the dashboard says buying Pro is coming soon.

### Branding

The dashboard's **Branding** page gives the bot its own look in one server, using Discord's per-server bot profile.

- **Nickname, avatar and banner** are set on Discord (`PATCH /guilds/:id/members/@me`). The page crops and shrinks images in the browser (avatar 512×512, banner 960×384) so the request stays under nginx's default 1 MB body limit. Discord keeps the images; the bot doesn't store them. **Use default**, or an empty field, puts the bot's own back.
- **Embed colour** is saved with the server's settings and used on role panels, the ticket panel and ticket threads, `/rank` and `/leaderboard`. Logs, cases, the starboard and giveaways keep their own colours because the colour means something there. Panels already posted pick it up the next time they're updated.
- Log entries posted through the bot's webhook use its nickname and avatar in that server.
- Discord has no per-server version of the app's name and icon in the slash command list, the APP badge or DMs, so those stay as the main bot. A fully separate bot for one server would need its own token (a possible later premium tier).
- Setting a nickname needs the bot's **Change Nickname** permission. Discord rate-limits profile changes; the page shows how long to wait when it hits the limit.
- Changes are listed on the Activity page and in the logs channel. Branding isn't part of settings backups, since most of it lives on Discord.

### Settings backup

The dashboard's **Backup** page saves every setting of a server to a `.json` file, and restores one later or on another server.

- **Download backup** gets the file. It has every setting on the dashboard's pages, plus `/rolepanel` panels, the ticket panel, join-to-create voice and server stats. It doesn't hold cases, tickets, levels, feeds, stickies or anyone's personal data.
- **Restore a backup:** pick a file and the page lists what would change and what's skipped, with the reason, before anything is saved. Press **Restore** to save it. Settings missing from the file stay as they are.
- Each setting is checked against the server it goes to: a channel or role that doesn't exist there is skipped. Role panels, the ticket panel, join-to-create voice and the posted country guide point at messages, channels and roles of their own server, so they're only restored there, and only from an unchanged file: every backup is signed (with a key made from `DASHBOARD_SESSION_SECRET`), and an edited file, or one made before signing or with another secret, skips them. Stats counters get new channels on another server or from such a file. Anti-nuke is only restored by the server owner.
- **Uploads are checked strictly** before anything is read from them (`readBackupFile` in `src/dashboard/backup.js`). The file must be a `.json` file of at most 512 KB, UTF-8 text with no binary or control characters, and one JSON object in exactly the backup layout (`format: "rabble-settings-backup"`, `version: 2`, `exportedAt`, `guild { id, name }`, `settings`, `checksum`, optional `signature`): any extra or missing field is refused. The `checksum` (SHA-256 over the file's contents in canonical form) means a damaged or edited file is refused outright; the `signature` still decides what counts as this server's own unchanged file. Every value is walked too: at most 100 settings, 12 levels of nesting, 20,000 values and 8,000 characters per text, and no `__proto__`, `constructor` or `prototype` keys. The browser sends the file's text as uploaded, so the server checks the real file, not a copy the page already parsed. Version 1 files (`rvrevival-settings`, from before this check) are still read with the same checks, minus the checksum they never had.
- Downloads and restores are listed on the Activity page and in the logs channel.

### Highlights

**`/highlight add word`** gets you a DM when someone says that word (or short phrase) in a channel you can see. **`/highlight remove word`**, **`/highlight list`** and **`/highlight clear`** manage your words; up to 10 per server.

The DM shows the message and a link to it. It matches whole words only ("cat" doesn't match "category"), never for your own messages or messages that already mention you, and not while you're chatting in that channel yourself (in the last 5 minutes). You get at most one DM per channel every 5 minutes. Your DMs from the server need to be open. Words are private: only you see them. Message text needs the **Message Content** intent.

### AFK

**`/afk [message]`** says you're away. When someone mentions you or replies to you, the bot answers with your message and how long you've been away (once a minute per channel, and the notice deletes itself after 15 seconds). Your next message in the server marks you back, and the bot says welcome back (that message also deletes itself).

**`/afk welcome-back:False`** turns that welcome back message off for you. You still come back with your next message and your nickname is put back, the bot just doesn't post about it. The bot remembers your choice in every server until you use `welcome-back:True`, and `/mydata` deletes it.

If the bot may change your nickname (it has **Manage Nicknames** and a higher role than yours), it adds "[AFK] " in front of it while you're away and takes it off when you're back. Mentions in AFK messages never ping anyone. To turn `/afk` off, hide it in **Server Settings → Integrations**.

### Server info

**`/serverinfo [private]`** posts a card about the server: its name, icon, banner and description, the owner, when it was created, members (split into people and bots once the bot has loaded the member list), text and voice channels and categories, roles, emojis and stickers, boosts and boost level, the verification level, and notable Discord features such as Community, Partnered or a custom invite link (named on a folding **Features** section; open it for the full list). `private:True` shows it only to you. The card uses the server's embed colour from the dashboard's Branding page. To turn it off, hide it in **Server Settings → Integrations**.

### Permission checkup

**`/checkup`** (Manage Server, private) lists what Rabble can't do in the server because it lacks a Discord permission: for each feature that's switched on, the permissions missing server-wide or in the channel it uses, and roles it's set to give that sit at or above its own. Optional ones (Manage Webhooks for faster logs, View Audit Log for "who did it") are listed apart. The list of what each feature needs is in `src/permissions/featureNeeds.js`; add a feature's needs there when it gets new settings.

The same check shows on the dashboard: in the Overview's Server checkup and at the top of each page, and saving a change that needs a permission Rabble lacks shows a warning straight away. After a setup command, button or form that switches on something Rabble can't do yet, the person gets a private note. When a feature has to skip something at run time (a welcome message, a level reward, an auto-thread, a raid kick) because of a missing permission, it posts a warning in the logs channel (else the mod-log), at most once a day for the same thing, besides the console line.

### Member and role info

Everyone can use these. Each posts a card in the channel, or only to you with `private:True`. Mentions on the cards never ping. Long lists (roles, key permissions) sit under folding sections whose headings already say the gist, so the cards stay short until someone opens them.

| Command | What it shows |
| --- | --- |
| `/userinfo [member] [private]` | Account creation date, when they joined, how many messages they've sent in the server (from Discord's message search; staff with Manage Messages also see when the last one was), nickname, their roles (highest first, up to 60, under a **Roles** fold that names the top three), key permissions (under their own fold), and whether they own the server, are a bot, are boosting, are timed out, are server muted or deafened in voice (even while they aren't in a voice channel) or haven't accepted the rules yet. Works for someone who left too (pick them by ID). Leave out `member` for yourself. |
| `/avatar [member] [private]` | Their profile picture, server picture (if set) and profile banner (if any), full size, with PNG, JPG, WebP and (when animated) GIF links. |
| `/roleinfo role [private]` | Colour, member count, position from the top, creation date, whether it's shown separately or anyone can mention it, what manages it (a bot, boosts or an integration) and its key permissions. Counting loads the member list once every 10 minutes at most; if that times out the count shows as "at least". |

### Bot info

**`/botinfo [private]`** posts the bot's card: what it is, servers, members across them and number of commands, then **What's new** with the first changes of the latest version from the changelog and a **Changelog** button, the rest of that version's changes under an **Other changes** fold, and a **Status** fold with online since, gateway ping, memory and versions. **Dashboard**, **Add to server**, **Vote** and **Privacy** buttons sit inside the card (Dashboard, Changelog and Privacy only when `DASHBOARD_URL` is set, Vote only with a vote link). **`/ping`** replies privately with the round trip and the gateway ping. **`/vote`** (needs `VOTE_URL` or `DBL_VOTE_URL`; with both, one button per list) replies privately with the voting page, when the person last voted and can vote again, and a **Remind me** button that sets one private `/remind` reminder; the bot never messages anyone about voting on its own.

**Bot lists.** All optional, set in `.env` (each is explained in `.env.example`):

| List | Votes give the Voter badge | Server count on the listing | Voting page |
|------|----------------------------|-----------------------------|-------------|
| top.gg | `TOPGG_WEBHOOK_SECRET`, webhook address `<DASHBOARD_URL>/hooks/topgg` (signed) | `TOPGG_TOKEN` | `VOTE_URL` |
| discordbotlist.com | `DBL_WEBHOOK_SECRET`, the same value as the listing's **Webhook Secret**, with **Upvote Webhook** set to `<DASHBOARD_URL>/hooks/dbl` | `DBL_TOKEN` (also sends the slash command list for the listing, each time the bot starts) | `DBL_VOTE_URL` |

A vote on either list gives the same **Voter** badge on rank cards for 7 days (cosmetic only). Only the voter's Discord user ID, the time and a count are kept; lists are sent the server count and nothing else. `<DASHBOARD_URL>/vote` and the Vote button in `/botinfo` open `VOTE_URL`, or `DBL_VOTE_URL` when that is the only one set.

### Fun commands

| Command | What it does |
| --- | --- |
| `/coinflip` | Heads or tails. |
| `/roll [dice]` | Rolls dice written like `1d20`, `2d6+3` or just `20` (default `1d6`). Up to 100 dice with up to 1000 sides and a modifier up to ±1000. |
| `/choose options` | Picks one of 2 to 25 options split by commas or `\|`. |
| `/8ball question` | One of the 20 classic magic 8-ball answers. |
| `/colorpreview color [gradient]` | A color as a picture: a swatch with its hex code and your name in it on Discord's dark and light chat, with hex, RGB, HSL, the closest ready-made color and how easily it reads on each theme. Takes a hex code, an RGB value, a ready-made color's name or `random`; `gradient` adds a second color. Works anywhere (see [commands that work anywhere](#web-dashboard)); never touches a role (`src/commands/colorPreview.js`, `src/colors/previewImage.js`). |

Everyone can use them; answers are posted in the channel, use `crypto.randomInt`, and never ping. Keep them to one channel or turn them off on the dashboard's Permissions page.

### Mass roles

| Command | What it does |
| --- | --- |
| `/massrole add role who [has-role]` | Gives the role to every matching member who doesn't have it. `who` is **People (not bots)**, **Bots only** or **Everyone**; `has-role` limits it to members who also have that role. |
| `/massrole remove role who [has-role]` | Takes the role from every matching member who has it. |
| `/massrole cancel` | Stops the job running in this server; members already changed keep the change. |
| `/role in in-role role [action]` | The same job for every member (bots included) who has `in-role`, after a Confirm button that shows how many members it changes. `in-role` can be any role but `@everyone`. |

Needs **Manage Roles** or the mod role, with the same role rules as `/role` (not `@everyone` or a managed role, below the member's and the bot's highest role). As a failsafe, a role with admin or moderator permissions (Administrator, Manage Server, Manage Roles, Manage Channels, Manage Messages, Manage Webhooks, Manage Nicknames, Manage Expressions, Manage Events, Manage Threads, Ban, Kick, Timeout, Mention Everyone, View Audit Log) is never given this way, not even by the owner; taking one away is fine. One job runs per server, in memory: a restart stops it, and running it again skips members already done. Discord allows roughly one role change a second, so the reply shows progress and an estimate for its first 14 minutes, and the final count is posted in the mod-log channel. It needs the **Server Members Intent** to load the member list.

### Guide

**`/guide [topic]`** (or **`/help [topic]`**, the same command under the name new members try first) shows the dashboard's Guide in Discord, privately, so members can read it without logging in. It opens on the contents (a folding section per part, saying how many topics or commands it holds); **Previous** and **Next** page through every part and topic in order, and two menus jump to a part or to a topic in it. A topic's page has one folding section for each piece (Who can use it, Commands, Example, Good to know; on a command's page, one for each way to run it), with the first one open. `topic` (with suggestions as you type) opens a part or topic straight away. When `DASHBOARD_URL` is set, **Open on the dashboard** links to the same page there. The text is the same English as on the dashboard (it comes from `src/dashboard/public/guide.js`); the buttons and menus follow the user's language. Paging isn't logged; running `/guide` is, like every command.

**`/dashboard`** replies privately with an **Open dashboard** button that links to the server's page (`DASHBOARD_URL/g/<server id>`). Anyone can run it; the dashboard still decides what they may open (owner, Manage Server, or a dashboard role). Without `DASHBOARD_URL` it says the dashboard isn't set up.

### Ban appeals

Lets banned members ask to be unbanned without a second account or a DM to a moderator. Turn it on in the dashboard's **Ban appeals** page (off by default), then:

- Ban DMs include a link to the appeal form (`<DASHBOARD_URL>/appeal/<server ID>`); the page also shows the link to share. The bot reads `DASHBOARD_URL` from `.env` for this; without it, ban DMs have no link.
- The banned member logs in with Discord, sees the ban reason and answers up to 5 questions you set (or one general question). Only people banned from the server can send one, one open appeal at a time.
- Each new appeal is posted in the channel you pick (the mod-log channel otherwise) with **Accept** and **Deny** buttons and an **Open on dashboard** link. Pressing a button asks for an optional reason, then does exactly what the dashboard does. Only people with Manage Server, or a role ticked under **Who can decide in Discord** on the Ban appeals page, may use the buttons; anyone else gets a private "you can't decide" note. Once decided (here or on the dashboard), the message turns green or red, says who decided and why, and loses its buttons. Two people pressing at once can't both decide: the first one wins, and if Discord refuses to lift the ban the appeal stays open.
- Staff read the answers on the same page and **accept** (the ban is lifted and an unban case is added) or **deny**, with an optional reason. Either way the member gets a DM.
- After a denial they wait the days you set (30 by default; 0 for no wait) before appealing again.

Every decision shows on the dashboard's Activity page. The bot needs **Ban Members** to check bans and lift them.

### Leveling

Members earn XP for chatting and level up; reward roles are given automatically. Leveling is **off** until an admin turns it on with `/levels on` or on the dashboard's **Leveling** page.

- Each message earns 15 to 25 XP, at most once a minute per member, so spamming doesn't pay. Bots, webhooks and the `/country` channel never earn XP.
- Each level takes a little more XP than the last (100 to reach level 1, then 155, 220, 295…), up to level 500.
- `/rank [member]` shows a level, XP, progress to the next level and place on the leaderboard. `/leaderboard [period] [page]` shows the top members, 10 per page: all time, or by the XP earned this week (the last 7 days) or this month (the last 30 days). Both answer publicly.
- `/levels announce where:` picks where level-ups are posted: in the channel the member is chatting in (default), in one channel, by DM, or nowhere. `/levels message text:` changes the text (`{user}`, `{username}`, `{level}`, `{server}`); leave it empty for the default.
- `/levels reward-add level: role:` gives a role at a level (up to 25), `/levels reward-remove level:` takes it off the list. `/levels reward-mode` picks whether members keep every reward role they reached (default) or only the highest. Reward roles are checked again on every level-up, and the bot never gives bot roles or roles with moderator permissions (the same list as role panels).
- `/levels no-xp channel:` or `role:` switches XP off (or back on) in a channel, category or forum, or for members with a role.
- `/levels voice enabled:` lets members earn 10 XP a minute in voice channels (off by default). It only counts when at least two people (not bots) are in the channel, and never for deafened members, the AFK channel or no-XP channels and roles. Voice level-ups are announced in the voice channel's chat.
- `/levels boost multiplier:` gives server boosters more XP (for example `1.5`), and `/levels boost multiplier: role:` gives a role more XP (up to 10 roles). Boosts go from 1 to 5 in steps of 0.1; set `1` to remove one. Boosts don't add up: a member gets their highest one.
- `/levels set member: level:` moves someone to a level, `/levels reset member:` clears their XP. `/levels show` lists the settings, `/levels off` pauses leveling and keeps everyone's XP.
- **Weekly leaderboard** (dashboard, Leveling page): pick a channel and every Monday (00:00 UTC, checked every 10 minutes) the bot posts the 10 members who earned the most XP from Monday to Sunday. The first post is the Monday after the channel is picked, and a week is never posted twice. Pick a **top member role** too and the week's winner gets it, taking it from last week's (the role must be below the bot's and have no moderator permissions). Nothing is posted while leveling is off or when nobody earned XP.

The dashboard's **Leveling** page has all the same settings plus the full leaderboard (all time, 7 days or 30 days), and each member's history page shows their level and rank. `/levels` needs **Manage Server**; the bot needs **Manage Roles** (with its role above the reward roles) to give rewards.

### Country roles

Members pick the country they live in and get a role named after it. They can only pick once; after that, only staff can change it.

Country roles are **off in servers that add the bot for the first time**: `/country`, `/country-help` and `/country-staff` start disabled. Turn them on from the dashboard's Permissions page. Servers that already had settings keep them.

- **The guide's buttons** (the easy way, no slash command). `/country-help` posts the guide with one button per continent (Africa, Asia, Europe, North America, South America, Oceania) and a **Type my country** button.
  - A continent button privately shows that continent's countries in A–Z lists (25 per list, Discord's limit, so Africa is split into three). The member picks theirs and gets the role. Central America and the Caribbean are under North America. Every country is under exactly one continent (`src/countries/continents.js`).
  - **Type my country** opens a small form with one box. An exact match (`Germany`, `USA`, `Deutschland`) gives the role right away. Otherwise the bot shows a list of close matches to pick from, and never guesses. If nothing is close, it shows a *Try again* button.
  - Members who already have a country are told so as soon as they click.
  - The same rules and checks apply as for `/country`: one country per member, ISO-validated names, replies only the member sees, and every result in the logs channel (as *Country picker buttons*, with what they typed). It works in any channel the guide is posted in.
  - **Translate this message** privately shows the guide in the member's Discord language, with a menu to switch to any of the bot's seven languages (each listed in its own name, so Arabic is reachable too). The translated copy has the same continent and **Type my country** buttons, so members can get their role from it. The lists and replies that follow use the member's Discord language. These clicks aren't logged.
  - The buttons keep working after the bot restarts. Guides posted before a button was added don't have it, so run `/country-help` again to post a new one.
- **`/country country:<name>`** assigns a country role to the member who ran it.
  - Input is validated against the ISO 3166-1 list, so arbitrary text can never create a role.
  - Matching ignores case, spacing and accents, and accepts common aliases (`USA`, `UK`, `Turkey`) and the country's name in any of the bot's languages (`Deutschland`, `Estados Unidos`, `Allemagne`). Roles are always named in English.
  - The role is created if it doesn't exist yet. Existing roles are reused, and duplicates are never created, even under concurrent requests.
  - New roles have no permissions, no color, and are not hoisted or mentionable.
  - A member who already has a country role can't pick another. The bot names the role they have and tells them to ask staff. Any role named after a country counts, including ones added by hand.
  - `/country` never removes roles or touches anyone else's.
  - Replies are only visible to the member.
- **`/country-staff set member:<member> country:<name>`** (staff role only) makes that country the member's only country role, removing any others. It also cleans up members who picked several countries before the one-country rule existed.
- **`/country-staff remove member:<member>`** (staff role only) removes every country role from the member, so they can pick again with `/country`.
  - Discord can't hide a command by role, so everyone sees `/country-staff`, but the bot refuses anyone without the staff role (server admins included, unless they have it). To hide it, use *Server Settings > Integrations > the bot > /country-staff*.
  - Nothing works until an admin runs `/settings staff-role`.
  - Every change is logged with who made it.
- **`/country-help`** (Manage Server only) posts a standalone message in the current channel telling members how to get their country, with the continent, **Type my country** and **Translate this message** buttons under it, and confirms privately to the admin. When posted in the `/country` channel, it also says that any other message there is deleted automatically.
- **Dashboard → Country** shows every country setting in one place: the `/country` channel, the staff role, and the guide's wording (title, introduction, steps, notes and their headings) and colour, with a live preview. It can post the guide too, and saving updates the last guide posted (from the dashboard or with `/country-help`). The buttons are fixed and can't be changed there, so members' picks always work. Custom wording is used in the server's language; translated copies in other languages keep the built-in text (with the custom colour).

Needs: the **Manage Roles** permission, and the bot's role above every country role (including ones staff remove) (see [Setup](#setup), step 3). `/country-help` also needs **View Channel**, **Send Messages** (or **Send Messages in Threads**) and **Embed Links** in the channel it posts to. Keeping the `/country` channel clean needs **Manage Messages** in that channel.

Country names are the English ISO names, with a few shortened (for example *United States*, *Russia*, *Taiwan*). These live in `NAME_OVERRIDES` in `src/countries/countries.js`. Renaming one after roles exist makes the bot create a new role, so rename the Discord role too.

### Permissions

The dashboard's **Permissions** page has two tabs. Only the **server owner** or **whoever added the bot** (read from the audit log the first time the page opens, then remembered, since Discord keeps the audit log 45 days) can change the setup and the command rules; others with Manage Server can look.

**Simple** applies a premade setup in one step, after showing exactly what will change:

| Setup | What it does |
| --- | --- |
| Admins only | Only Discord's own permissions count (Ban Members for `/ban`, and so on). No mod role, no dashboard roles, no commands given to roles. |
| One staff team (recommended) | One role is the mod role and the staff role, and can open the dashboard. |
| Moderators and helpers | Moderators get every moderation command and the dashboard. Helpers become the staff role (country changes), can open the dashboard, and get `/warn`, `/note`, `/timeout`, `/untimeout`, `/purge`, `/slowmode`, `/case` and `/modlogs`. |

Applying a setup keeps commands you turned off, blocked roles and channel limits. Once any setup is chosen, the staff role no longer doubles as the mod role. The page also lists, per role, the commands it gets. They work right away: nothing has to be allowed under *Server Settings > Integrations > the bot*.

**Advanced** changes everything by hand:

- **Staff roles:** the mod role, the staff role and the dashboard roles.
- **Command permissions:** for each command, turn it off for everyone, give it to more roles (they use it as if they had its Discord permission; for commands everyone can use, it limits them to those roles), block roles, or keep it to some channels or categories. Members with Manage Server ignore role and channel limits; a command that's off is off for them too. `/antinuke` can't be given to roles, and `/country-staff` follows the staff role. Refusals are private and show in the logs channel. Changing these after applying a setup marks it as *Custom*.
- **Discord permissions count** (on by default): members with a command's Discord permission (Ban Members for `/ban`) can use it. Turn it off and a command that needs a permission also needs the mod role or a role given that command; the command then sees only what those roles give, and only Administrators (the owner included) skip the role and channel limits. Administrators always keep access. This covers slash commands; ticket buttons still accept Manage Threads.

The bot's rules work by themselves. Staff commands are registered without a Discord permission (except `/antinuke`, which needs Administrator), so Discord shows them to everyone and never blocks a role you allowed; the bot refuses anyone who has neither the command's permission, the mod role (for moderation commands), nor a role given the command. Discord's own *Server Settings > Integrations* page can still limit a command to roles and channels and hide it from everyone else, and limits set there apply on top.

### Joining a server

When the bot is added to a server it posts a short setup message in the server's system channel, or the first text channel it can post in: a dashboard link, a five-step **Quick setup** checklist, `/guide` and `/settings`, any invite permissions its role is missing (someone unticked them), and **Open dashboard** and **Read the guide** buttons.

**Clickable commands.** When the bot starts it fetches its registered commands, and commands written as `` `/name` `` or `` `/name sub` `` in the setup message and `/guide` become clickable mentions. Until then (or for commands registered per server) they show as plain text. A brand-new server also gets the country role commands switched off (see [Country roles](#country-roles)).

### Web dashboard

A website where admins log in with Discord and manage the bot without slash commands. Each server has a sidebar grouped into General, Moderation, Protection, Community, Messages and Settings, with a green dot next to every feature that's switched on. **Ctrl+K** (⌘K on a Mac, or `/`) opens a search box that jumps to any page or server. On phones the sidebar becomes a menu behind the ☰ button. Pages switch without reloading.

- **Landing page:** what visitors see before logging in: a hero with **Add to Discord** and **Open dashboard** buttons, whether the bot is online and for how long, and bot-wide numbers (servers, members across them, commands run, moderation cases, tickets and the uptime over the last 30 days), a bar for each of those days colored by its uptime, and the bot's Discord ping, from `GET /api/public/stats`. That route needs no login, only gives totals across every server (never anything about one server or person), and counts them at most every 2 minutes. The bot records commands run, its start time and a heartbeat every minute in `data/bot.db`; it shows as offline after 3 minutes without one. Each heartbeat also saves the ping and adds the minute since the last one to that hour's online time (table `bot_uptime`, pruned after 31 days), so the uptime is measured, not estimated: time the bot was down never counts as up, days before tracking began show as gray (no data), and percentages are rounded down. People appealing a ban still get the plain login card. Below that it lists every feature with its main commands, the three setup steps, what the dashboard gives staff, a "Why Rabble" section, **Every permission, explained** (each permission the invite asks for, grouped by what it's for; a test checks the list matches the invite link), a short FAQ and a footer with Product, Help and Legal links.
- **Status page:** `/status` shows whether the bot is online, its ping, commands run and the 30-day uptime bars, refreshed every minute, without logging in. For an external uptime monitor (UptimeRobot, Better Stack and so on), point it at `/healthz/bot`: it answers 200 while the bot is online and 503 once it has missed its heartbeats for 3 minutes. `/healthz` answers 200 while the dashboard is up.
- **Rabble news and "Add Rabble to a server":** three gentle ways to turn people who only use Rabble from their own account into servers that have it. Nothing is ever sent to someone who didn't ask.
  - **Rabble news** is an opt-in DM about new features. It is off for everyone until they turn it on themselves: the switch in the dashboard's account menu, the button under `/mydata`, or the button on the note below. Developers write a post on `/dev/news` (**Send me a test** first, then **Send to everyone who asked**); the dashboard queues it in `news_posts` and the bot sends it within a minute, one DM a second, through `sendDm`. Real news goes out at most once every 24 hours, one post at a time, and a post can be stopped part-way. Every news DM has a **Stop Rabble news DMs** button. Code: `src/news/`, `src/members/accountPrefs.js`, `src/dashboard/routes/news.js` (migration 84: `account_prefs`, `news_posts`).
  - **News on the site:** a post on `/dev/news` can also go on the site for everyone (**On the site, for everyone**, on by default): the public `/news` page, and a card on the dashboard's server list until the person has read it. A site post needs no DM and has no daily limit, and **Take off the site** removes it again. A test is never shown on the site. `GET /api/public/news` is what the page reads.
  - **After a command from a user install:** Discord lets people add an app to their account instead of a server, and they then see Rabble's commands in servers that don't have it, where most can't work. After such a command the bot adds a private note with an **Add Rabble to a server** button, at most once a week per person (`src/guilds/installNudge.js`). Between notes, a command refused for needing a server gets one plain line saying Rabble isn't in that server.
  - **Commands that work anywhere:** people who added Rabble to their account are offered only the commands that can work without Rabble in the server, in DMs and group chats too: `/remind`, `/userinfo`, `/whois`, `/avatar`, `/timestamp`, `/time`, `/coinflip`, `/roll`, `/choose`, `/8ball`, `/colorpreview`, `/guide`, `/help`, `/botinfo`, `/ping`, `/mydata` and the **Make it a quote** app. A command joins the list by building itself with `worksAnywhere()` (`src/commands/anywhere.js`); every other command is registered for server installs only (`registeredCommandData` in `src/permissions/commandRules.js`), so Discord doesn't offer it where it can't work. Outside a server with Rabble, `/remind` keeps the person's own list (stored under server `0`, always sent by DM), `/userinfo` and `/avatar` show the account alone, and **Make it a quote** posts the card without saving a quote. A server's own custom bot registers every command for its server only.
  - **Server list:** someone logged in to the dashboard with no server that has Rabble sees an **Add Rabble to a server** card instead of an empty list.
- **Incidents:** downtime is always explained. When the bot has missed its heartbeats for 3 minutes an incident opens by itself; when the heartbeats return it moves to **Monitoring**, and after 30 minutes online it is **Resolved**. The bot checks with each heartbeat and the dashboard every minute, so an outage is recorded even if one of them was down (the bot also records the outage it has just come back from when it starts). `/status` shows each open incident with its five stages (**Investigating, Identified, Fixing, Monitoring, Resolved**) and when it reached each, why it happened, and every update; a strip under the top bar links to it from every other page; resolved incidents stay on `/status` for 90 days. Developers write the title, the cause and the updates on `/dev/incidents`, can report an incident by hand (for a problem that isn't an outage), and can correct times. An incident can't be marked resolved by hand until its cause is written; one that resolved by itself is flagged **Needs a cause** on the Developer pages until someone writes it. Tables `incidents` and `incident_updates` (`src/stats/incidents.js`, routes in `src/dashboard/routes/incidents.js`).
  - `/dev/incidents` is built around the next step: an open incident shows where it stands and one box to post the next update, with the stage already picked and words suggested; choosing **Resolved** asks for the cause there. A resolved incident with no cause shows only the cause box. Titles, times and old updates are edited under folds.
  - The master dashboard (`/dev`) opens with one line (everything good, or how many things need attention) and a list of what to look at: open incidents, missing causes, errors, stale backups or commands, waiting free Pro requests.
- **What's new:** `/changelog` lists recent changes, newest first. Add an entry at the top of `src/dashboard/public/changelog.js` when something visible ships.
- **Link previews and search results:** every address gets its own title, description, canonical address, Open Graph and Twitter card tags, written into the HTML by the server, because Discord, Slack, X and search engines read them without running JavaScript. So a link to `/guide?topic=cmdban` previews as *"/ban command · Rabble Guide"* with that command's summary, `/status` as the status page, and so on, each with its own address in `og:url`. What a page is called lives in one place, `src/dashboard/public/pageMeta.js` (guide pages take their title and description from `guide.js`, the changelog mentions the newest version), and `src/dashboard/seo.js` turns it into tags; the app uses the same file to rename the browser tab as you move around. Pages behind a login (`/servers`, `/g/<id>/...`, `/appeal/<id>`) are named too ("Cases · Rabble dashboard") but marked `noindex`, and never mention a server. A test fails if two public pages share a title or description, or one runs past 160 characters. Discord keeps a preview for a while, so a link it has already shown may keep its old preview for a bit after a deploy.
- **Search engines and caching:** `/robots.txt` keeps crawlers out of `/api/`, `/auth/` and the server pages, and `/sitemap.xml` lists the public pages, every guide part and every guide topic. The home page carries JSON-LD data describing the bot, and guide pages carry their breadcrumbs. `app.js` and `style.css` are linked with `?v=<hash of src/dashboard/public>`, so browsers cache them for a year and still get the new ones after a deploy; fonts, the favicon and the link preview image are cached for a week; the page itself always revalidates. Every link preview uses the image `og-image.jpg`, with the address from `DASHBOARD_URL` filled in by the server, and every response is compressed (brotli or gzip).
- **Servers:** every server you can open, with a search box. Servers without the bot get an invite link.
- **Overview:** member and online counts, total cases, cases in the last 7 and 30 days, running temporary bans, a **Server checkup** (invite permissions the bot's roles are missing, roles it's set to give that are at or above its highest role, and channel settings whose channel was deleted, each with a Fix link), which features are on (each links to its page; Automod, Leveling and, for the owner, Anti-nuke have a switch on the tile), a setup checklist (hidden once everything is done), a chart of cases per day for the last 30 days (click the legend to hide actions), cases per action, the latest cases, the busiest moderators (each links to their cases), the most moderated members (each links to their history) and the top commands of the last 30 days (only counts per command and day are kept, for 35 days). The checkup and top commands come in the same request as the chart.
- **Guide:** how to use the bot and every feature, in English: who can use what, each command with an example, setup steps, Discord's own features to try first, and troubleshooting. It's split into pages: the first page has a card per part (Getting started, Moderation, Protection, Community, Messages, Settings, Reference) and a search over every topic, each part has its own page listing its topics, and each topic has its own page with the other topics in its part and Previous and Next links (`/g/<id>/guide?part=<id>`, `?topic=<id>`). Ctrl+K finds parts and topics, and each settings page has a **How it works** button that opens its topic. The text lives in `src/dashboard/public/guide.js`; a test fails if a slash command or subcommand is missing from it. The same text is in Discord with `/guide` (see [Guide](#guide)). The guide is also public: `https://rabble.bot/guide` shows the same pages without logging in, without the server sidebar. The landing page links to it from step 3 of the setup steps and the footer; each feature card opens its guide topic (or part) and each command on a card opens its command reference page.
- **Activity:** every change made on the dashboard, newest first, with who made it and what changed. Kept even when there's no logs channel (the newest 500 per server). Filter by person or search the text. Settings changes have an **Undo** button that puts back what they replaced; any setting changed again since is left alone and listed, the undo is itself listed (and can be undone), and each change can be undone once.
- **Cases:** every moderation case, newest first. Search reasons and names, pick one or more actions, and filter by member ID, moderator ID and date range; clicking a name shows only their cases. Active filters show as chips you can remove. **Export CSV** downloads the filtered list (up to 10,000 cases). Reasons can be edited (the mod-log post is updated too) and cases deleted.
- **Members:** find someone by the start of their username or nickname, or paste a user ID to find someone who left. Each person's page shows when their account was made (flagged if under 7 days old), when they joined, how many times they joined, their roles, a timeout or temporary ban in progress, Discord's ban reason if they're banned, every case as a timeline, their support tickets (with links to the threads), their level and leaderboard place, and their recent joins and leaves (the bot keeps the newest 50 per person). Each case in **Cases** has a *History* link to it.
- **Tickets:** the ticket panel editor (with a live preview, for people who can change settings), and every support ticket, newest first, filtered by open or closed and by member ID. Each ticket shows who opened and closed it, the reason, a link to its thread, its history (everything the ticket log recorded) and its transcript, drawn like the Discord conversation (also opened as its own page, or downloaded as `.html` or `.txt`).
- **Automod:** the main switch, each rule with its action and numbers, banned words and allowed websites (one per line), timeout length, and exempt roles and channels (see [Automod](#automod)).
- **Anti-nuke:** the main switch, what happens to someone who goes over a limit, each limit, and trusted people. Only the server owner can change it (see [Anti-nuke](#anti-nuke)).
- **Raid protection:** the new-account gate, join-wave alerts, and a running lockdown (see [Raid protection](#raid-protection)).
- **Welcome & leave:** the welcome and leave channels and messages (empty boxes show the default) and the welcome DM.
- **Roles & panels:** roles given on joining, giving roles back on rejoin (with roles to never give back), role pick confirmations, and the server's role panels (make, edit, move and delete them, with a live preview; `/rolepanel` in Discord does the same). Community servers get a tip recommending Discord's Onboarding.
- **Starboard:** channel, stars needed and emoji.
- **Birthdays:** channel, role, time zone and greeting.
- **Leveling:** the main switch, where and how level-ups are announced, reward roles, voice XP and XP boosts, channels and roles that earn no XP, and the leaderboard for all time, the last 7 days or the last 30 days, with each member's level and progress (see [Leveling](#leveling)).
- **Country:** the `/country` channel.
- **Custom commands:** every saved answer for `/tag`, with its name and text; add, edit or remove them (see [Custom commands](#custom-commands)).
- **Auto-responders:** each trigger, match, channel and reply (see [Auto-responders](#auto-responders)).
- **Scheduled:** schedule a message (channel, first post in your own time zone, repeat), and see or delete the upcoming ones (see [Scheduled messages](#scheduled-messages)).
- **Staff roles:** staff and mod roles, the quarantine role, and the mod-log channel.
- **Logging:** the logs and server-log channels, a switch for each server-log event, ignored channels or categories (with a filter), and the ticket log channel with a switch for each kind of ticket entry.
- **Backup:** download every setting as a file, or restore one after seeing what would change (see [Settings backup](#settings-backup)).
- **Permissions:** premade setups (Simple), or roles and command rules (Advanced), plus a table of every role with its color, its strongest permissions and what the bot uses it for (see [Permissions](#permissions)).

Settings pages show a save bar when something changed, and ask before you leave with unsaved changes.

**Dashboard roles.** Members with one of the roles ticked under *Permissions* can open the server's Overview, Cases (view, edit reasons, delete, export) and Members without Manage Server. Only people with Manage Server can see or change settings. Roles are checked against Discord on every request (at most 30 seconds old), so removing someone's role takes their access away right away.

**Edit layout.** On the Overview and on every settings page with two cards or more, **Edit layout** lets each person arrange the page their own way: drag a card to move it, drag its right or bottom edge to resize it on a 12-column grid, hide cards, and reset to the default. Every change also has a button, and a card's move handle takes the arrow keys (Shift with the arrow keys resizes). Under 640px of space the cards are one column and only their order and visibility apply. A layout belongs to the person (not the server), is saved per page with `PUT /api/me/layouts/:page` (table `dashboard_layouts`) so it follows their account, and is also kept in the browser, which holds a change until the server has it. A page nobody customised is left exactly as it's built. The rules are in `src/dashboard/public/layoutModel.js` (shared with the server, which checks every layout), the page side in `layoutBoard.js`. A new settings page gets it for free; give a card `data-layout-id` when its title isn't a plain string from the language files.

**Appearance.** The account menu (top right) picks a style (Clean, or Rumble: a game-style look with chunky Lilita One headings, bold outlines and comic shadows), a theme (match the device, light or dark), one of 8 accent colors and comfortable or compact spacing. It's remembered per browser.

Every change made on the dashboard is listed on the **Activity** page and posted in the server's logs channel with who made it, like commands are. The bot picks up dashboard changes within 5 seconds. The dashboard is in the same 7 languages as the bot (picked from the browser, or the account menu).

**How it works.** It's a second process (`npm run dashboard`, pm2 app `rabble-dashboard`) that shares `data/bot.db` with the bot. It only listens on `127.0.0.1:3080`; nginx (or Caddy) puts it on the internet with HTTPS. Logging in uses Discord OAuth2 with the `identify` and `guilds` scopes only, so it can see your name, avatar and server list, nothing else. Permissions are re-checked against Discord on every request (your server list is re-read at most every 5 minutes, or when you press *Refresh list*). Logins last 7 days. The session cookie is HTTP-only and Secure, and changes are only accepted from the dashboard's own address.

**Terms of Service and Privacy Policy.** The dashboard serves them at `/terms` and `/privacy` (sources in `src/dashboard/legal/`), linked from the landing page's footer. Discord asks for both before it verifies a bot: in the Developer Portal > your application > *General Information*, set **Terms of Service URL** to `https://rabble.bot/terms` and **Privacy Policy URL** to `https://rabble.bot/privacy`. The pages give `support@cedartechsolutions.ca` as the contact; set `LEGAL_CONTACT` in `.env` (an email address, a web address such as a Discord invite, or plain text) to show something else. The text was written from what the bot actually stores, but it's a template, not legal advice. When a feature starts storing something new, update the Privacy Policy and its date.

**Developer section** (`/dev`, for the people who run the bot, not server staff). The account menu shows **Developer** to the bot application's owner, the Admin and Developer members of its Developer Portal team, and anyone listed in `DEVELOPER_IDS` in `.env` (user IDs, comma-separated); everyone else gets a 404 from every `/api/dev` route. It has five pages:

**Developer command** (`/serveraudit [server]`, for the same people as the Developer section). A full, read-only audit of a server: @everyone's permissions, how far Administrator and other server-control permissions are spread, roles that can promote themselves, role-order problems, empty, duplicate and pingable roles, bots with Administrator, channels that leak or hand out staff permissions, verification level, image filter, 2FA for moderators, Community, Onboarding and AutoMod use, permanent or orphaned invites and webhooks, and Rabble's own setup (the `/checkup` list plus missing logs, anti-nuke and raid protection). It also checks what @everyone can do day to day, roles Rabble hands out that carry staff permissions, settings that point at deleted roles or channels, open announcement channels, quiet channels, moderator cover, recently joined staff, the share of brand-new accounts, and the last 100 audit-log entries (new bots and webhooks, permission changes, bursts of bans or deletions). The report file ends with an inventory: server settings, every role, staff member, bot, channel (with who sees it), invite, webhook, AutoMod rule and Rabble's setup. It goes down to each permission: `src/audit/permissionNodes.js` lists every Discord permission with what it does, how risky it is and where it counts (a test fails when discord.js adds one that isn't listed), and the audit looks at each one in each role and each channel (members missing basics such as slash commands or message history, half-equipped staff roles, read-only channels still open through threads, permissions set where they do nothing, staff permissions that exist only inside a channel). It answers privately with a score out of 100, split into sections with a menu to jump between them: an overview, one section per area with its findings and a fix for each, every permission one by one with who holds it, and what passed. The whole report comes as two files: an HTML page to open in a browser (every permission, every role with each permission on or off, every channel's entries one permission per row, filter boxes) and the same as Markdown. `public: true` posts it in the channel instead, and a private answer has a **Post in channel** button; only the developer who ran it can use the buttons. It also looks for inconsistencies: permissions repeated on roles that @everyone already gives, staff roles with identical permissions, cosmetic roles (colors, levels, pings, pronouns, platforms, regions) that carry permissions, channel permission entries that do nothing, categories that don't match most of their channels, and duplicate channel names. The audit itself changes nothing. Findings marked 🔧 have a **Fix** button: it shows exactly what would change and says whether anyone's access changes; nothing happens until **Apply fix** is pressed, every change is written to the server's audit log with the developer's name, and **Undo** puts it back for 30 minutes. Fixes are applied only for a developer who is the owner or an Administrator of the audited server (`src/audit/repairs.js`). The command is never registered globally: the bot adds it only to servers a developer is a member of (on start, when a developer joins a server, and when the bot is added to one) and to the servers in `DEVELOPER_GUILD_IDS` (`.env`, comma-separated), and it checks that the person is a developer on every use. Where every developer in a server has Administrator, Discord hides the command from non-admins; where a developer is an ordinary member, the whole server sees it in the command list (Discord can't show a command to one person), and anyone else who runs it is refused. `server` audits any other server the bot is in, by ID. Code: `src/commands/serverAudit.js`, `src/commands/developerCommands.js`, `src/audit/`.
- **Master dashboard**: online status, servers (and how many joined this week and month), members, ping, 30-day uptime, commands per day and the top commands, errors per hour with the latest error messages, bot and dashboard memory, shards, which features servers use, the biggest servers and the latest developer actions. Reloads every minute. The bot writes its health report with each heartbeat (`bot_health`) and its server list when it connects, every 10 minutes and on join/leave (`bot_guilds`), since the dashboard is a separate process.
- **All servers**: every server with owner, members, when the bot joined, features on and commands in 30 days; search and sort. **Open dashboard** opens that server's normal dashboard read only (a banner says so; anything that changes something is refused on the server). **Get invite** gives the server's vanity link if it has one, else asks the bot for a week-long invite (Discord reuses the bot's existing one); it needs Create Invite and says so when the bot doesn't have it. The invite shows in the server's audit log with the developer's name as the reason.
- **Incidents**: report an incident, post its updates (the stage it is at and what is happening), write why it happened, correct times, delete a false alarm. See **Incidents** above.
- **News**: write Rabble news, send yourself a test, send it to everyone who asked for news by DM, and see how many each post reached.
- **Developer log**: every invite, every incident change, every news post and every server opened by a developer (once per server per 30 minutes), kept 90 days.

**Setting it up on the VPS** (once):

1. **DNS.** At the DNS provider for `rabble.bot` (Porkbun), add two `A` records, one with the host left blank (the root, `rabble.bot`) and one with host `www`, both with the VPS's public IP address as the value. Delete any parking `ALIAS`/`CNAME` records for the same names first. (Add `AAAA` records too if the VPS has IPv6.)
2. **Discord.** In the [Developer Portal](https://discord.com/developers/applications) > your application > **OAuth2**: copy the **Client Secret** (Reset Secret if you don't have it), and under **Redirects** add `https://rabble.bot/auth/callback`, then save.
3. **`.env`.** Add these lines to the bot's `.env` on the VPS:
   ```
   DISCORD_CLIENT_SECRET=<the client secret>
   DASHBOARD_URL=https://rabble.bot
   DASHBOARD_SESSION_SECRET=<output of: openssl rand -hex 32>
   ```
4. **Start it** next to the bot:
   ```
   pm2 start npm --name rabble-dashboard -- run dashboard
   pm2 save
   ```
5. **HTTPS.** Ports 80 and 443 must be open (`sudo ufw allow 80,443/tcp` if ufw is on).
   - **With nginx** (what the VPS uses): put this in `/etc/nginx/sites-available/rabble`, run `sudo ln -s /etc/nginx/sites-available/rabble /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx`, then get the certificate with `sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d rabble.bot -d www.rabble.bot --redirect`:
     ```
     server {
         listen 80;
         listen [::]:80;
         server_name rabble.bot www.rabble.bot;

         if ($host = www.rabble.bot) {
             return 301 https://rabble.bot$request_uri;
         }

         location / {
             proxy_pass http://127.0.0.1:3080;
             proxy_http_version 1.1;
             proxy_set_header Host $host;
             proxy_set_header X-Real-IP $remote_addr;
             proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
             proxy_set_header X-Forwarded-Proto $scheme;
         }
     }
     ```
   - **With Caddy** (if nothing else uses ports 80 and 443): install it (see https://caddyserver.com/docs/install#debian-ubuntu-raspbian), put this in `/etc/caddy/Caddyfile` and run `sudo systemctl reload caddy`. Caddy gets and renews the certificate by itself.
     ```
     rabble.bot {
         encode gzip
         reverse_proxy 127.0.0.1:3080
     }
     ```
6. Open https://rabble.bot and log in.

**Old addresses.** The site used to live at `rabble.cedartechsolutions.ca` (and before that `rumbleverse.cedartechsolutions.ca`). Keep their nginx server blocks and certificates, but make them `return 308 https://rabble.bot$request_uri;` instead of proxying, so old links, transcript links and form hooks keep working. 308 keeps the method and body, so POSTs from old Google Forms scripts still arrive; Stripe does not follow redirects, so its webhook endpoint must be changed to `https://rabble.bot/hooks/stripe` by hand.

After that, updates are the usual `git pull && npm ci`, then `pm2 restart rabble-bot rabble-dashboard`.

## Requirements

- Node.js 24 LTS (22.13 or newer works; moderation cases use the built-in `node:sqlite`)
- A Discord application with a bot user, invited to your server

## Setup

1. **Create the bot.** In the [Discord Developer Portal](https://discord.com/developers/applications), create an application. Copy the **Application ID** from *General Information*. On the **Bot** tab, click **Reset Token** and copy the token. Under *Privileged Gateway Intents*, turn on **Server Members Intent** (joins, leaves, nickname, role and timeout changes) and **Message Content Intent** (what edited and deleted messages said), and leave Presence off. If one is off, the bot still starts without it and says so in the console.

2. **Invite it.** Replace `YOUR_CLIENT_ID` and open:

   ```
   https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&scope=bot+applications.commands&permissions=27892477193430
   ```

   `permissions=27892477193430` is **Kick Members**, **Ban Members**, **Timeout Members**, **View Audit Log**, **Manage Roles**, **Manage Channels**, **Manage Nicknames**, **Manage Messages**, **Manage Webhooks**, **Read Message History**, **View Channels**, **Send Messages**, **Send Messages in Threads**, **Create Public Threads**, **Create Private Threads**, **Manage Threads**, **Add Reactions**, **Move Members**, **Connect**, **Speak**, **Embed Links**, **Attach Files**, **Create Expressions**, **Manage Events** and **Create Events**, which is what the current features need. If the bot was invited with fewer, either re-invite it with this link or give its role the missing permissions (for moderation: Kick Members, Ban Members, Timeout Members and View Audit Log server-wide, Read Message History for `/purge`, Create Private Threads and Manage Threads for tickets, Move Members and Connect for join-to-create voice, Connect and Speak for music, Manage Webhooks for posting logs through webhooks, Create Public Threads and Add Reactions for channel automation, Create Expressions for the Add emoji app). If a new feature needs more, update this number and re-invite the bot.

3. **Fix the role hierarchy.** In *Server Settings > Roles*, drag the bot's role above any roles it manages (existing country roles; new ones are created below it automatically) and above every member it should be able to ban, kick or time out. Keep it below your admin roles so moderators can't use it on admins.

4. **Install and configure.**

   ```bash
   npm ci
   cp .env.example .env    # PowerShell: Copy-Item .env.example .env
   ```

   Fill in `.env` (no quotes, no `Bot ` prefix):

   | Variable | Required | Purpose |
   | --- | --- | --- |
   | `DISCORD_TOKEN` | yes | Bot token. Treat it like a password. |
   | `DISCORD_CLIENT_ID` | for `register` | Application ID. |
   | `DISCORD_GUILD_ID` | for `register` | Server ID (enable Developer Mode, right-click the server, *Copy Server ID*). |
   | `BOT_LANGUAGE` | no | Force one language: `en`, `es`, `de`, `fr`, `pt`, `it` or `ar`. Empty uses each user's Discord language. |
   | `BOT_STATUS` | no | The status under the bot's name changes every minute: live totals (servers, members, commands run, uptime) and fun lines. `off` shows no status. |
   | `LOG_LEVEL` | no | `debug`, `info` (default), `warn` or `error`. |

5. **Register commands and start.**

   ```bash
   npm run register
   npm start
   ```

   Re-run `npm run register` whenever a command is added, removed, or its name, description or options change.

   **Public bot (many servers):** register globally with `npm run register -- --global` instead, then run `npm run register -- --clear-guild` once so your test server doesn't show every command twice. Global changes can take up to an hour to show up.

   After that, the bot keeps the global commands up to date itself: `register -- --global` saves a fingerprint of the commands in `data/bot.db`, and when the bot starts with commands that differ from it (an update added or changed one), it registers them globally again and says so in the console and on the dashboard's Developer page. Set `AUTO_REGISTER_COMMANDS=off` to only get the warning. With it on, `--clear-global` lasts only until the bot's next start.

## Scripts

| Script | What it does |
| --- | --- |
| `npm start` | Run the bot. |
| `npm run register` | Register commands in `DISCORD_GUILD_ID` (instant). |
| `npm run register -- --global` | Register commands globally (can take up to an hour). |
| `npm run register -- --clear-guild` | Remove this bot's commands from `DISCORD_GUILD_ID`. |
| `npm run register -- --clear-global` | Remove this bot's global commands. |
| `npm run dashboard` | Run the web dashboard (see [Web dashboard](#web-dashboard)). |
| `npm test` | Run the unit tests (no Discord connection needed). GitHub runs them on every push and pull request (`.github/workflows/test.yml`). |

If a command shows up twice, you have both guild and global copies; clear one of them.

## Project layout

```
src/
  index.js               Starts the bot
  register-commands.js   Registers every slash command
  config.js              Reads and validates .env
  interactionHandler.js  Routes commands, buttons and forms; always answers the user
  commands/
    index.js             The list of all commands (add new ones here)
    settings.js          Settings: /settings
    automodSettings.js   Settings: /settings automod
    country.js           Country roles: /country
    countryPicker.js     Country roles: the guide's continent buttons, form and lists
    countryStaff.js      Country roles: /country-staff
    countryHelp.js       Country roles: /country-help
    moderation.js        Moderation: /ban, /unban, /kick, /timeout, /untimeout, /softban, /note, /warn
    purge.js             Moderation: /purge (message search for /purge everywhere and /userinfo is in moderation/messageSearch.js)
    cases.js             Moderation: /case, /clearwarns, /modstats
    modlogs.js           Moderation: /modlogs with pages and case details
    channelTools.js      Channel tools: /lock, /unlock, /slowmode
    memberTools.js       Member tools: /role, /nick
    massRole.js          Mass roles: /massrole
    welcome.js           Community: /welcome
    rolePanel.js         Community: /rolepanel and its buttons
    rolePanelWizard.js   Community: the /rolepanel setup editor
    tags.js              Custom commands: /tag, /tags and the form
    autoResponder.js     Auto-responders: /autoresponder and the reply form
    remind.js            Reminders: /remind
    schedule.js          Scheduled messages: /schedule and the message form
    birthday.js          Birthdays: /birthday
    giveaway.js          Giveaways: /giveaway and its Enter button
    poll.js              Polls: /poll and the vote buttons
    starboard.js         Starboard: /starboard
    tickets.js           Support tickets: /tickets, the panel's button, the form and the Close button
    levels.js            Leveling: /rank, /leaderboard, /levels
    raid.js              Raid protection: /raid
    antiNuke.js          Anti-nuke: /antinuke
    quarantine.js        Quarantine: /quarantine
    tempRole.js          Temporary roles: /temprole
    voice.js             Join-to-create voice: /voice
    voiceTime.js         Voice time: /voicetime
    feed.js              Feeds: /feed
    stats.js             Server stats: /stats
    afk.js               AFK: /afk
    serverInfo.js        Server info: /serverinfo
    checkup.js           Permission checkup: /checkup
    infoCommands.js      Member and role info: /userinfo, /avatar, /roleinfo
    botInfo.js           Bot info: /botinfo, /ping
    vote.js              /vote: the voting page and an opt-in reminder
    fun.js               Fun: /coinflip, /roll, /choose, /8ball
    embed.js             Quick embeds: /embed
    guide.js             Guide: /guide, its page buttons and menus
    dashboard.js         /dashboard: a private link button to the server's dashboard page
    sticky.js            Sticky messages: /sticky
    highlight.js         Highlights: /highlight
    mediaOnly.js         Media-only channels: /mediaonly
    commandHelpers.js    Shared start of moderation-style commands (language, permission check)
  countries/             Country roles: country list, name matching and search
  roles/                 Country roles: find, create, assign and remove roles
  channels/              Country roles: keeps the /country channel clean
  community/             Community: welcome and leave messages, autoroles (welcome.js), role panels (rolePanels.js), custom commands (tags.js), auto-responders (autoResponders.js), the starboard (starboard.js, starboardStore.js), media-only channels (mediaOnly.js)
  giveaways/             Giveaways: saved in SQLite (giveawayStore.js), drawing winners (giveaways.js), ended on time (giveawayScheduler.js)
  polls/                 Polls: saved in SQLite (pollStore.js), the message and results (polls.js), closed on time (pollScheduler.js)
  tickets/               Support tickets: saved in SQLite (ticketStore.js), the panel, staff and messages (tickets.js), the panel's look and templates (panel.js), ticket types (categories.js), transcripts (transcript.js), the ticket log and history (ticketLog.js)
  raid/                  Raid protection: lockdown planning and restoring, the new-account gate and join alerts (raid.js), anti-nuke (antiNuke.js)
  permissions/           Who can use what: per-command rules (commandRules.js), the premade setups (presets.js), the command list for the dashboard (catalog.js), what each feature needs from the bot and the checks for it (featureNeeds.js, apiPermissions.js for the dashboard, botAccess.js for the bot)
  tempRoles/             Temporary roles: saved in SQLite (tempRoleStore.js), taken away when due (tempRoleScheduler.js)
  messages/              The card kit every card-style message is built with: cards, side pictures, link buttons, folding sections and "more" menus, plus the plain layout sent if Discord turns the newest parts down (cards.js). Reading a card back as text, pictures and files, for transcripts (cardText.js). Forms with the newest fields, such as the colour picker, and their plain fallback (forms.js). Embed builder: checking messages against Discord's limits (embedMessage.js), messages posted from the dashboard (sentMessageStore.js)
  feeds/                 Feeds: reading RSS and Atom (parseFeed.js), safe fetching and finding YouTube, Bluesky, Mastodon, Reddit and GitHub feeds (fetchFeed.js), saved in SQLite (feedStore.js), adding feeds and posts (feeds.js), checked on time (feedPoller.js); YouTube live pages (youtubeLive.js); Twitch and Kick APIs (twitch.js, kick.js, appToken.js, liveApis.js) and live checks (livePoller.js)
  stats/                 Server stats: counters and counts (statsCounters.js), creating and renaming the channels (statsUpdater.js)
  sticky/                Sticky messages: saved in SQLite (stickyStore.js), reposting (stickies.js)
  highlights/            Highlights: saved in SQLite (highlightStore.js), matching and DMs (highlights.js)
  afk/                   AFK: saved in SQLite (afkStore.js), notices and welcome-backs (afk.js)
  appeals/               Ban appeals: settings (config.js), saved in SQLite (appealStore.js), the staff message and deciding (appealMessage.js, shared with the dashboard), its Accept/Deny buttons (appealButtons.js); the form lives in the dashboard
  music/                 Music: settings (config.js), links and search (sources.js, soundcloud.js, bandcamp.js, catalogs.js for Spotify, Apple Music and Deezer, match.js, radio.js), safe downloads (net.js), HLS (hls.js), ffmpeg (stream.js), players and queues (player.js), the Now playing message (nowPlaying.js)
  voice/                 Join-to-create voice: making and deleting channels (tempVoice.js), saved in SQLite (tempVoiceStore.js); time in voice channels (voiceTime.js, voiceTimeStore.js)
  leveling/              Leveling: settings and level math (config.js), XP in SQLite (levelStore.js), earning XP and rewards (leveling.js)
  members/               Member history (memberEventStore.js), saved roles for quarantine and role persistence (savedRoleStore.js, rolePersistence.js)
  birthdays/             Birthdays: saved in SQLite (birthdayStore.js), greetings and the role each day (birthdays.js)
  scheduled/             Scheduled messages: saved in SQLite (scheduledMessageStore.js), posted when due (scheduler.js)
  reminders/             Reminders: saved in SQLite (reminderStore.js), sent when due (reminderScheduler.js)
  automod/               Automod: settings (config.js), what each rule matches (rules.js), acting on messages
  branding/              Branding: the per-server embed colour, and checks for the Branding page's changes
  logs/                  Logs channel, server log, posting to log channels, and a channel per log type (logRoutes.js)
  moderation/            Moderation: cases (SQLite), checks, actions, mod log, temporary bans
  settings/              Per-server settings (saved in data/bot.db)
  storage/               The SQLite database: opening it and schema migrations
  dashboard/             Web dashboard: server.js (start), app.js (routes), Discord login, sessions, settings backup and restore (backup.js)
    public/              The dashboard page (plain HTML, CSS and JavaScript, no build step) and its locales
  i18n/                  Language selection and locales/*.json (all features)
  utils/                 Shared: logger with token redaction, keyed lock, Discord error codes
tests/                   Unit tests using in-memory Discord fakes
```

## Adding a feature

1. **Commands.** Create `src/commands/<name>.js` exporting a factory that returns `{ name, data, execute }` (and `autocomplete` if needed). `countryHelp.js` is a small example. Buttons, forms and menus go in the command's `components` map, keyed by a fixed custom ID so they keep working after restarts (see `countryPicker.js`). Add it to the list in `src/commands/index.js`. Every command use is logged automatically; have `execute` return `result(Status.<SUCCESS | REFUSED | FAILED>, "<translation key>", values)` from `src/logs/actionLog.js` so the logs channel shows how it ended.
2. **Logic.** Put anything bigger than the command itself in its own folder under `src/` (like `countries/` and `roles/`), so features stay separate.
3. **Text.** Every user-facing string goes in all seven `src/i18n/locales/*.json` files with the same key. The tests fail if a language is missing a key.
4. **Permissions.** If the feature needs a new bot permission, update the invite link in [Setup](#setup) and re-invite the bot.
5. **Messages.** Build a message that shows information as a card with `src/messages/cards.js` (`card`, `beside`, `fold`, `folds`, `linkButton`, `moreMenu`) and send it through `sendCard`, which falls back to a plain layout if Discord turns the newest parts down. A card can't carry `content` or embeds, holds 40 parts and 4,000 characters of text, and a fold's heading and summary hold 100 each: put long text inside the fold instead of cutting it. `/botinfo` (`botInfo.js`) is a small example. A form (modal) that uses one of Discord's newest fields goes through `showForm` in `src/messages/forms.js`, which shows it again built plainly if Discord turns it down (`/embed` is the example). Anything that shows messages after they are gone should read cards with `readCard` in `src/messages/cardText.js`, as transcripts do.
6. **Tests.** Add `tests/<name>.test.js`; `tests/helpers/fakes.js` has fake Discord objects and `tests/helpers/cards.js` reads cards (`textOf`, `factOf`, `foldsOf`, `linksOf`). Check a card's size with `cardSize` for the longest input it can get.
7. **Docs.** Add a row to the [Features](#features) table and a section describing it.
8. Run `npm test`, then `npm run register` to publish the new commands.

## Languages

Replies use each user's Discord language when it's supported, otherwise English. `BOT_LANGUAGE` forces one language for everyone. Discord has no Arabic app language, so the bot can't detect Arabic speakers: set `BOT_LANGUAGE=ar` to reply in Arabic to everyone, or members can pick Arabic from the guide's **Translate this message** menu. Public posts (such as `/country-help`) use the server's language instead of the person who ran the command. Country roles are always named in English, but members can type a country's name in any of the bot's languages. Translations have not been reviewed by native speakers yet.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Missing required environment variable ...` | Create `.env` in the project root from `.env.example`. |
| Commands don't appear | Run `npm run register`, check `DISCORD_GUILD_ID`, and make sure the bot was invited with `applications.commands`. |
| "The application did not respond" | The bot isn't running. Check the `npm start` terminal. |
| "I can't manage roles…" / role is above mine | Give the bot's role **Manage Roles** and move it above the country roles. |
| Role limit reached | The server has 250 roles. Remove unused ones. |
| `/country-help` says it can't post | Give the bot **View Channel**, **Send Messages** and **Embed Links** in that channel. |
| Messages in the `/country` channel aren't deleted | Give the bot **View Channel** and **Manage Messages** in that channel (the log warns once when it can't). |
| `/country-staff` says no staff role is set | An admin runs `/settings staff-role`. |
| Nothing shows up in the logs channel | Check `/settings show`, then give the bot **View Channel**, **Send Messages**, **Embed Links** and **Attach Files** there, plus **Manage Webhooks** to post through a webhook (the console log warns once when it can't post). |
| Deleted messages are logged without their text | Turn on **Message Content Intent** in the Developer Portal (*Bot* tab), then restart the bot. |
| A member needs a different country | Staff run `/country-staff set`. |
| A moderation command says my role must be above theirs | Move the bot's role above the member's highest role in *Server Settings > Roles*. |
| `/lock` or `/nick` says I'm missing a permission | Re-invite the bot with the link in [Setup](#setup), or give its role **Manage Channels** and **Manage Nicknames**. |
| A moderator is told they can't use `/ban` etc. | Give them the mod role, or give their role the command on the Permissions page. If the command was limited under *Server Settings > Integrations > the bot*, allow their role there too. |
| Bans or kicks from Discord's menu show "Unknown" moderator | Give the bot **View Audit Log**. |
| No joins, leaves or role changes in the server log | Turn on **Server Members Intent** in the Developer Portal (*Bot* tab), then restart the bot. |
| Temporary bans aren't lifted | The bot needs **Ban Members**; it keeps retrying and warns once in the console. |
| Dashboard login says "Invalid OAuth2 redirect_uri" | Add `<DASHBOARD_URL>/auth/callback` exactly under OAuth2 > Redirects in the Developer Portal. |
| Dashboard login loops back to the login page | `DASHBOARD_URL` must match the address in the browser exactly (https, no trailing slash). |
| The dashboard site doesn't load | Check `pm2 logs rabble-dashboard`, that the DNS record points at the VPS (`dig rabble.bot`), and `sudo journalctl -u caddy` for certificate errors. |
| A server is missing from the dashboard | You need Manage Server there; press *Refresh list* after getting it. |

Set `LOG_LEVEL=debug` for more detail.

## Operational notes

- **Page scripts.** There is still no build step: the files in `src/dashboard/public/` are served as modules. When the dashboard starts it makes each script smaller in memory with esbuild (`src/dashboard/minify.js`), then compresses and keeps it. If esbuild can't load, the scripts are sent as written. `MINIFY_SCRIPTS=off` in `.env` turns it off for debugging.
- **Support server setup.** `npm run setup:server -- <server id>` builds the Rabble support server from `tools/supportServerLayout.js`: 13 roles in order (staff, Partner, Pro Supporter, Beta Tester, Translator, ping roles), 7 categories with their channels and permissions (read-only info channels, help/bug/suggestion forums, a Pro lounge, staff and development areas), Community, Onboarding with ping-role choices, and the welcome, rules and FAQ messages (posted into empty channels; later runs edit the ones Rabble posted so they match the layout and `DASHBOARD_URL`, and never touch anyone else's). Add `--dry-run` first to see what it would do. Rabble needs Administrator there while it runs (switch it off afterwards). It finds roles and channels by name, so it's safe to run again after editing the layout: it only creates or fixes what differs, keeps overwrites it doesn't manage and never deletes anything. At the end it prints the `SUPPORT_GUILD_ID` and `SUPPORTER_ROLE_ID` lines for `.env`.
- **Run one instance.** Some safeguards (like the duplicate-role guard) are in memory, so two instances could race.
- **Custom bots (Custom branding plan).** A server's owner can run every feature under their own bot (dashboard > **Custom bot**). To offer it, set `CUSTOM_BOT_KEY` in `.env` (`openssl rand -hex 32`; never change it afterwards, or saved tokens stop working), restart the dashboard, and start the runner once: `pm2 start npm --name rabble-custom -- run custom && pm2 save`. The runner starts one bot process per enabled custom bot whose server has Pro (at most `CUSTOM_BOTS_MAX`, default 25, each about 100 MB), restarts crashed ones after a growing pause, and stops bots whose server lost Pro. Each custom bot serves only its own server; while it is running there, Rabble ignores that server (and tells members who use Rabble's commands there to use the server's bot), and if it stops, Rabble takes over again by itself. A server with a custom bot is never treated as having removed Rabble, so its data is kept. Updates: `pm2 restart rabble-bot rabble-dashboard rabble-custom`. Logs: `pm2 logs rabble-custom`.
- **Settings and moderation cases** are stored in `data/bot.db` (plus `bot.db-wal` and `bot.db-shm` while running). Keep the `data/` folder when moving or updating the bot.
- **Backups.** Once a day the bot copies `data/bot.db` to `data/backups/bot-YYYY-MM-DD.db` (SQLite's online backup, so it runs while the bot works), checks the copy and keeps the last 14 days (`BACKUP_DIR` and `BACKUP_KEEP_DAYS` in `.env`). The Developer page shows the latest one and warns if a backup failed or the newest is more than two days old. These copies are on the same disk as the database, so they help after a bad update or a mistaken delete but not if the server itself is lost: set the `BACKUP_S3_*` keys in `.env` and the bot also uploads each day's copy, gzipped, to S3-compatible storage elsewhere (Cloudflare R2, Backblaze B2, Wasabi, AWS S3; use a private bucket, a write-only key and a lifecycle rule for how long to keep them; the Developer page shows the last upload and warns when one fails). To restore from there, download the `.db.gz` and `gunzip` it. Without that, copy them off the server now and then, for example from your PC with `scp moe@your-server:/home/moe/Rabble/data/backups/bot-*.db .` (or WinSCP), or with a nightly `rclone copy` to cloud storage. To restore: stop the bot and dashboard (`pm2 stop rabble-bot rabble-dashboard`), move `data/bot.db`, `bot.db-wal` and `bot.db-shm` aside, copy the backup to `data/bot.db` and start them again. For a copy right now, use `sqlite3 data/bot.db ".backup backup.db"`.
- **Servers that remove the bot.** The bot notes when it's removed from a server (or finds out at start that it was removed while offline). If it isn't added back within 30 days, everything stored for that server is deleted: settings, cases, levels, tickets and transcripts, and every other table with the server's ID (`src/guilds/departedGuilds.js`). If most of the known servers seem gone at once (a different bot token pointed at this database, say), nothing is marked and the console says why.
- **Sharding.** Discord requires a bot in 2,500 or more servers to connect as several shards. The bot runs as one process today and shards inside it are fine (discord.js's `shards: "auto"`), but splitting it over several processes (`ShardingManager`) needs work first: locks (`KeyedLock`), rate limiters, music players, schedulers and the in-memory caches assume one process, and each process would run every scheduler, so timers must be limited to shard 0 or moved to a single worker. SQLite in WAL mode handles several processes on one machine. Plan this before the bot nears 2,500 servers; the Developer page shows the count.
- **Command limits.** Discord allows 100 global slash commands, 15 user apps and 15 message apps per bot, 25 options per level and 8,000 characters per command. `tests/commandLimits.test.js` fails before a change breaks one, and warns once more than 95 slash commands are in use, so add new features as subcommands of existing commands where they fit.
- **Discord rate limits.** discord.js waits out every limit Discord reports, and on top of that the bot avoids asking more than it needs (`src/utils/rateLimits.js`, `src/utils/dms.js`):
  - stats channels are renamed only when the count changed and at most every 5 minutes; if Discord still says to wait, the bot retries after Discord's wait instead of holding up the channel. A counter whose channel can't be made is retried after 1, 2, 4… minutes (up to an hour), and not at all without Manage Channels;
  - join-to-create makes at most 3 channels a minute per member and 5 every 10 seconds per server;
  - starboard posts are edited once per burst of reactions, and only when the count changed;
  - welcome, leave and level-up messages that pile up while one is posting go out together; welcome DMs stop at 10 a minute per server;
  - every DM is paced (5 a second bot-wide) and people with closed DMs aren't tried again for 6 hours;
  - deletes by automod, media-only channels and the country channel that pile up go out as one bulk delete;
  - feeds, scheduled messages and welcome messages check the bot's permissions first, since refused requests count toward Discord's 10,000-per-10-minutes block; a warning is logged every 500 refused requests;
  - each person can use 10 commands, buttons or menus every 10 seconds;
  - any command, button or menu that hasn't answered after 2 seconds (because Discord made it wait) is acknowledged for it (`src/utils/ackWatchdog.js`), so it never shows "This interaction failed"; its answer lands in the same place when the work is done;
  - `/raid lockdown` and `/raid end` run one at a time per server and show progress every 10 seconds, like `/massrole`;
  - the bot process uses up to 40 requests a second and the dashboard 10, sharing Discord's 50; the dashboard's server-list Refresh asks Discord at most every 15 seconds.
- **Error tracking.** Every error the bot and the dashboard log is counted per message in the database and listed on the Developer page (**Errors by message**: how often, first and last time, kept 30 days), so a problem that keeps coming back is visible across restarts. Only messages are kept, never details; the full lines stay in `pm2 logs`. Set `ERROR_WEBHOOK_URL` in `.env` to a Discord webhook in a private channel and you also get a short note the first time a new error appears and when a process crashes.
- **Restarts.** On `pm2 restart` both apps finish what they are doing first (the dashboard answers requests in flight, the bot stops its timers and closes the database) and end within 8 seconds at most. pm2 only waits 1.6 seconds by default before killing a process, so give it more once: `pm2 delete rabble-bot rabble-dashboard`, then `pm2 start npm --name rabble-bot --kill-timeout 10000 -- start`, `pm2 start npm --name rabble-dashboard --kill-timeout 10000 -- run dashboard` and `pm2 save`.
- **Log files.** pm2 keeps each app's console output in `~/.pm2/logs/` and never trims it, so over months the files grow until the disk fills. Install pm2's log rotation once on the VPS:

  ```sh
  pm2 install pm2-logrotate
  pm2 set pm2-logrotate:max_size 10M         # start a new file at 10 MB
  pm2 set pm2-logrotate:retain 14            # keep 14 old files per app
  pm2 set pm2-logrotate:compress true        # gzip the old files
  pm2 set pm2-logrotate:rotateInterval '0 0 * * *'   # and a new file every midnight anyway
  pm2 conf pm2-logrotate                     # check the settings
  ```

  It runs as its own pm2 module (`pm2 ls` lists it) and keeps working after restarts. `pm2 logs rabble-bot` and reference-code searches (`pm2 logs rabble-bot | grep E-…`) work as before; older lines are in the rotated files (`zgrep E-7F3A9C ~/.pm2/logs/*.gz`). To shrink big logs right away, `pm2 flush` empties them. So the apps (and the module) come back after the VPS reboots, run `pm2 startup` once, then the `sudo …` line it prints, then `pm2 save`.
- **Upgrading from older versions.** Settings saved in `data/settings.json` (or the even older `data/country-channels.json`) are copied into the database the first time the new version starts, and `settings.json` is renamed to `settings.json.migrated` as a backup. The database is upgraded in place; existing cases are kept.

## Security

- Secrets come only from environment variables. `.env` is git-ignored; `.env.example` has placeholders only.
- Logs redact anything that looks like a Discord token, plus the configured token, client secret and session secret.
- Users only see fixed, friendly messages; errors and stack traces stay in the log.
- The bot uses the Guilds, Guild Messages, Guild Moderation, Guild Message Reactions (the starboard) and Guild Voice States (join-to-create voice) intents, plus the privileged Message Content intent (to show what edited and deleted messages said in the logs) and Server Members intent (joins, leaves and member changes). Message text is only ever copied into log channels. It uses only the permissions its features need (see the invite link in [Setup](#setup)). Roles it creates have zero permissions.
- The dashboard listens only on `127.0.0.1` and is reached through nginx or Caddy over HTTPS. It stores a hash of each login's session token, never the token itself, and the Discord access token encrypted with `DASHBOARD_SESSION_SECRET`. Every page sets a strict Content Security Policy, changes must come from the dashboard's own address, and requests are rate-limited. Members with a dashboard role only get the overview and cases, and can't change or delete a case (like `/case delete`); settings always need Manage Server. CSV exports prefix cells that start with `=`, `+`, `-` or `@` with `'` so spreadsheets don't run them as formulas.
