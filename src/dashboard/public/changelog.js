// The changelog, shown at /changelog: every Rabble release, newest first.
// English, like the guide.
//
// To add a release, put a new version at the top:
//   { version: "2.14.0", date: "YYYY-MM-DD", changes: [{ title: "Added", items: [text] }] }
// Group items under Added, Changed, Fixed and Security, in that order, and
// leave out any group with nothing in it. Raise the middle number for new
// features and the last one for fixes only, and set the same version in
// package.json (tests/changelog.test.js checks both).
//
// Style (Moe's rule): short and to the point, like the changelogs big
// companies publish. Never name other bots or competitors. Keep items general:
// one line per feature, and bug and security fixes only in broad terms
// ("Fixed an issue with role assignment", "Security improvements"), never
// what was wrong or how it could be misused. The same goes for update posts
// in Discord.

export const CHANGELOG = [
  {
    version: "2.27.1",
    date: "2026-12-04",
    changes: [
      {
        title: "Changed",
        items: ["Clearer promises on the home page, with a banner confirming we never sell your personal data."],
      },
    ],
  },
  {
    version: "2.27.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: ["Pro servers can use the AI ticket assistant more each month."],
      },
    ],
  },
  {
    version: "2.26.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Custom bots on Pro: run every feature under your own bot, with its own name, picture and profile everywhere in Discord. Your settings and data stay the same.",
          "If a custom bot stops, Rabble takes over again by itself while it's still in the server.",
        ],
      },
      {
        title: "Security",
        items: ["Custom bot tokens are checked with Discord and stored encrypted."],
      },
    ],
  },
  {
    version: "2.25.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Supporter badges on rank cards: Pro supporter for members who have Pro, and Early supporter for life for those who joined during the launch.",
          "Four Pro quote card themes: Gold, Aurora, Neon and Midnight.",
        ],
      },
    ],
  },
  {
    version: "2.24.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Pro servers can add their own footer text to the bot's embeds, next to their embed colour.",
          "Automatic settings backups on Pro: daily or weekly, the newest 10 kept, restored with one click.",
          "Pro servers' feeds are checked every 2 minutes, and scheduled messages can repeat every 15 or 30 minutes.",
          "A 3-hour repeat for scheduled messages.",
        ],
      },
      {
        title: "Changed",
        items: ["The Activity page keeps more history: free servers see the latest 500 changes, Pro servers up to 2,000."],
      },
    ],
  },
  {
    version: "2.23.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Gift Pro: buy a month or a year of Pro as a code for another server owner, who redeems it on the Pro page.",
          "Referrals: share your link, and get a free month for every new subscriber it brings.",
          "A free Pro program: non-profit, education, partner and community servers can ask for Pro on the Pro page.",
          "A supporter role in the Rabble support server for everyone with Pro, and an optional Pro supporter role in your own server for whoever gives it Pro.",
          "A launch offer for first-time subscribers, and an Early supporter badge for life.",
        ],
      },
    ],
  },
  {
    version: "2.22.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Card styles for the rank and welcome cards, with a live preview: Classic and Aurora for every server, and five more on Pro.",
          "Pro servers can upload their own background picture for the rank and welcome cards.",
          "A Pro look on the dashboard: a gold-violet badge and a butterfly on a Pro server's Overview, and two Pro styles (Regal and Aurora) in Appearance.",
        ],
      },
    ],
  },
  {
    version: "2.21.1",
    date: "2026-12-04",
    changes: [
      {
        title: "Changed",
        items: [
          "The Pro page is narrower and tidier on wide screens: your plan and your servers sit side by side, the Free vs Pro table is split into two columns, and the billing questions are in two columns.",
        ],
      },
    ],
  },
  {
    version: "2.21.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "A clearer Pro page: monthly and yearly prices, your plan with its renewal date, how many Pro servers you use, a full Free vs Pro table and answers about billing.",
          "A Free and Pro section on the home page, with Pricing in the top bar and footer.",
          "Every server shows its plan (Free, Pro or Trial) in the server list, the sidebar and the Overview, and limited lists show the free and Pro limits.",
        ],
      },
    ],
  },
  {
    version: "2.20.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Changed",
        items: [
          "Pro limits are now about double the free ones. Servers already past them keep everything they have.",
          "The free Pro trial now lasts 7 days.",
        ],
      },
    ],
  },
  {
    version: "2.19.1",
    date: "2026-12-04",
    changes: [{ title: "Fixed", items: ["Fixed an issue that could stop some people from subscribing to Pro by card."] }],
  },
  {
    version: "2.19.0",
    date: "2026-12-04",
    changes: [{ title: "Added", items: ["Pro can be paid yearly by card, as well as monthly."] }],
  },
  {
    version: "2.18.1",
    date: "2026-12-04",
    changes: [
      {
        title: "Changed",
        items: [
          "Paying for Pro by card supports Stripe as the merchant of record, which handles sales tax, VAT and GST and sends receipts.",
          "Renewals, failed payments, refunds and disputes are now followed, so Pro stays in step with each subscription.",
        ],
      },
    ],
  },
  {
    version: "2.18.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Rabble Pro can be bought in Discord or with a card on the dashboard. Each subscription covers 3 servers.",
          "A Rabble Pro page in the account menu: see your subscriptions, pick which servers get Pro, and manage billing or cancel.",
          "Get Pro on the Overview's plan card, and the plan card says when Pro comes from your own subscription.",
        ],
      },
    ],
  },
  {
    version: "2.17.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Free and Pro plans. Free keeps every feature, with no ads, and safety tools work the same on both plans. Pro raises how much of each thing a server can keep.",
          "A plan card on the Overview, a Pro badge next to the server name, and a Free and Pro page in the Guide listing every limit.",
          "Server owners can try Pro free for 14 days, once per server.",
          "A 90-day leaderboard period on Pro.",
        ],
      },
      {
        title: "Changed",
        items: [
          "New limits per server on the free plan, shown next to each list on the dashboard with a note when Pro allows more.",
          "Servers that already have more than their plan allows keep everything, and it all keeps working. They just can't add more until they're under the limit.",
        ],
      },
    ],
  },
  {
    version: "2.16.0",
    date: "2026-12-03",
    changes: [
      {
        title: "Added",
        items: [
          "Permission warnings on every dashboard page and on save when a feature is missing a Discord permission.",
          "/checkup lists what Rabble can't do in your server and why.",
          "Setup commands warn privately when a change needs a permission Rabble doesn't have.",
          "Features that have to skip something for a missing permission now warn staff in the logs channel.",
        ],
      },
    ],
  },
  {
    version: "2.15.0",
    date: "2026-12-03",
    changes: [
      {
        title: "Changed",
        items: [
          "Refreshed home page: simpler layout, a livelier background and gentle animations.",
          "Every permission the bot asks for is now explained under Questions on the home page.",
        ],
      },
    ],
  },
  {
    version: "2.14.1",
    date: "2026-12-03",
    changes: [
      {
        title: "Changed",
        items: ["Smaller, simpler Appearance menu that fits on one screen and closes when you click outside it."],
      },
    ],
  },
  {
    version: "2.14.0",
    date: "2026-12-03",
    changes: [
      {
        title: "Changed",
        items: [
          "Tidier dashboard sidebar: clearer groups that fold away.",
          "Busy pages open on Basic settings, with everything else one click away under Advanced.",
          "Tickets page split into Tickets and Setup.",
        ],
      },
    ],
  },
  {
    version: "2.13.0",
    date: "2026-12-03",
    changes: [
      {
        title: "Added",
        items: [
          "Form feeds: post Google Form responses in a channel.",
          "Message logs show images, GIFs and stickers from deleted and edited messages.",
          "/help command.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Feeds, form feeds and bump reminders can ping several roles.",
          "Log, warning and ignore settings moved from /settings to the dashboard.",
          "Dashboard error messages follow your language.",
          "Faster home page.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed text being cut off in some menus on phones."],
      },
    ],
  },
  {
    version: "2.12.0",
    date: "2026-12-02",
    changes: [
      {
        title: "Added",
        items: [
          "Save message app, giveaway drops and /firstmessage.",
          "/massban, /nuke and a type filter for /modlogs.",
          "Member time zones with /time, and reminders at a set time.",
          "Picture cards for /rank and welcome messages.",
          "Staff statistics page.",
          "A new loading animation and a few hidden surprises.",
        ],
      },
      {
        title: "Changed",
        items: ["The AI assistant is marked Coming soon and turned off for now."],
      },
      {
        title: "Fixed",
        items: ["Fixed issues with role assignment, raid protection and case management."],
      },
      {
        title: "Security",
        items: ["Security and reliability improvements, including nightly data backups."],
      },
    ],
  },
  {
    version: "2.11.0",
    date: "2026-12-01",
    changes: [
      {
        title: "Added",
        items: [
          "/purge subcommands for each kind of message.",
          "Timed /lock and /slowmode, and /modstats.",
          "Message link previews, the Add emoji app and /emoji add.",
          "Repeating reminders, /tickets rename and /tickets close-request.",
          "Accept and Deny buttons on ban appeals in Discord.",
          "Full member list with filters and sorting on the Members page.",
          "AI assistant answers for members in tickets, with a hand-off to staff.",
          "Pinned pages, recent pages in search and keyboard shortcuts on the dashboard.",
          "New Appearance options: styles, accent colour, font and text size.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Raid protection page rebuilt, with more options and a history.",
          "Music links play the exact recording linked.",
          "Overview cases open in a case window.",
          "Cleaner Overview, Anti-nuke, Country and Tickets pages.",
        ],
      },
    ],
  },
  {
    version: "2.10.0",
    date: "2026-11-26",
    changes: [
      {
        title: "Added",
        items: ["Customization for the AI assistant: personality, replies, rules and per-panel settings."],
      },
    ],
  },
  {
    version: "2.9.1",
    date: "2026-11-25",
    changes: [
      {
        title: "Fixed",
        items: ["Fixed an issue with giveaways."],
      },
    ],
  },
  {
    version: "2.9.0",
    date: "2026-11-18",
    changes: [
      {
        title: "Added",
        items: ["AI ticket assistant for staff: knowledge base, triage, summaries and suggested replies."],
      },
    ],
  },
  {
    version: "2.8.0",
    date: "2026-11-17",
    changes: [
      {
        title: "Added",
        items: ["Quotes: turn messages into quote cards, with /quote and a dashboard page."],
      },
    ],
  },
  {
    version: "2.7.0",
    date: "2026-11-16",
    changes: [
      {
        title: "Added",
        items: [
          "Tickets as private threads or as channels in a category, per panel.",
          "Link previews for ticket transcripts, and a View transcript button.",
        ],
      },
      {
        title: "Changed",
        items: ["Closed tickets are deleted once their transcript is saved."],
      },
    ],
  },
  {
    version: "2.6.0",
    date: "2026-11-15",
    changes: [
      {
        title: "Added",
        items: ["Color roles: /color, a colour list picture and a dashboard page with a create wizard."],
      },
    ],
  },
  {
    version: "2.5.0",
    date: "2026-11-14",
    changes: [
      {
        title: "Added",
        items: [
          "Up to 10 ticket panels, with several staff roles and who-can-open roles.",
          "Option to give autoroles right away on join.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Automatic punishments for warnings apply to every warning, in one place.",
          "Role lists follow your server's role order.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed issues with autoroles and the phone menu."],
      },
    ],
  },
  {
    version: "2.4.0",
    date: "2026-11-13",
    changes: [
      {
        title: "Added",
        items: [
          "21 new server log events, with who did it and more log options.",
          "New automod rules: scam links, emoji, line count and glitched text.",
          "Channel automation: auto-publish, auto-threads, auto-delete, auto-slowmode, auto-reactions, counting and bump reminders.",
          "Reminder snooze, Remind me app, member milestones, invite tracking, /dehoist, bot autoroles, giveaway requirements, /timestamp and /mydata.",
          "Ticket transcripts as web pages.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Music finds many more songs.",
          "Shorter, clearer log entries.",
          "Pages fit phones, tablets and wide screens better.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed issues with music playback and long log entries."],
      },
    ],
  },
  {
    version: "2.3.0",
    date: "2026-11-12",
    changes: [
      {
        title: "Added",
        items: [
          "Music player: /play, /radio and /music.",
          "Music search, queue tools, DJ controls, audio effects, lyrics and playlists.",
        ],
      },
    ],
  },
  {
    version: "2.2.0",
    date: "2026-11-10",
    changes: [
      {
        title: "Added",
        items: [
          "Send test buttons and /test for event messages.",
          "Embeds for welcome, leave and welcome DM messages.",
        ],
      },
    ],
  },
  {
    version: "2.1.0",
    date: "2026-11-09",
    changes: [
      {
        title: "Added",
        items: [
          "Status page.",
          "Public guide.",
          "Ticket claiming, auto-close, ratings and stats.",
          "Report message app, right-click moderation apps, warning thresholds and reason suggestions.",
          "Weekly leaderboard post.",
          "Undo, server checkup and quick switches on the dashboard.",
          "Error codes for easier support.",
        ],
      },
      {
        title: "Changed",
        items: [
          "YouTube is one feed type for videos, Shorts and live streams.",
          "Each page has its own link preview.",
          "Faster page loads.",
        ],
      },
      {
        title: "Fixed",
        items: ["Improved reliability when Discord is busy."],
      },
    ],
  },
  {
    version: "2.0.0",
    date: "2026-11-08",
    changes: [
      {
        title: "Added",
        items: [
          "Rabble is now a public bot any server can add.",
          "Per-server branding: nickname, avatar, banner and embed colour.",
          "Twitch, Kick, Bluesky, Mastodon and GitHub release feeds.",
          "Role panel editor, and confirmations before roles change.",
          "Customizable ticket panels and a ticket log.",
          "/serverinfo, /dashboard, /userinfo, /avatar, /roleinfo, /botinfo, /ping, fun commands, /embed and /massrole.",
          "A guide page for every command.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Dashboard overhaul: automod presets, leveling curves, per-event log channels, ticket and role panel editors, and shared message variables.",
          "Country roles are optional for new servers.",
          "Faster message handling.",
        ],
      },
      {
        title: "Security",
        items: ["Security improvements."],
      },
    ],
  },
  {
    version: "1.11.0",
    date: "2026-10-17",
    changes: [
      {
        title: "Added",
        items: [
          "Public home page with live stats and uptime.",
          "Terms of Service and Privacy Policy.",
          "/guide command.",
          "Optional Rumble dashboard style.",
        ],
      },
      {
        title: "Changed",
        items: ["The dashboard uses the full width of wide screens."],
      },
    ],
  },
  {
    version: "1.10.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: [
          "Permissions page with Simple and Advanced setups.",
          "Guide page on the dashboard.",
        ],
      },
      {
        title: "Changed",
        items: ["Refreshed dashboard design and faster log posting."],
      },
    ],
  },
  {
    version: "1.9.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: [
          "YouTube, Reddit and RSS feeds.",
          "Embed builder.",
          "Ticket types.",
          "Server stats channels, /afk, sticky messages, keyword highlights and media-only channels.",
          "Weekly and monthly leaderboards.",
          "Settings backup and restore.",
        ],
      },
    ],
  },
  {
    version: "1.8.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: [
          "Anti-nuke.",
          "/quarantine and /temprole.",
          "Roles restored when members rejoin.",
          "Ban appeals.",
          "Dashboard Activity page and search.",
        ],
      },
      {
        title: "Changed",
        items: ["Redesigned dashboard navigation."],
      },
    ],
  },
  {
    version: "1.7.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: [
          "Raid protection: lockdown, join gate and join alerts.",
          "Join-to-create voice channels.",
          "Auto-responders.",
          "Scheduled messages.",
          "Birthdays.",
          "Voice XP and XP boosts.",
        ],
      },
    ],
  },
  {
    version: "1.6.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: ["Support tickets with transcripts.", "Leveling with reward roles."],
      },
    ],
  },
  {
    version: "1.5.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: ["Custom commands.", "Reminders.", "Giveaways.", "Starboard.", "Member history on the dashboard."],
      },
    ],
  },
  {
    version: "1.4.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: ["Welcome and leave messages.", "Autoroles.", "Button role panels."],
      },
    ],
  },
  {
    version: "1.3.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: ["Automod."],
      },
    ],
  },
  {
    version: "1.2.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: ["Web dashboard with Discord login, overview, cases and themes."],
      },
    ],
  },
  {
    version: "1.1.0",
    date: "2026-10-16",
    changes: [
      {
        title: "Added",
        items: ["Moderation commands.", "Numbered cases.", "Server logs.", "Mod role."],
      },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-10-15",
    changes: [
      {
        title: "Added",
        items: ["Country roles with a member picker.", "Guide in 7 languages.", "Logs channel."],
      },
    ],
  },
];
