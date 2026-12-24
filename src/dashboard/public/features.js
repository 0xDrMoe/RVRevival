// The feature pages: /features and /features/<slug>, one page per thing people
// look for a Discord bot to do. Each says what Rabble does for it in plain
// words, how to set it up, and links to the Guide topics with the details.
//
// English, like the Guide. Runs in the browser and in Node: the app draws the
// pages from it (app.js), the server writes the same words into the HTML it
// sends (prerender.js) and names each page for search results (pageMeta.js).
//
// Each page:
//   slug         the address: /features/<slug>
//   icon, tone   the card's icon (ui.js) and colour
//   name         short name, for cards and links
//   title        the page's heading and search result title
//   description  one or two sentences, at most 160 characters
//   intro        what it is, in a sentence or two
//   points       [[title, text]]: what you get
//   steps        how to set it up
//   faq          [[question, answer]]
//   guide        [[topic id, title]]: Guide topics with the details (tests
//                check each is a real topic with that title)
//
// Never name other bots here. Keep every claim true to what the bot does
// today: tests/featurePages.test.js checks the shape, not the facts.

export const FEATURE_PAGES = [
  {
    slug: "moderation",
    icon: "gavel",
    tone: "red",
    name: "Moderation",
    title: "Discord moderation bot with cases",
    description: "Warn, time out, kick and ban from Discord or the dashboard. Every action is a numbered case with a reason, and warnings can escalate on their own.",
    intro: "Rabble gives your moderators the commands they use every day and keeps a record of all of it, so the team always knows what happened to a member and why.",
    points: [
      ["Warn, time out, kick, ban", "Slash commands and right-click apps, each with a reason. The member gets a DM saying what happened, when you want them to."],
      ["A numbered case for every action", "Cases are per server and never reused. Search them by member or moderator on the dashboard, open one to see the details, and export them."],
      ["Warnings that add up", "Set steps like a timeout at three warnings and a ban at five. They count warnings from moderators and from automod alike."],
      ["Member history at a glance", "The Members page shows each person's cases, joins and leaves, including people who already left the server."],
      ["Ban appeals", "Optional: banned members ask to come back through a form on the dashboard, and staff decide there."],
    ],
    steps: ["Add Rabble to your server and open the dashboard.", "Pick your moderator roles and a mod-log channel on the Moderation page.", "Use `/warn`, `/timeout`, `/kick` and `/ban`, or right-click a member and choose Apps."],
    faq: [
      ["Can moderators use it without Discord's ban permission?", "Yes. You choose which roles count as moderators, and the Permissions page controls who can run each command."],
      ["Is anything deleted when a member leaves?", "No. Their cases stay, so the history is there if they come back."],
    ],
    guide: [
      ["moderation", "Moderation commands"],
      ["warnsteps", "Automatic punishments for warnings"],
      ["cases", "Cases and member history"],
      ["appeals", "Ban appeals"],
    ],
  },
  {
    slug: "automod",
    icon: "shield",
    tone: "amber",
    name: "Automod",
    title: "Discord automod bot for spam, links and banned words",
    description: "Automod that checks every new and edited message for spam, invites, links, caps and banned words, with presets to start from and a test box.",
    intro: "Automod reads every new and edited message and acts on the first rule it breaks, so obvious problems are gone before a moderator has to look.",
    points: [
      ["Start from a preset", "Simple mode has ready-made levels. Switch to Advanced to tune each rule, its limit and what happens."],
      ["Rules for the usual trouble", "Spam and repeated messages, invite links, other links, too many capitals or mentions, and your own list of banned words."],
      ["Choose the response", "Delete, warn, time out, or only log it while you watch how a rule behaves. Warnings feed the same escalation steps as a moderator's."],
      ["Exceptions that make sense", "Skip roles and channels you trust, and allow the links you want."],
      ["Try before you trust", "Type a message into the test box, or run `/test automod`, to see which rule would catch it."],
    ],
    steps: ["Open the Automod page on the dashboard.", "Pick a preset, or switch to Advanced and set each rule.", "Add the roles and channels automod should leave alone, then save."],
    faq: [
      ["Does it work alongside Discord's own AutoMod?", "Yes. Discord's AutoMod blocks a message before it is posted; Rabble acts after and can warn, time out and keep a case."],
      ["Will it punish my staff?", "No. The moderator role and anyone with Manage Messages are never checked, and you can add other roles and channels to skip."],
    ],
    guide: [
      ["automod", "Automod"],
      ["warnsteps", "Automatic punishments for warnings"],
      ["mediaonly", "Media-only channels"],
    ],
  },
  {
    slug: "tickets",
    icon: "ticket",
    tone: "cyan",
    name: "Tickets",
    title: "Discord ticket bot with forms and transcripts",
    description: "Members press a button and get a private ticket with your staff. Ticket types, forms, staff roles per type, transcripts and staff statistics.",
    intro: "A ticket panel gives members a private place to ask for help, report someone or apply for something, and gives staff the context up front.",
    points: [
      ["Panels with ticket types", "Several panels per server, each with its own types shown as buttons or one dropdown. Every type can have its own staff roles and who may open it."],
      ["Forms before the ticket opens", "Up to five questions per type: one line, a paragraph, or a pick-one list. The answers are the ticket's first message."],
      ["Threads or channels", "Open tickets as private threads, or as channels in a category you choose, per panel."],
      ["Transcripts", "When a ticket closes, the conversation is kept as a transcript page your staff can open from the ticket log."],
      ["Know how support is going", "Members can rate a closed ticket, and the Staff statistics page shows who claimed and closed what."],
    ],
    steps: ["Open the Tickets page and start the panel setup.", "Add your ticket types and the questions each one asks.", "Post the panel in a channel. Members press the button to open a ticket."],
    faq: [
      ["Can different teams handle different tickets?", "Yes. Each ticket type can bring in its own staff roles, so billing questions and player reports reach the right people."],
      ["What happens to a ticket when it is closed?", "Its transcript is saved and the thread or channel is removed, so closed tickets don't pile up."],
    ],
    guide: [
      ["tickets", "Support tickets"],
      ["staffstats", "Staff statistics"],
    ],
  },
  {
    slug: "leveling",
    icon: "trophy",
    tone: "green",
    name: "Leveling",
    title: "Discord leveling bot with role rewards",
    description: "XP for chatting and voice, level-up messages, reward roles, rank cards and weekly, monthly and all-time leaderboards. Off until you turn it on.",
    intro: "Leveling rewards the members who take part. They earn XP for chatting, and for time in voice if you want, and unlock roles as they level up.",
    points: [
      ["XP your way", "Set how much XP a message earns, turn voice XP on or off, give boosts to roles, and leave channels or roles out."],
      ["Reward roles", "Give a role at the levels you choose, and decide whether earlier rewards stay or are replaced."],
      ["Rank cards and leaderboards", "`/rank` shows a member's card. `/leaderboard` and the dashboard show the week, the month and all time."],
      ["Your own curve", "Use the standard curve or write your own formula, with a graph that shows how long each level takes."],
      ["Level-up messages", "Post them in the chat, in one channel, by DM or nowhere, with your own wording."],
    ],
    steps: ["Open the Leveling page and switch it on.", "Choose where level-up messages go and add reward roles.", "Members start earning XP right away. Check `/leaderboard` after a day."],
    faq: [
      ["Can members farm XP by spamming?", "No. By default a member earns XP at most once a minute, however many messages they send."],
      ["Can I fix someone's level?", "Yes. Admins can move a member to a level or clear their XP, for mistakes or cheating."],
    ],
    guide: [
      ["levels", "Leveling"],
    ],
  },
  {
    slug: "welcome",
    icon: "users",
    tone: "pink",
    name: "Welcome and autoroles",
    title: "Discord welcome bot with autoroles",
    description: "Welcome messages in a channel or by DM, leave messages, starter roles for new members, and roles given back when someone rejoins.",
    intro: "Greet new members the way your server talks, give them their first roles, and say goodbye when someone leaves.",
    points: [
      ["Welcome and leave messages", "Plain text or an embed, in the channel you pick, plus an optional DM to the new member. Variables like `{user}` and `{server}` fill themselves in."],
      ["Starter roles", "Roles every new member gets, after they pass Discord's rules screen if your server has one."],
      ["Roles that come back", "When a member rejoins, Rabble can return the roles they had."],
      ["Member milestones", "Celebrate every 100th or 1,000th member with a message of its own."],
      ["Boost thank-you", "Thank members in your own words, in the channel you pick, when they start boosting the server."],
      ["Send a test", "A button on the page posts a labelled sample, so you see the real thing without asking a friend to rejoin."],
    ],
    steps: ["Open the Welcome page and pick the welcome channel.", "Write your message, or start from the default.", "Add starter roles on the Roles & panels page, then press Send a test."],
    faq: [
      ["My server uses Discord's Onboarding. Do I still need this?", "Use Onboarding for the questions and roles it covers; it is built into Discord. Rabble's welcome messages and starter roles work alongside it."],
      ["Can I see who invited each member?", "Yes, with invite tracking switched on. The Welcome page lists your top inviters."],
    ],
    guide: [
      ["welcome", "Welcome and leave messages"],
      ["roles", "Roles & panels"],
      ["invites", "Invite tracking"],
      ["variables", "Message variables"],
    ],
  },
  {
    slug: "logging",
    icon: "list",
    tone: "blue",
    name: "Server logs",
    title: "Discord logging bot for messages, members and staff actions",
    description: "Logs for edited and deleted messages, joins and leaves, role and channel changes, voice activity and every command, each in the channel you choose.",
    intro: "Server logs answer the question every team asks sooner or later: what happened, and who did it.",
    points: [
      ["Messages", "Edits and deletions with the text before and after, including pictures that were deleted."],
      ["Members", "Joins with the invite used, leaves, bans, role and nickname changes, and timeouts, with who did it."],
      ["The server itself", "Channel, role, emoji and server setting changes, and voice joins, moves and leaves."],
      ["A channel per kind", "Send each kind of log to its own channel, or everything to one. Leave out the roles and channels you don't want logged."],
      ["Dashboard changes too", "Every setting changed on the dashboard is logged with who changed it and what it was before."],
    ],
    steps: ["Make staff-only channels for your logs.", "Open the Logging page and pick a channel for each group of events.", "Switch off the events you don't need, then save."],
    faq: [
      ["Who can see the logs?", "Whoever can see the channels you choose. Keep them staff-only: they hold what members wrote, deleted messages included."],
      ["How long are deleted messages kept?", "Only long enough to log them: at most 7 days, and you can turn this off."],
    ],
    guide: [
      ["logs", "Log channels"],
    ],
  },
  {
    slug: "role-panels",
    icon: "tag",
    tone: "purple",
    name: "Role panels",
    title: "Discord role bot with button role panels and colour roles",
    description: "Let members pick their own roles with buttons: role panels built on the dashboard, name colours from your list, and temporary roles.",
    intro: "Role panels let members choose roles for themselves, so staff don't hand them out one by one.",
    points: [
      ["Buttons, not reactions", "A panel is a message with a button per role. One press gives the role, another takes it away, with a confirmation so a stray click does nothing."],
      ["Built on the dashboard", "Write the message, add the roles, give each button an emoji and a label, and post it, with a preview as you go."],
      ["Colour roles", "Members pick a colour for their name from your list, and a picture shows every colour on offer."],
      ["Temporary and mass roles", "Give a role that removes itself after a set time, or give one to everyone who has another."],
      ["Country roles", "Optional: members choose their country or region and get the matching role."],
    ],
    steps: ["Open Roles & panels on the dashboard and start a new panel.", "Add the roles members may pick and write the message.", "Post it in a channel. Members press a button to get the role."],
    faq: [
      ["Should I use this or Discord's Onboarding?", "If your server is a Community server, Onboarding is built in and worth using for the roles new members choose. Panels are for everything else, and for servers without it."],
      ["Can a panel allow only one role at a time?", "Yes. A one-role panel swaps the old role for the new one, which suits regions or a main platform."],
    ],
    guide: [
      ["roles", "Roles & panels"],
      ["rolepicks", "Role pick confirmations"],
      ["colors", "Color roles"],
      ["temproles", "Temporary roles and quarantine"],
      ["massrole", "Mass roles"],
    ],
  },
  {
    slug: "raid-protection",
    icon: "shieldCheck",
    tone: "purple",
    name: "Raid and anti-nuke",
    title: "Discord anti-raid and anti-nuke bot",
    description: "Spots join spikes and brand-new accounts, locks the server down in one step, and stops staff accounts or bots from mass-deleting channels and roles.",
    intro: "Two protections for the days things go wrong: one for waves of unwanted joins, one for a staff account or bot that turns on the server.",
    points: [
      ["Join gate", "Hold back accounts that are brand new or have no avatar. They are told why, and a case is recorded."],
      ["Raid detection", "Rabble watches how fast people join and can start a lockdown by itself when a spike begins."],
      ["Lockdown in one step", "Lock every channel from Discord or the dashboard, and lift it the same way. Invites can be paused meanwhile."],
      ["Anti-nuke limits", "Anyone who deletes too many channels or roles, or bans or kicks too many members, within a minute is quarantined at once. Bots are kicked."],
      ["Works with Discord's safety tools", "The page checks your server's own Safety Setup and tells you what is worth switching on."],
    ],
    steps: ["Open Raid protection and set the join gate.", "Decide whether lockdowns may start automatically.", "Open Anti-nuke, set the limits and list the people you trust."],
    faq: [
      ["Who can change the anti-nuke settings?", "Only the server owner, so a compromised admin account can't switch it off."],
      ["Does a lockdown remove anyone?", "No. It stops people posting until you lift it."],
    ],
    guide: [
      ["raid", "Raid protection"],
      ["antinuke", "Anti-nuke"],
    ],
  },
  {
    slug: "giveaways",
    icon: "gift",
    tone: "amber",
    name: "Giveaways and polls",
    title: "Discord giveaway bot with polls and a starboard",
    description: "Giveaways with an Enter button and random winners, polls with live results, and a starboard for your server's best posts.",
    intro: "Three ways to get a server talking: give something away, ask a question, and show off the posts people liked most.",
    points: [
      ["Giveaways", "Post one with a prize, a duration and a number of winners. Members press Enter, and Rabble picks at random and pings the winners."],
      ["Fair entries", "Require a role to enter, and reroll if a winner doesn't answer."],
      ["Polls", "One button per answer, results that update as people vote, and a closing time. Votes can be anonymous."],
      ["Starboard", "When a message collects enough stars, it is reposted in your starboard channel with a link back."],
    ],
    steps: ["Run `/giveaway start` with the prize, how long and how many winners.", "Members press Enter under the message.", "When time is up, Rabble announces the winners. Use `/giveaway reroll` if needed."],
    faq: [
      ["Can I end a giveaway early?", "Yes, with `/giveaway end`. Deleting the giveaway message cancels it."],
      ["Do polls use Discord's own polls?", "They are separate: button polls with options Discord's polls don't have, like hidden results until the end."],
    ],
    guide: [
      ["giveaways", "Giveaways"],
      ["polls", "Polls"],
      ["starboard", "Starboard"],
    ],
  },
  {
    slug: "custom-commands",
    icon: "tag",
    tone: "blue",
    name: "Custom commands",
    title: "Discord custom commands and auto-responder bot",
    description: "Save answers once and post them with a command, or let the bot reply when someone asks a common question. Templates and variables included.",
    intro: "Stop typing the same answer. Save it once, and anyone can post it, or let Rabble answer by itself.",
    points: [
      ["Custom commands", "Saved answers with a name: the download link, how to report a bug, the rules for an event."],
      ["Auto-responders", "Rabble replies when a message matches a trigger, like “how do I download”. Match anywhere, whole words, the whole message or the start."],
      ["Templates", "Start from ready-made examples and change the words."],
      ["Variables", "`{user}`, `{server}`, `{channel}` and more fill themselves in, and mean the same thing in every message box."],
    ],
    steps: ["Open Custom commands on the dashboard, or run `/tags add`.", "Write the answer and give it a name.", "Post it with `/tag`, or add a trigger so Rabble answers on its own."],
    faq: [
      ["Who can create custom commands?", "Staff, by default. Anyone can post a saved answer."],
      ["Will auto-responders flood the chat?", "No. Each one answers at most once every 30 seconds per channel, never answers bots, and can be limited to one channel."],
    ],
    guide: [
      ["tags", "Custom commands"],
      ["responders", "Auto-responders"],
      ["variables", "Message variables"],
    ],
  },
  {
    slug: "feeds",
    icon: "bell",
    tone: "cyan",
    name: "Feeds and notifications",
    title: "Discord notification bot for YouTube, Twitch, Reddit and RSS",
    description: "Post new YouTube videos, Twitch and Kick streams, Bluesky and Mastodon posts, subreddit posts, GitHub releases and RSS articles in your channels.",
    intro: "Feeds bring what happens elsewhere into your server, in the channel where it belongs, with the roles you want pinged.",
    points: [
      ["Video and streams", "New YouTube videos, Shorts and live streams, and Twitch and Kick channels going live."],
      ["Social and news", "Bluesky and Mastodon posts, subreddit posts, GitHub releases, and any blog or news site with an RSS feed."],
      ["Your message, your pings", "Write the announcement for each feed and choose up to ten roles to mention."],
      ["Form responses", "Post every Google Form response in a channel: staff applications, reports or sign-ups."],
    ],
    steps: ["Open the Feeds page and add a feed with its address.", "Pick the channel and the roles to ping.", "Rabble posts the next new item. Use the test button to see how it looks."],
    faq: [
      ["How fast are new videos and streams posted?", "Streams going live are checked every 2 to 3 minutes, and most other feeds every 10."],
      ["How many feeds can a server have?", "The free plan has a limit per server, and Pro raises it. The Guide lists the numbers."],
    ],
    guide: [
      ["feeds", "Feeds"],
      ["forms", "Form feeds (Google Forms)"],
    ],
  },
  {
    slug: "music",
    icon: "volume",
    tone: "green",
    name: "Music",
    title: "Discord music bot with queue, playlists and radio",
    description: "Play songs, playlists and internet radio in voice, with search, a shared queue, DJ controls, effects, lyrics and saved playlists.",
    intro: "Music for a voice channel, with a queue everyone shares and controls the server decides who may use.",
    points: [
      ["Search and play", "`/play` a song or a link, or `/search` and pick from the results. Whole playlists and internet radio stations work too."],
      ["A shared queue", "See what's next, move, remove and shuffle tracks, loop a song or the queue, and vote to skip."],
      ["DJ controls", "Limit who can skip, stop and change the volume to a DJ role, or leave it open."],
      ["Effects and lyrics", "Bass boost, nightcore and other effects, and lyrics for the current song."],
      ["Saved playlists", "Members keep their own playlists and queue them again any time."],
    ],
    steps: ["Join a voice channel.", "Run `/play` with a song name or a link.", "Use `/queue` to see what's next and `/music` for the controls."],
    faq: [
      ["Does it play from YouTube?", "No. Rabble plays from open music libraries and internet radio. Links from other services are matched to the same recording where one is available."],
      ["Can it stay in the voice channel?", "Yes, with 24/7 mode switched on."],
    ],
    guide: [
      ["music", "Music"],
      ["voice", "Join-to-create voice"],
    ],
  },
];

const BY_SLUG = new Map(FEATURE_PAGES.map((page) => [page.slug, page]));

// The page for a slug, or undefined.
export const featurePage = (slug) => BY_SLUG.get(slug);

export const featurePath = (page) => `/features/${page.slug}`;
