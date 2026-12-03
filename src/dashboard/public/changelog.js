// The changelog, shown at /changelog: every Rabble release, newest first.
// English, like the guide.
//
// To add an update, put a new version at the top:
//   { version: "2.14.0", date: "YYYY-MM-DD", changes: [{ title, items: [text] }] }
// Raise the middle number for new features and the last one for fixes only,
// and set the same version in package.json (tests/changelog.test.js checks).

export const CHANGELOG = [
  {
    version: "2.13.0",
    date: "2026-12-03",
    changes: [
      {
        title: "Form feeds: Google Form answers in a channel",
        items: [
          "New Form feeds page: post every new Google Form response in a channel as a tidy embed, with a role to ping and your own colour. Up to 10 forms per server.",
          "Each form gets a ready-made script to paste into the form's Apps Script, with its own private address and secret. Long answers come as a file instead of being cut short.",
          "A Test button sends a sample response, and Rabble doesn't keep the answers: they go straight to your channel.",
        ],
      },
      {
        title: "Ping several roles",
        items: [
          "Feeds, form feeds and bump reminders can ping up to 10 roles each instead of one. Pick them on the Feeds, Form feeds and Channel automation pages; the role each one pinged before is kept.",
        ],
      },
      {
        title: "Pictures in message logs",
        items: [
          "Deleted messages in the logs now show their pictures, GIFs and stickers, not just their file names: up to 4 pictures as a gallery, the rest attached. Spoilers stay spoilers.",
          "Edit logs show the files an edit removed.",
        ],
      },
      {
        title: "/help, a lighter /settings and translated errors",
        items: [
          "/help opens the guide, the same as /guide, for everyone who types /help first.",
          "/settings keeps the basics: the staff and mod roles, the bot's channels and automod. Log events, ignored channels and roles, log options and automatic punishments for warnings are set on the dashboard's Logging and Moderation pages, and /settings show links there.",
          "Dashboard error messages now follow your language.",
          "The home page loads faster: the guide and this page's history load only when you open them.",
          "Dropdowns no longer cut off their text on phones (log channels, level curves, color sorting).",
        ],
      },
    ],
  },
  {
    version: "2.12.0",
    date: "2026-12-02",
    changes: [
      {
        title: "Save message, giveaway drops and /firstmessage",
        items: [
          "New right-click app Save message: DMs you a copy of any message with a link back to it, and a Delete button to tidy up later.",
          "/giveaway drop posts a prize with a Claim button. The first member to click wins, right away.",
          "/firstmessage links the very first message in a channel.",
        ],
      },
      {
        title: "Mass ban, channel reset and case filters",
        items: [
          "/massban bans up to 200 accounts at once from pasted IDs or mentions, after you confirm. Each gets a case, and the mod log gets one summary.",
          "/nuke resets a channel: a fresh copy with the same settings replaces it, and the bot's own settings (logs, welcome, feeds, schedules and more) move to the copy.",
          "/modlogs takes type: to show only warnings, bans, notes and so on.",
        ],
      },
      {
        title: "Time zones and reminders at a set time",
        items: [
          "/time set saves your time zone, and /time show tells anyone what time it is for you before they ping you. /userinfo shows it too.",
          "/remind set takes at: like 18:30, 9pm or 2026-12-24 09:00, read in your own time zone. A time that has passed today means tomorrow.",
          "/timestamp uses your time zone when you don't pick one.",
        ],
      },
      {
        title: "Rank cards and welcome cards",
        items: [
          "/rank now answers with a picture card: avatar, level, place and an XP bar, in your server's colour. /levels card or the Leveling page switches back to the plain embed.",
          "Welcome messages can carry a picture card with the new member's avatar, name and member number. Switch it on with /welcome card or on the Welcome & leave page, and try it with /test welcome.",
        ],
      },
      {
        title: "Butterflies while you wait",
        items: [
          "Pages now load with a flapping butterfly instead of grey boxes. If a page takes more than a few seconds, playful lines and handy tips show under it, and a note says so when Discord is being slow.",
          "Addresses that don't exist get a proper page, with a little game to play while you're there.",
          "There may also be a few secrets hidden around the site. Rumour says there are more than a dozen, and that Appearance keeps count.",
        ],
      },
      {
        title: "Staff statistics page",
        items: [
          "New Staff statistics page under Moderation: what each staff member did, for 7 days, 2 weeks, 1 month, 3 months, 6 months, 1 year or all time.",
          "It brings together tickets claimed and closed (with time to claim and ratings), moderation actions by kind, message reports handled and ban appeals decided, plus a chart of the team's activity over time.",
          "The Team overview table sorts by any column. The tickets per staff member list moved here from the Tickets page, which now links to it, and so does the Overview's busiest moderators.",
        ],
      },
      {
        title: "The AI assistant is coming soon",
        items: [
          "The AI ticket assistant now says Coming soon while we finish setting it up. It's off for every server until then, and no ticket text is sent to an AI.",
        ],
      },
      {
        title: "Fixes and safety",
        items: [
          "Fixed members sometimes losing a role when several were given or taken at once, for example a level reward, a colour and an autorole together.",
          "Members turned away by the raid join gate are no longer welcomed, DMed or given roles.",
          "Editing or deleting a case on the dashboard needs Manage Server, the same as /case delete.",
          "Rabble backs up its data every night, and a server's data is deleted 30 days after it removes the bot.",
          "Someone can have only one open ban appeal per server at a time.",
        ],
      },
    ],
  },
  {
    version: "2.11.0",
    date: "2026-12-01",
    changes: [
      {
        title: "/purge works like Dyno's",
        items: [
          "/purge now has a subcommand for each kind of clean-up: any, user, bots, humans, links, invites, images, files, embeds, mentions and text.",
          "Purge by text with match, not, startswith and endswith, or around a message with after, before and between (paste the message link or ID).",
          "/purge duplicates deletes repeated messages and keeps the first copy; /purge reactions clears reactions without deleting anything.",
          "Up to 500 messages at once, and filtered purges look through the last 1,000. Pinned messages are always kept.",
        ],
      },
      {
        title: "Tickets per staff member",
        items: [
          "The Tickets page ranks your staff by tickets claimed, over 7 days, 2 weeks, 1 month, 3 months, 6 months, 1 year or all time.",
          "Each person also shows the tickets they closed, how long tickets waited before they claimed them, and the average rating of the tickets they handled.",
          "It counts every claim since claiming was added, so your history is already there.",
        ],
      },
      {
        title: "Faster ways around the dashboard",
        items: [
          "Pin the pages you use most: press Pin at the top of a page and it's listed under Pinned at the top of the sidebar, in every server.",
          "The search box (Ctrl K) opens with the pages you visited lately in this server.",
          "Ctrl S (⌘S on a Mac) saves the settings page you're on. Press ? to see every keyboard shortcut.",
          "The Channel automation dot in the sidebar also lights up when message link previews are on.",
        ],
      },
      {
        title: "Repeating reminders and two ticket helpers",
        items: [
          "/remind set takes repeat: every day, week or month. Each one comes with a Stop button, and /remind list marks them with 🔁.",
          "/tickets rename gives the ticket you're in a better name, logged with who did it.",
          "/tickets close-request asks the member whether their ticket can be closed, with Close ticket and Keep it open buttons for them.",
        ],
      },
      {
        title: "Message link previews, Add emoji and a hello",
        items: [
          "Message link previews: when someone posts a link to a message in your server, Rabble shows what it says, who wrote it and a Go to message button. Switch it on with /automate link-previews or on the Channel automation page. Private and age-restricted messages stay private.",
          "Add emoji: right-click a message, Apps > Add emoji, to add its custom emoji and stickers to your server. /emoji add does the same for emoji you paste.",
          "Mention @Rabble on its own and it tells you where to start, with buttons to the Guide and your server's dashboard.",
          "Rabble now asks for Create Expressions when invited (for Add emoji). Already in your server? Give its role that permission to use Add emoji.",
        ],
      },
      {
        title: "Sharper moderation tools",
        items: [
          "/lock takes a duration: the channel unlocks by itself, even after a restart. /slowmode takes for: the old slowmode comes back after that long.",
          "New /modstats: how many actions each moderator took over 7, 30 or 90 days or all time, or one moderator's full breakdown.",
        ],
      },
      {
        title: "A much fuller Raid protection page",
        items: [
          "See at a glance whether the server is calm or under a raid, and lock it down or lift the lockdown with one button.",
          "A chart of recent joins, a history of past raids, and checks for Discord's own Safety Setup with links to fix them.",
          "New options: turn away accounts younger than a set age or without an avatar, lock down by itself when a raid starts, and pause invites during one. Try it with /test raid.",
        ],
      },
      {
        title: "Livelier pages and a bigger Appearance menu",
        items: [
          "Dashboard pages show key facts in their headers, tinted cards, Good to know tips and friendlier empty lists.",
          "Appearance has new Glass, Soft and Neon styles, your own accent colour, font, text size, corners, background, bold headers and less motion.",
        ],
      },
      {
        title: "Music plays the exact song you linked",
        items: [
          "Spotify, Apple Music and Deezer links now only play the same recording: never a cover, remix, live, sped-up or karaoke version, unless that's what you linked. If no exact copy is found, Rabble says so instead of guessing.",
        ],
      },
      {
        title: "The full member list",
        items: [
          "The Members page lists everyone in your server, or people who left, with filters for roles, join date, cases, warnings, timeouts, new accounts, boosters and members with no roles.",
          "Sort it, pick how many to show, and page through. Click anyone to open their history as before.",
        ],
      },
      {
        title: "Accept or deny ban appeals from Discord",
        items: [
          "The appeal message staff get now has Accept and Deny buttons, with an optional reason, plus a link to the dashboard.",
          "Pick who may decide in Discord on the Ban appeals page. Once decided, the message turns green or red and shows who decided and why.",
        ],
      },
      {
        title: "The AI assistant can answer members",
        items: [
          "New Answers to members card on the AI assistant page: the assistant answers members in their ticket from your knowledge base while they wait for staff. Off until you turn it on.",
          "Every answer says it's from an AI and has ✅ This solved it and 🙋 Talk to a person buttons. It stops in that ticket as soon as staff reply.",
          "It hands off to staff instead of guessing, stays quiet when no article matches (unless you allow general answers), and stops after the answers per ticket you set.",
          "Turn it on or off per ticket panel, and try it before saving with Try it > Answer to the member.",
        ],
      },
      {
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
        title: "Tidier Anti-nuke and Country pages",
        items: [
          "The Anti-nuke page puts its switch and punishment in one card, with limits and trusted people side by side and an easy Add person button.",
          "The Country page lines its cards up in one neat grid, and keeps one column on phones.",
        ],
      },
    ],
  },
  {
    version: "2.10.0",
    date: "2026-11-26",
    changes: [
      {
        title: "Make the AI assistant your own",
        items: [
          "Personality: give the assistant a name, a tone (friendly, professional, casual, formal, playful or empathetic), how much emoji it uses and notes in your own words.",
          "Replies: length, language (the member's, the server's or a fixed one), plain text or formatting, a greeting and sign-off with {member}, {staff}, {server} and {assistant}, check markers, and the wording of the AI label.",
          "Your instructions and topics to stay out of; what each priority means and words that always make a ticket urgent or high; how summaries read; what's removed from ticket text before it's sent; which staff roles can use Staff assist, the cooldown and how much of a ticket it reads.",
          "Changes per ticket panel, Try it to test the assistant on a sample ticket before saving, and What the AI is told to see its exact instructions.",
          "Some rules never change: it says it's an AI, never poses as a person, staff, Discord or Anthropic, never asks for passwords or card numbers, never helps break Discord's rules, and the AI label always shows.",
        ],
      },
    ],
  },
  {
    version: "2.9.1",
    date: "2026-11-25",
    changes: [
      {
        title: "Giveaway fix",
        items: [
          "Deleting a running giveaway's message now cancels the giveaway. Before, it kept running unseen and later posted a stray \"no one could be picked\" message.",
          "Giveaways whose message or channel was deleted while the bot was offline now end quietly.",
        ],
      },
    ],
  },
  {
    version: "2.9.0",
    date: "2026-11-18",
    changes: [
      {
        title: "AI ticket assistant for staff",
        items: [
          "New AI assistant page: write a knowledge base (your FAQ, rules and fixes), then turn the assistant on. It's off until you do.",
          "Triage: when a ticket opens, the AI notes a priority, a one-line summary, a better ticket type and the articles that may answer it, in the ticket log where only staff look.",
          "✨ Staff assist in every ticket: Summarize ticket, and Suggest reply, a draft from your knowledge base that staff edit and send with their name.",
          "Closed tickets get a short AI summary in the ticket log and on their page. A monthly limit per server keeps the cost in check.",
        ],
      },
    ],
  },
  {
    version: "2.8.0",
    date: "2026-11-17",
    changes: [
      {
        title: "Quotes: make any message a quote card",
        items: [
          "Right-click a message, then Apps > Make it a quote: the bot posts a card with the member's avatar fading into it, their words and \"- Name\" under them, and saves it in the server's numbered quote book.",
          "Buttons under every card: light or dark, avatar in colour or greyscale, bold, refresh, five fonts, six colour themes, Remove my quote, and To GIF, which makes the card again with an animated avatar moving.",
          "/quote random, get, search, list and top bring quotes back; /quote add saves something said in voice; /quote opt-out stops anyone quoting you.",
          "New Quotes page on the dashboard: turn quotes off, pick who may make, show and manage them, set a quote channel, a quote reaction (say 3 × 💬 makes a quote) and the look new cards start with, and search, fix or delete quotes.",
        ],
      },
    ],
  },
  {
    version: "2.7.0",
    date: "2026-11-16",
    changes: [
      {
        title: "Tickets: deleted when closed, or as channels of their own",
        items: [
          "Closed tickets are now deleted once their transcript is saved (5 seconds after closing), instead of piling up as archived threads. The transcript stays in the ticket log and on the Tickets page. If it can't be saved, the ticket is kept so nothing is lost.",
          "Each ticket panel picks where its tickets go: private threads in the panel's channel, or private channels of their own in a category (the panel channel's category, or one you pick), like most big ticket bots.",
          "Each panel also picks what happens on close: delete, or keep it for staff. Kept channels are hidden from the member and can move to a closed tickets category.",
          "Old closed tickets still sitting in Discord? The Tickets page shows how many and deletes them in one click.",
        ],
      },
      {
        title: "Transcript links with a proper preview",
        items: [
          "A ticket's transcript link posted in Discord (or Slack, X, Telegram…) now previews as that ticket instead of Discord's login page: its subject, who opened and closed it and when, the category, the close reason and how many messages. Never the messages themselves; reading those still needs a staff login.",
          "Only links from the ticket log or the Tickets page get the summary, since they carry a key. A link typed by hand only says it's a ticket transcript.",
          "The ticket log's closed-ticket entry now has a View transcript button instead of a text link.",
          "New switch on the Logging page: \"Attach the transcript file\". Turn it off to post closed tickets with just the button, without the .html file.",
        ],
      },
    ],
  },
  {
    version: "2.6.0",
    date: "2026-11-15",
    changes: [
      {
        title: "Color roles",
        items: [
          "Members pick a name colour with /color: by name, by number, at random or from a panel. The list shows as a picture with every name in its own colour (or as text, if you prefer).",
          "Add colours by hex or RGB code, as gradients, from roles you already have, or from ready-made packs. Rabble keeps the roles together and in order.",
          "New Color roles page on the dashboard, with a create-colors wizard: pick a colour with the eyedropper, paste many hex codes at once or build a gradient, preview it on Discord's dark and light themes, and check everything before any role is made.",
        ],
      },
    ],
  },
  {
    version: "2.5.0",
    date: "2026-11-14",
    changes: [
      {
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
        title: "Several ticket panels",
        items: [
          "A server can have up to 10 ticket panels, each in its own channel with its own look, ticket types and staff.",
          "Panels and ticket types take several staff roles, and can limit who may open a ticket to certain roles. Only that panel's staff handle its tickets.",
          "Add, edit, move and take down panels on the Tickets page, or with /tickets panel.",
        ],
      },
      {
        title: "Autoroles you can count on",
        items: [
          "New members get their autoroles before the welcome message, so a slow message can't hold them up.",
          "Members who accept the server rules after a bot restart still get their autoroles.",
          "New switch on the Roles & panels page: give autoroles right away when someone joins, before they accept the rules.",
          "The server checkup also checks the roles given to new bots.",
        ],
      },
      {
        title: "Small dashboard fixes",
        items: [
          "Role lists follow the order in your Server Settings everywhere, with bot roles in place and tagged (Bot).",
          "The menu on phones scrolls again.",
        ],
      },
    ],
  },
  {
    version: "2.4.0",
    date: "2026-11-13",
    changes: [
      {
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
        title: "Automod catches scams, emoji floods, walls of text and glitched text",
        items: [
          "New Scam links rule: fake Discord and Steam sites (like dlscord.gift), links whose text shows one website but open another, and \"free Nitro\" bait. It times out by default, since hacked accounts post these, and it's on in every preset.",
          "New rules for too many emoji (10 by default), too many lines (15) and glitched \"zalgo\" text. Normal accents and scripts like Hindi, Arabic and Thai are never caught.",
          "/settings automod limit now suggests the setting as you type, and covers the new emoji and line limits.",
        ],
      },
      {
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
        title: "Every page fits your screen",
        items: [
          "No text is cut off with \"…\" anywhere on the dashboard. On phones, the Cases table becomes easy-to-read cards and long lists rearrange to fit.",
          "Logs show long command options and links in full; anything too long for Discord comes as an attached file instead of being cut short.",
        ],
      },
    ],
  },
  {
    version: "2.3.0",
    date: "2026-11-12",
    changes: [
      {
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
        title: "Music player",
        items: [
          "/play plays songs, playlists and audio files in your voice channel: search by name, or paste a SoundCloud, Bandcamp, Spotify, Apple Music or Deezer link, or a link to any audio file or stream.",
          "/radio plays internet radio from about 50,000 stations, suggested as you type.",
          "/music controls the queue: skip, pause, loop, shuffle, volume, remove and move. The Now playing message has buttons for the common ones.",
          "Set a DJ role, the starting volume, the queue size and when the bot leaves on the new Music page or with /music settings.",
          "Only sources that allow it are played. Spotify, Apple Music and Deezer songs are matched to free copies on SoundCloud, and YouTube isn't supported because YouTube doesn't allow it.",
        ],
      },
    ],
  },
  {
    version: "2.2.0",
    date: "2026-11-10",
    changes: [
      {
        title: "Send test buttons",
        items: [
          "Check a message without waiting for the real thing: Send test on the Welcome & leave, Logging, Leveling, Birthdays and Starboard pages, and Test on each feed and scheduled message.",
          "Tests post where the real message goes, with you as the member, a small \"Test sent by\" line on top, and no pings.",
          "The Automod page has Try a message: type something and see which rules would catch it, without posting anything.",
          "In Discord, /test does the same: /test welcome, /test logs, /test level-up, /test automod and more.",
        ],
      },
      {
        title: "Welcome, leave and DM messages as embeds",
        items: [
          "The welcome message, the leave message and the welcome DM can each have an embed: a title, description, colour, big and small images (or the new member's avatar), footer and fields. Variables like {user} and {server} work in it.",
          "Build them on the Welcome & leave page with a live preview, or with /welcome embed. The colour defaults to your Branding colour.",
        ],
      },
    ],
  },
  {
    version: "2.1.0",
    date: "2026-11-09",
    changes: [
      {
        title: "Link previews for every page",
        items: [
          "Share a link to a guide page, a command's page, the status page or What's new, and the preview in Discord shows that page's own title and description instead of the home page's.",
          "Browser tabs are named after the page you're on, and search engines can find every guide page.",
        ],
      },
      {
        title: "Error codes",
        items: [
          "When something breaks, the error message now shows a short code (like E-7F3A9C). Give it to staff or support and they can find exactly what went wrong.",
        ],
      },
      {
        title: "Steadier when Discord is busy",
        items: [
          "Commands wait their turn when Discord is busy instead of failing, and Rabble stays inside Discord's limits on big servers.",
        ],
      },
      {
        title: "Dashboard: undo, server checkup and quick switches",
        items: [
          "Undo a settings change from the Activity page, and filter it by person or search it.",
          "The Overview has a Server checkup: missing permissions, roles above Rabble's, and deleted channels, each with a Fix link.",
          "Switch Automod, Leveling and Anti-nuke on or off right from the Overview.",
          "A Top commands card shows what your server uses most in the last 30 days.",
        ],
      },
      {
        title: "Weekly leaderboard, clickable commands and a better welcome",
        items: [
          "A weekly leaderboard post every Monday, with an optional role for the week's top member. Set it on the Leveling page.",
          "Commands in /guide and the setup message are clickable: tap one to start typing it.",
          "The setup message Rabble posts when it joins has a quick setup checklist, a guide button, and warns when its role is missing permissions.",
        ],
      },
      {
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
        title: "Tickets: claiming, auto-close, ratings and stats",
        items: [
          "Staff can claim a ticket with the 🙋 Claim button or /tickets claim, so everyone sees who is on it.",
          "Quiet tickets can close themselves: a warning first, then the close. Set it with /tickets auto-close.",
          "Members can rate the help from 1 to 5 stars by DM when their ticket closes (/tickets ratings).",
          "The Tickets page shows the last 30 days: tickets opened and closed, the average first reply time and the average rating.",
        ],
      },
      {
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
        title: "YouTube feeds, rebuilt",
        items: [
          "YouTube is one feed type with videos, Shorts and live switches.",
          "Feeds keep working when YouTube's own feed server fails, by reading the channel page instead.",
          "Channel links with /shorts, /videos, /streams or a share code are accepted.",
        ],
      },
    ],
  },
  {
    version: "2.0.0",
    date: "2026-11-08",
    changes: [
      {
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
        title: "Rabble is here",
        items: [
          "The bot is now Rabble, a public bot any server can add, with a new butterfly look and its home at rabble.cedartechsolutions.ca.",
          "When Rabble joins a server it posts a short setup message. Country roles are now opt-in, so new servers only get them if they want them.",
          "Per-server branding: give the bot its own nickname, avatar, banner and embed colour in your server.",
          "Feeds follow Twitch and Kick streams, YouTube Shorts and live streams, Bluesky, Mastodon and GitHub releases. Edit existing feeds on the dashboard, and ping @everyone if you like.",
          "Tickets are fully customizable: the panel's text, colour and buttons, and each ticket type. A ticket log keeps every ticket event, with the history on the dashboard.",
          "/rolepanel setup opens an editor that builds a role panel step by step, keeps your draft and adds many roles at once. Role panels and the country picker ask before changing roles.",
          "New commands: /serverinfo, /dashboard, /userinfo, /avatar, /roleinfo, /botinfo, /ping, /coinflip, /roll, /choose, /8ball, quick /embed post and edit, and /massrole to give or take a role from many members.",
          "The guide has a page for every command, with every subcommand and option explained.",
          "Moderator roles can never be handed out as autoroles or level rewards, and messages, settings and feeds are handled faster.",
        ],
      },
    ],
  },
  {
    version: "1.11.0",
    date: "2026-10-17",
    changes: [
      {
        title: "A home page, Terms and Privacy, and /guide",
        items: [
          "A public home page with Add to Discord, live bot numbers, every feature with its main commands, setup steps and a FAQ. Links to it show a proper preview card in Discord.",
          "Measured uptime for the last 30 days, daily uptime bars and the bot's ping, right on the home page.",
          "Terms of Service and Privacy Policy pages.",
          "/guide brings the dashboard's guide into Discord, page by page with buttons.",
          "The dashboard uses the full width of wide screens, and there's an optional Rumble style with chunky headings and comic shadows.",
        ],
      },
    ],
  },
  {
    version: "1.10.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Permissions and the Guide",
        items: [
          "The Permissions page has a Simple tab with ready-made setups (admins only, one staff team, moderators and helpers) and an Advanced tab for per-command rules: off, extra roles, blocked roles and channels.",
          "A setting decides whether Discord's own permissions count, or only the roles you pick.",
          "A Guide page explains every feature and command, with examples and setup steps, and every settings page has a How it works button.",
          "The dashboard got more colour and depth, a tidier role list and easier filters, and its setup card skips steps your server doesn't need.",
          "Logs post through a webhook in each log channel, so busy servers get their entries faster.",
        ],
      },
    ],
  },
  {
    version: "1.9.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Feeds, embeds, sticky messages and more",
        items: [
          "Follow YouTube channels, subreddits and RSS feeds in a channel with /feed or the Feeds page.",
          "Build embeds on the dashboard and post or edit them in any channel.",
          "Ticket types: several buttons on one ticket panel, each for its own kind of help.",
          "Server stats channels that show live counts like members, bots and boosts.",
          "/afk, sticky messages that stay at the bottom of a channel, keyword highlights by DM, weekly and monthly leaderboards, and media-only channels.",
          "Back up every setting as a file on the dashboard and restore it later, after a preview of what changes.",
        ],
      },
    ],
  },
  {
    version: "1.8.0",
    date: "2026-10-16",
    changes: [
      {
        title: "A redesigned dashboard and anti-nuke",
        items: [
          "The dashboard has grouped navigation with icons, Ctrl K search, a phone menu, and an Activity page listing every change made on it.",
          "Anti-nuke stops anyone who suddenly deletes channels or roles, bans or kicks many members, or spams webhooks, and tells the owner. Owner-only.",
          "/quarantine takes a member's roles away and gives them all back later.",
          "Members get their roles back when they leave and rejoin, and /temprole gives roles that are taken away again by themselves.",
          "Ban appeals: banned members can appeal on the dashboard, and staff accept or deny them there.",
        ],
      },
    ],
  },
  {
    version: "1.7.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Raid protection, voice channels, schedules and birthdays",
        items: [
          "/raid lockdown stops posting everywhere at once and puts every channel back exactly as it was. A join gate turns away very new accounts, and join alerts warn staff when many join at once.",
          "Join-to-create voice channels with /voice: members get a channel of their own that's deleted once empty, and can lock, unlock or claim it.",
          "Auto-responders reply when someone says a word or phrase.",
          "Scheduled and repeating messages with /schedule or the dashboard.",
          "Birthdays: members save theirs with /birthday and the bot wishes them a happy birthday, with a birthday role for the day.",
          "Leveling counts time in voice too, and boosters or chosen roles can earn extra XP.",
        ],
      },
    ],
  },
  {
    version: "1.6.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Tickets and leveling",
        items: [
          "Support tickets: members press Open a ticket on a panel and get a private thread with staff. Closed tickets keep a transcript, and the dashboard has a Tickets page.",
          "Leveling: members earn XP for chatting, level up and get reward roles, with /rank, /leaderboard and a Leveling page. Off until you switch it on.",
        ],
      },
    ],
  },
  {
    version: "1.5.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Custom commands, reminders, giveaways and the starboard",
        items: [
          "Custom commands: save an answer once with /tags and anyone can post it with /tag.",
          "/remind sends you a reminder when you ask for one.",
          "Giveaways with /giveaway: start, end early, reroll and cancel.",
          "The starboard reposts messages that get enough ⭐ reactions.",
          "The Members page shows anyone's history: cases, notes, roles and when they joined.",
        ],
      },
    ],
  },
  {
    version: "1.4.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Welcome messages, autoroles and role panels",
        items: [
          "/welcome sets welcome and leave messages, a welcome DM and autoroles for new members.",
          "/rolepanel posts a message with a button for each role, so members pick their own.",
          "On Community servers, Rabble points you to Discord's own Onboarding first, and its autoroles and panels are there for servers that don't use it.",
        ],
      },
    ],
  },
  {
    version: "1.3.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Automod",
        items: [
          "Automod catches banned words, invite links, links, mass mentions, spam, repeated messages and too many capitals.",
          "Each rule deletes, warns or times out, with exempt roles and channels. Moderators are always skipped. Set it up with /settings automod or the dashboard's Automod page.",
        ],
      },
    ],
  },
  {
    version: "1.2.0",
    date: "2026-10-16",
    changes: [
      {
        title: "The web dashboard",
        items: [
          "Log in with Discord and manage your server's settings and cases from the browser. Every change made there is posted in your logs.",
          "An Overview with member counts, case totals and a 30-day chart, a searchable Cases page with filters and CSV export, and light and dark themes.",
          "Dashboard roles let chosen staff see the overview and cases without Manage Server.",
        ],
      },
    ],
  },
  {
    version: "1.1.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Moderation, numbered cases and server logs",
        items: [
          "/ban (temporary too), /unban, /kick, /timeout, /warn, /softban, /note, /purge, /lock, /slowmode, /role and /nick, with a DM to the member.",
          "Every action is a numbered case. Look them up with /case and /modlogs. Bans and kicks done outside the bot become cases too.",
          "A server log for edited and deleted messages, joins, leaves, nickname and role changes, with switches for each event and channels to ignore.",
          "A mod role, so staff don't need Discord permissions to moderate.",
        ],
      },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-10-15",
    changes: [
      {
        title: "The first release: country roles",
        items: [
          "Members pick their country with /country or the Pick my country button, from continent lists or by typing it, and get its role. One country each; staff can change it with /country-staff.",
          "/country-help posts a guide for members, and a Translate this message button shows it in English, Spanish, German, French, Portuguese, Italian or Arabic.",
          "A logs channel records what members do with the bot, and deleted messages in full.",
          "The country channel stays tidy: other messages there are removed.",
        ],
      },
    ],
  },
];
