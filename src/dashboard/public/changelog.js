// What's new, shown at /changelog. Newest first. English, like the guide.
// Each entry is { date: "YYYY-MM-DD", title, items: [text] }.

export const CHANGELOG = [
  {
    date: "2026-12-03",
    title: "Ping several roles",
    items: [
      "Feeds, form feeds and bump reminders can ping up to 10 roles each instead of one. Pick them on the Feeds, Form feeds and Channel automation pages; the role each one pinged before is kept.",
    ],
  },
  {
    date: "2026-12-03",
    title: "/help, a lighter /settings and translated errors",
    items: [
      "/help opens the guide, the same as /guide, for everyone who types /help first.",
      "/settings keeps the basics: the staff and mod roles, the bot's channels and automod. Log events, ignored channels and roles, log options and automatic punishments for warnings are set on the dashboard's Logging and Moderation pages, and /settings show links there.",
      "Dashboard error messages now follow your language.",
      "The home page loads faster: the guide and this page's history load only when you open them.",
      "Dropdowns no longer cut off their text on phones (log channels, level curves, color sorting).",
    ],
  },
  {
    date: "2026-12-02",
    title: "Save message, giveaway drops and /firstmessage",
    items: [
      "New right-click app Save message: DMs you a copy of any message with a link back to it, and a Delete button to tidy up later.",
      "/giveaway drop posts a prize with a Claim button. The first member to click wins, right away.",
      "/firstmessage links the very first message in a channel.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Mass ban, channel reset and case filters",
    items: [
      "/massban bans up to 200 accounts at once from pasted IDs or mentions, after you confirm. Each gets a case, and the mod log gets one summary.",
      "/nuke resets a channel: a fresh copy with the same settings replaces it, and the bot's own settings (logs, welcome, feeds, schedules and more) move to the copy.",
      "/modlogs takes type: to show only warnings, bans, notes and so on.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Time zones and reminders at a set time",
    items: [
      "/time set saves your time zone, and /time show tells anyone what time it is for you before they ping you. /userinfo shows it too.",
      "/remind set takes at: like 18:30, 9pm or 2026-12-24 09:00, read in your own time zone. A time that has passed today means tomorrow.",
      "/timestamp uses your time zone when you don't pick one.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Rank cards and welcome cards",
    items: [
      "/rank now answers with a picture card: avatar, level, place and an XP bar, in your server's colour. /levels card or the Leveling page switches back to the plain embed.",
      "Welcome messages can carry a picture card with the new member's avatar, name and member number. Switch it on with /welcome card or on the Welcome & leave page, and try it with /test welcome.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Butterflies while you wait",
    items: [
      "Pages now load with a flapping butterfly instead of grey boxes. If a page takes more than a few seconds, playful lines and handy tips show under it, and a note says so when Discord is being slow.",
      "Addresses that don't exist get a proper page, with a little game to play while you're there.",
      "There may also be a few secrets hidden around the site. Rumour says there are more than a dozen, and that Appearance keeps count.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Staff statistics page",
    items: [
      "New Staff statistics page under Moderation: what each staff member did, for 7 days, 2 weeks, 1 month, 3 months, 6 months, 1 year or all time.",
      "It brings together tickets claimed and closed (with time to claim and ratings), moderation actions by kind, message reports handled and ban appeals decided, plus a chart of the team's activity over time.",
      "The Team overview table sorts by any column. The tickets per staff member list moved here from the Tickets page, which now links to it, and so does the Overview's busiest moderators.",
    ],
  },
  {
    date: "2026-12-02",
    title: "The AI assistant is coming soon",
    items: ["The AI ticket assistant now says Coming soon while we finish setting it up. It's off for every server until then, and no ticket text is sent to an AI."],
  },
  {
    date: "2026-12-02",
    title: "/purge works like Dyno's",
    items: [
      "/purge now has a subcommand for each kind of clean-up: any, user, bots, humans, links, invites, images, files, embeds, mentions and text.",
      "Purge by text with match, not, startswith and endswith, or around a message with after, before and between (paste the message link or ID).",
      "/purge duplicates deletes repeated messages and keeps the first copy; /purge reactions clears reactions without deleting anything.",
      "Up to 500 messages at once, and filtered purges look through the last 1,000. Pinned messages are always kept.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Tickets per staff member",
    items: [
      "The Tickets page ranks your staff by tickets claimed, over 7 days, 2 weeks, 1 month, 3 months, 6 months, 1 year or all time.",
      "Each person also shows the tickets they closed, how long tickets waited before they claimed them, and the average rating of the tickets they handled.",
      "It counts every claim since claiming was added, so your history is already there.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Faster ways around the dashboard",
    items: [
      "Pin the pages you use most: press Pin at the top of a page and it's listed under Pinned at the top of the sidebar, in every server.",
      "The search box (Ctrl K) opens with the pages you visited lately in this server.",
      "Ctrl S (⌘S on a Mac) saves the settings page you're on. Press ? to see every keyboard shortcut.",
      "The Channel automation dot in the sidebar also lights up when message link previews are on.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Repeating reminders and two ticket helpers",
    items: [
      "/remind set takes repeat: every day, week or month. Each one comes with a Stop button, and /remind list marks them with 🔁.",
      "/tickets rename gives the ticket you're in a better name, logged with who did it.",
      "/tickets close-request asks the member whether their ticket can be closed, with Close ticket and Keep it open buttons for them.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Message link previews, Add emoji and a hello",
    items: [
      "Message link previews: when someone posts a link to a message in your server, Rabble shows what it says, who wrote it and a Go to message button. Switch it on with /automate link-previews or on the Channel automation page. Private and age-restricted messages stay private.",
      "Add emoji: right-click a message, Apps > Add emoji, to add its custom emoji and stickers to your server. /emoji add does the same for emoji you paste.",
      "Mention @Rabble on its own and it tells you where to start, with buttons to the Guide and your server's dashboard.",
      "Rabble now asks for Create Expressions when invited (for Add emoji). Already in your server? Give its role that permission to use Add emoji.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Sharper moderation tools",
    items: [
      "/purge can keep to one kind of message (from bots, from people, links, server invites, files, embeds or mentions) or to messages with some text, and searches up to 500 messages when it does.",
      "/lock takes a duration: the channel unlocks by itself, even after a restart. /slowmode takes for: the old slowmode comes back after that long.",
      "New /modstats: how many actions each moderator took over 7, 30 or 90 days or all time, or one moderator's full breakdown.",
    ],
  },
  {
    date: "2026-12-02",
    title: "The AI assistant can answer members",
    items: [
      "New Answers to members card on the AI assistant page: the assistant answers members in their ticket from your knowledge base while they wait for staff. Off until you turn it on.",
      "Every answer says it's from an AI and has ✅ This solved it and 🙋 Talk to a person buttons. It stops in that ticket as soon as staff reply.",
      "It hands off to staff instead of guessing, stays quiet when no article matches (unless you allow general answers), and stops after the answers per ticket you set.",
      "Turn it on or off per ticket panel, and try it before saving with Try it > Answer to the member.",
    ],
  },
  {
    date: "2026-12-02",
    title: "A tidier Overview, and every case one click away",
    items: [
      "Click any of the Overview's Latest cases to open that case: member, moderator, reason, date, duration, whether the DM got through, with Edit reason, Delete and Copy link. Works with the keyboard too.",
      "The case number on the Cases page and in a member's history opens the same window, without reloading the list.",
      "The Overview's lists now sit in fixed places, so cards side by side are the same height: latest cases next to top commands, then cases by action, busiest moderators and most moderated members.",
      "Long command names like /quarantine release stay on one line, and every bar in a card starts at the same place.",
      "The Overview's 30-day numbers load faster on servers with a long case history.",
    ],
  },
  {
    date: "2026-11-26",
    title: "Make the AI assistant your own",
    items: [
      "Personality: give the assistant a name, a tone (friendly, professional, casual, formal, playful or empathetic), how much emoji it uses and notes in your own words.",
      "Replies: length, language (the member's, the server's or a fixed one), plain text or formatting, a greeting and sign-off with {member}, {staff}, {server} and {assistant}, check markers, and the wording of the AI label.",
      "Your instructions and topics to stay out of; what each priority means and words that always make a ticket urgent or high; how summaries read; what's removed from ticket text before it's sent; which staff roles can use Staff assist, the cooldown and how much of a ticket it reads.",
      "Changes per ticket panel, Try it to test the assistant on a sample ticket before saving, and What the AI is told to see its exact instructions.",
      "Some rules never change: it says it's an AI, never poses as a person, staff, Discord or Anthropic, never asks for passwords or card numbers, never helps break Discord's rules, and the AI label always shows.",
    ],
  },
  {
    date: "2026-11-18",
    title: "AI ticket assistant for staff",
    items: [
      "New AI assistant page: write a knowledge base (your FAQ, rules and fixes), then turn the assistant on. It's off until you do.",
      "Triage: when a ticket opens, the AI notes a priority, a one-line summary, a better ticket type and the articles that may answer it, in the ticket log where only staff look.",
      "✨ Staff assist in every ticket: Summarize ticket, and Suggest reply, a draft from your knowledge base that staff edit and send with their name.",
      "Closed tickets get a short AI summary in the ticket log and on their page. A monthly limit per server keeps the cost in check.",
    ],
  },
  {
    date: "2026-11-17",
    title: "Quotes: make any message a quote card",
    items: [
      "Right-click a message, then Apps > Make it a quote: the bot posts a card with the member's avatar fading into it, their words and \"- Name\" under them, and saves it in the server's numbered quote book.",
      "Buttons under every card: light or dark, avatar in colour or greyscale, bold, refresh, five fonts, six colour themes, Remove my quote, and To GIF, which makes the card again with an animated avatar moving.",
      "/quote random, get, search, list and top bring quotes back; /quote add saves something said in voice; /quote opt-out stops anyone quoting you.",
      "New Quotes page on the dashboard: turn quotes off, pick who may make, show and manage them, set a quote channel, a quote reaction (say 3 × 💬 makes a quote) and the look new cards start with, and search, fix or delete quotes.",
    ],
  },
  {
    date: "2026-11-16",
    title: "Tickets: deleted when closed, or as channels of their own",
    items: [
      "Closed tickets are now deleted once their transcript is saved (5 seconds after closing), instead of piling up as archived threads. The transcript stays in the ticket log and on the Tickets page. If it can't be saved, the ticket is kept so nothing is lost.",
      "Each ticket panel picks where its tickets go: private threads in the panel's channel, or private channels of their own in a category (the panel channel's category, or one you pick), like most big ticket bots.",
      "Each panel also picks what happens on close: delete, or keep it for staff. Kept channels are hidden from the member and can move to a closed tickets category.",
      "Old closed tickets still sitting in Discord? The Tickets page shows how many and deletes them in one click.",
    ],
  },
  {
    date: "2026-11-16",
    title: "Transcript links with a proper preview",
    items: [
      "A ticket's transcript link posted in Discord (or Slack, X, Telegram…) now previews as that ticket instead of Discord's login page: its subject, who opened and closed it and when, the category, the close reason and how many messages. Never the messages themselves; reading those still needs a staff login.",
      "Only links from the ticket log or the Tickets page get the summary, since they carry a key. A link typed by hand only says it's a ticket transcript.",
      "The ticket log's closed-ticket entry now has a View transcript button instead of a text link.",
      "New switch on the Logging page: \"Attach the transcript file\". Turn it off to post closed tickets with just the button, without the .html file.",
    ],
  },
  {
    date: "2026-11-14",
    title: "One place for automatic punishments after warnings",
    items: [
      "Warning thresholds are now \"Automatic punishments for warnings\" on the Moderation page, and they apply to every warning: a moderator's /warn, the Warn app and automod's \"Delete and warn\". Before, automod warnings never reached them.",
      "Automod's own \"too many warnings\" setting is gone. If you had it on, it was moved into your steps as a step within 1 day, so nothing changes for your members.",
      "Each step reads as a sentence (\"When a member gets 3 warnings within 1 day → Time out for 1 hour\"), timeouts can be set in minutes, hours or days, and \"What this means\" spells out the whole ladder. New servers can start from suggested steps.",
      "Each automod action now says what it puts on the member's record, and whether it counts toward these steps.",
      "New command: /settings warn-step adds, changes or removes a step from Discord.",
    ],
  },
  {
    date: "2026-11-13",
    title: "Music: many more songs found",
    items: [
      "Searches now look in SoundCloud, Audius and Bandcamp at once and rank the results together, so far more songs are found.",
      "Tags like (Official Video), lyrics and ft. are ignored when searching, and SoundCloud is asked for many more results, since its top hits are often previews only.",
      "Spotify, Apple Music and Deezer songs with no free copy on SoundCloud are looked for on Audius too. Audius links play as well.",
      "A playlist with songs that can't play keeps going: they're skipped and listed in one message.",
      "Songs that were found but wouldn't load now play: SoundCloud is asked for each of its stream formats in turn (it's retiring the old one), and when a song's audio still won't load, the same song is played from another library instead of being skipped.",
      "Fixed music on servers where it played nothing at all: the bot now reads SoundCloud's streams itself instead of leaving that to ffmpeg.",
    ],
  },
  {
    date: "2026-11-13",
    title: "Cleaner logs and ticket transcripts that look like Discord",
    items: [
      "Dashboard changes in the logs now show only what changed, a few lines per setting (like \"Bans: none → #bans\"), instead of the whole setting twice. Each setting gets its own section and the title links to the Activity page.",
      "Moderation entries (locks, slowmode, role and nickname changes, purges, automod) have a clear title and the moderator's avatar, and long role and permission lists are shortened to \"and 12 more\".",
      "No more double entries: a ban, kick, timeout, /role, /nick, purge or ticket action is logged once, in its case or ticket log entry, not again as a command use. Nickname, role and timeout changes the bot made for a moderation action, and leaves after a bot ban or kick, no longer repeat in the server log.",
      "Ticket transcripts are now a web page that looks like the conversation in Discord: avatars, names in role colours, formatting, mentions, embeds and files. Open it from the Tickets page or the link in the ticket log; only people who can see the server's tickets can open it. The ticket log attaches it as an .html file.",
      "Purge and bulk-delete transcripts are .html pages in the same look.",
    ],
  },
  {
    date: "2026-11-13",
    title: "Snooze, milestones, invite tracking and more",
    items: [
      "Reminders now come with Snooze 10 min, Snooze 1 hour and Tomorrow buttons, and right-click any message > Apps > Remind me to get a DM about it later.",
      "Member milestones: the bot celebrates every 100th member (or whatever you pick) in a channel. Set it up with /welcome milestones or on the Welcome & leave page.",
      "Invite tracking: /invites shows who invited whom and the top inviters. Off until you switch it on.",
      "/dehoist drops the symbols from names like !!!aaa that sort above everyone, and can do it automatically.",
      "Bot autoroles: new bots get their own roles with /welcome autorole bots:True or on the Roles & panels page.",
      "Giveaways can ask for a minimum account age and time in the server, and give a bonus role 2 entries.",
      "/timestamp turns a date or time into Discord timestamps everyone sees in their own time zone, and /mydata lets anyone see and delete what the bot keeps about them.",
    ],
  },
  {
    date: "2026-11-13",
    title: "Channel automation",
    items: [
      "A new Channel automation page and /automate: auto-publish announcement posts, auto-threads under every post, threads that never auto-archive, and auto-delete after 1 minute to 7 days (pinned messages stay).",
      "Auto-slowmode switches slowmode on when a channel gets busy and puts it back once things calm down.",
      "Auto-reactions add up to 5 emoji to every new post, like 👍 👎 for feedback.",
      "A counting game channel that keeps the best run, and DISBOARD bump reminders 2 hours after each bump, with a role ping and your own text.",
      "Rabble's invite now asks for Add Reactions and Create Public Threads, which these need.",
    ],
  },
  {
    date: "2026-11-13",
    title: "Automod catches scams, emoji floods, walls of text and glitched text",
    items: [
      "New Scam links rule: fake Discord and Steam sites (like dlscord.gift), links whose text shows one website but open another, and \"free Nitro\" bait. It times out by default, since hacked accounts post these, and it's on in every preset.",
      "New rules for too many emoji (10 by default), too many lines (15) and glitched \"zalgo\" text. Normal accents and scripts like Hindi, Arabic and Thai are never caught.",
      "/settings automod limit now suggests the setting as you type, and covers the new emoji and line limits.",
    ],
  },
  {
    date: "2026-11-13",
    title: "A far more detailed server log",
    items: [
      "21 new kinds of event: pins, name and avatar changes, boosts, voice joins, leaves, moves and server mutes, and server changes (channels and permissions, roles, server settings, emojis and stickers, invites, webhooks, threads, events, bots and apps, and Discord AutoMod rules).",
      "Entries say who did it: who deleted a message, changed someone's roles, muted or moved them, or changed a channel or role, from the audit log.",
      "Edits highlight exactly what changed, joins show the invite used and who made it, leaves show how long the member stayed, and voice leaves show time spent.",
      "New log options: compact entries, show or hide IDs, log bots too, highlight edits, say who did it, and show the invite used. Members with ignored roles can be left out.",
      "Events come in four groups (messages, members, voice, server changes), each with its own on/off switches and its own channel if you want. In Discord: /settings log-event, log-ignore-role and log-option.",
    ],
  },
  {
    date: "2026-11-12",
    title: "Music: search, queue tools, DJ controls and playlists",
    items: [
      "/search shows the 5 best matches for what you type; pick one from the menu or a number button.",
      "/queue manages what's next: view, remove, move, skip to a song, shuffle, clear, remove duplicates and remove songs from people who left.",
      "/music gains back, seek, forward, rewind, replay, autoplay (related songs when the queue runs out), audio effects like bass boost and nightcore, lyrics, and grab to DM yourself the song. Now playing shows a progress bar and Back and Shuffle buttons.",
      "DJ controls: DJ-only mode, vote skip for members who aren't DJs, a longest-song limit and 24/7 mode, on the Music page or with /music settings.",
      "/playlist saves your own playlists (up to 25, 200 songs each) and plays them on any server.",
    ],
  },
  {
    date: "2026-11-12",
    title: "Music player",
    items: [
      "/play plays songs, playlists and audio files in your voice channel: search by name, or paste a SoundCloud, Bandcamp, Spotify, Apple Music or Deezer link, or a link to any audio file or stream.",
      "/radio plays internet radio from about 50,000 stations, suggested as you type.",
      "/music controls the queue: skip, pause, loop, shuffle, volume, remove and move. The Now playing message has buttons for the common ones.",
      "Set a DJ role, the starting volume, the queue size and when the bot leaves on the new Music page or with /music settings.",
      "Only sources that allow it are played. Spotify, Apple Music and Deezer songs are matched to free copies on SoundCloud, and YouTube isn't supported because YouTube doesn't allow it.",
    ],
  },
  {
    date: "2026-11-10",
    title: "Send test buttons",
    items: [
      "Check a message without waiting for the real thing: Send test on the Welcome & leave, Logging, Leveling, Birthdays and Starboard pages, and Test on each feed and scheduled message.",
      "Tests post where the real message goes, with you as the member, a small \"Test sent by\" line on top, and no pings.",
      "The Automod page has Try a message: type something and see which rules would catch it, without posting anything.",
      "In Discord, /test does the same: /test welcome, /test logs, /test level-up, /test automod and more.",
    ],
  },
  {
    date: "2026-11-10",
    title: "Welcome, leave and DM messages as embeds",
    items: [
      "The welcome message, the leave message and the welcome DM can each have an embed: a title, description, colour, big and small images (or the new member's avatar), footer and fields. Variables like {user} and {server} work in it.",
      "Build them on the Welcome & leave page with a live preview, or with /welcome embed. The colour defaults to your Branding colour.",
    ],
  },
  {
    date: "2026-11-09",
    title: "Link previews for every page",
    items: [
      "Share a link to a guide page, a command's page, the status page or What's new, and the preview in Discord shows that page's own title and description instead of the home page's.",
      "Browser tabs are named after the page you're on, and search engines can find every guide page.",
    ],
  },
  {
    date: "2026-11-09",
    title: "Error codes",
    items: ["When something breaks, the error message now shows a short code (like E-7F3A9C). Give it to staff or support and they can find exactly what went wrong."],
  },
  {
    date: "2026-11-09",
    title: "Dashboard: undo, server checkup and quick switches",
    items: [
      "Undo a settings change from the Activity page, and filter it by person or search it.",
      "The Overview has a Server checkup: missing permissions, roles above Rabble's, and deleted channels, each with a Fix link.",
      "Switch Automod, Leveling and Anti-nuke on or off right from the Overview.",
      "A Top commands card shows what your server uses most in the last 30 days.",
    ],
  },
  {
    date: "2026-11-09",
    title: "Weekly leaderboard, clickable commands and a better welcome",
    items: [
      "A weekly leaderboard post every Monday, with an optional role for the week's top member. Set it on the Leveling page.",
      "Commands in /guide and the setup message are clickable: tap one to start typing it.",
      "The setup message Rabble posts when it joins has a quick setup checklist, a guide button, and warns when its role is missing permissions.",
    ],
  },
  {
    date: "2026-11-09",
    title: "Moderation: reports, right-click apps and warning thresholds",
    items: [
      "Members can report a message to staff: right-click it, then Apps > Report message. Staff get Delete, Time out and Dismiss buttons.",
      "Right-click a member for User info or Moderation history, without typing a command.",
      "Warning thresholds: after a set number of warnings in a set number of days, Rabble times out, kicks or bans on its own. Set them on the Moderation page.",
      "The reason box on moderation commands suggests the reasons your staff use most.",
      "The join log flags new members who share an avatar or name with a banned account.",
    ],
  },
  {
    date: "2026-11-09",
    title: "Tickets: claiming, auto-close, ratings and stats",
    items: [
      "Staff can claim a ticket with the 🙋 Claim button or /tickets claim, so everyone sees who is on it.",
      "Quiet tickets can close themselves: a warning first, then the close. Set it with /tickets auto-close.",
      "Members can rate the help from 1 to 5 stars by DM when their ticket closes (/tickets ratings).",
      "The Tickets page shows the last 30 days: tickets opened and closed, the average first reply time and the average rating.",
    ],
  },
  {
    date: "2026-11-09",
    title: "A status page, a clearer home page and a public guide",
    items: [
      "New status page at /status: live bot status, ping and 30 days of uptime, refreshed every minute.",
      "Uptime monitors can check /healthz/bot, which answers 503 while the bot is offline.",
      "The home page explains every permission Rabble asks for, and why it never needs Administrator.",
      "The guide is public at /guide, and every dashboard page has a clean address.",
      "Pages load faster on repeat visits: scripts and styles are cached until the next update.",
    ],
  },
  {
    date: "2026-11-09",
    title: "YouTube feeds, rebuilt",
    items: [
      "YouTube is one feed type with videos, Shorts and live switches.",
      "Feeds keep working when YouTube's own feed server fails, by reading the channel page instead.",
      "Channel links with /shorts, /videos, /streams or a share code are accepted.",
    ],
  },
  {
    date: "2026-11-08",
    title: "The big dashboard overhaul",
    items: [
      "Automod has a Simple view with presets and an Advanced view with per-rule tuning and a Log only action.",
      "Leveling has adjustable XP rates and a custom level curve with a graph.",
      "Each log type can go to its own channel.",
      "Tickets have a step-by-step panel wizard with a colour picker.",
      "Role panels can be made and edited on the dashboard.",
      "Every message box shares one list of variables, shown in the guide.",
      "Settings backups use a strict, checked format.",
    ],
  },
  {
    date: "2026-11-08",
    title: "Rabble is here",
    items: [
      "The bot is now Rabble, a public bot any server can add.",
      "Per-server branding: nickname, avatar, banner and embed colour.",
      "Feeds follow Twitch, Kick, YouTube live, Bluesky, Mastodon and GitHub releases.",
      "Role panels and the country picker ask before changing roles.",
    ],
  },
];
