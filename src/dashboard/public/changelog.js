// The changelog, shown at /changelog: every Rabble release, newest first.
// English, like the guide.
//
// To add a release, put a new version at the top:
//   { version: "3.1.0", date: "YYYY-MM-DD", changes: [{ title: "Added", items: [text] }] }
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
    version: "3.72.0",
    date: "2026-12-26",
    changes: [
      {
        title: "Changed",
        items: [
          "**Pro page**: a new look that matches the home page. Free, Pro and Custom branding sit side by side, with one switch for paying by the month, by the year or once.",
          "**Pro page**: a new **What Pro adds** section shows the extras that come with Pro at a glance.",
          "**Compared to other bots**: the table now covers more bots and more features.",
          "**Your Pro and billing**: a plan that covers more servers than new plans do now says it keeps them from your original plan.",
        ],
      },
    ],
  },
  {
    version: "3.71.0",
    date: "2026-12-26",
    changes: [
      {
        title: "Changed",
        items: [
          "**Pro page**: rebuilt into three tabs that always sit in the same order: Plans, Compare and Questions. It is the same page whether you are signed in or not.",
          "**Your Pro and billing**: everything that is yours moved to its own page in the dashboard, opened from the account menu: your plan and billing, the servers your Pro covers, gifts, your invite link and the free Pro request.",
          "Cards on both pages now line up. Cards that sit side by side are the same height, the plan cards keep their prices, lists and buttons level with each other, and forms use the full width of their card.",
        ],
      },
    ],
  },
  {
    version: "3.70.0",
    date: "2026-12-26",
    changes: [
      {
        title: "Added",
        items: [
          "**Live cards**: Twitch, Kick and YouTube live alerts now come with a card showing the stream's title, game, viewers and picture, with a Watch button.",
          "The card follows the stream while it's on, and when the stream ends it says so and how long it lasted.",
        ],
      },
    ],
  },
  {
    version: "3.69.0",
    date: "2026-12-26",
    changes: [
      {
        title: "Changed",
        items: ["**YouTube and Twitch alerts**: how many feeds a server can follow was adjusted on the Free and Pro plans, to better fit Rabble's promise that the basics stay free."],
      },
    ],
  },
  {
    version: "3.68.1",
    date: "2026-12-25",
    changes: [
      {
        title: "Fixed",
        items: [
          "Fixed the home page and the Pro page being cut off at the side on phones.",
        ],
      },
    ],
  },
  {
    version: "3.68.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: ["**Priority support** with Pro: people with Pro get a supporter role in the support server and are answered first."],
      },
    ],
  },
  {
    version: "3.67.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: [
          "**Past months** on the Leveling page, with Pro: at the start of each month the 10 members who earned the most XP the month before are saved for good. The other boards only reach back 90 days.",
        ],
      },
      {
        title: "Changed",
        items: [
          "The weekly staff report now comes with Pro. A server that already had a channel picked for it keeps it for good.",
        ],
      },
    ],
  },
  {
    version: "3.66.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Changed",
        items: [
          "The Staff statistics page and **To GIF** on quotes now come with Pro. Cases, logs, transcripts and quote cards stay free.",
          "Servers that already have Rabble keep both for good.",
        ],
      },
    ],
  },
  {
    version: "3.65.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Changed",
        items: [
          "Some extras now come with Pro: 24/7 music, music filters, lyrics, a level curve of your own and new form feeds. The basics and every safety feature stay free.",
          "Servers that already used one of these keep it for good. Nothing you set up is removed.",
          "The Free and Pro pages say what each plan includes.",
        ],
      },
    ],
  },
  {
    version: "3.64.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: [
          "**AI credits**: the AI assistant, when it opens, runs on credits. Each thing it does takes credits for the work it really did, and the AI assistant page shows what a server has left.",
          "Every server gets 25 free AI credits to try the assistant. Pro paid monthly or yearly includes 100 credits a month per server.",
          "Monthly AI plans in four sizes, and top-ups that never expire, for servers that want more. Plans can be moved between servers.",
        ],
      },
      {
        title: "Changed",
        items: ["The monthly limit on AI requests is now your own optional cap. Credits decide how much the assistant can do."],
      },
    ],
  },
  {
    version: "3.63.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: [
          "**Compared with other bots**: the home page and the Rabble Pro page show what Rabble gives for free next to other popular bots, and what each one charges.",
        ],
      },
      {
        title: "Changed",
        items: [
          "A new Pro or Custom branding plan covers 2 servers. Plans bought before this version keep their 3 servers for as long as they run.",
          "The free plan now has lower limits for tags, auto-responders, scheduled messages, role panels, ticket panels, level rewards, stat counters and open polls. Pro's limits went up for most of these, and for color roles, calendars and banned words.",
          "Servers that already had more than a new free limit keep every free limit from before, for good. Nothing saved is removed on any server.",
        ],
      },
    ],
  },
  {
    version: "3.62.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: [
          "**Rotating status**: the status under Rabble's name now changes every minute, with live numbers such as servers, members, commands run and uptime, and a few fun lines in between.",
        ],
      },
    ],
  },
  {
    version: "3.61.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: [
          "**News page**: announcements from the Rabble team now have their own page on the site, at `/news`, open to everyone.",
          "The dashboard's server list shows the newest news until you have read it.",
        ],
      },
      {
        title: "Changed",
        items: ["Rabble news by DM is unchanged: it is still off unless you turn it on."],
      },
    ],
  },
  {
    version: "3.60.0",
    date: "2026-12-25",
    changes: [
      {
        title: "Added",
        items: [
          "**Ticket block list on the dashboard**: the Tickets page shows who can't open tickets, with who blocked them, when and why. People who can manage the server can block a member by name or user ID and unblock them there. It is the same list as `/tickets block`.",
          "`/colorpreview`: shows any color as a picture, with a swatch and your name in it on dark and light chat, plus its hex, RGB and HSL values and how easily it reads. Takes a hex code, an RGB value, a color name or `random`, and a second color for a gradient.",
          "`/colorpreview` works anywhere, including DMs and servers that don't have Rabble, for people who added Rabble to their own account.",
        ],
      },
    ],
  },
  {
    version: "3.59.0",
    date: "2026-12-24",
    changes: [
      {
        title: "Added",
        items: [
          "A set of commands now works anywhere for people who added Rabble to their own account, in DMs and in servers that don't have Rabble: `/remind`, `/userinfo`, `/whois`, `/avatar`, `/timestamp`, `/time`, `/coinflip`, `/roll`, `/choose`, `/8ball`, `/guide`, `/help`, `/botinfo`, `/ping` and `/mydata`.",
          "**Make it a quote** makes a quote card anywhere. Outside a server with Rabble the card is posted and nothing is saved.",
          "Reminders set outside a server with Rabble are your own list and always arrive by DM.",
        ],
      },
      {
        title: "Changed",
        items: ["Commands that need Rabble in the server are no longer offered in servers that don't have it."],
      },
    ],
  },
  {
    version: "3.58.0",
    date: "2026-12-24",
    changes: [
      {
        title: "Added",
        items: [
          "**Rabble news**: an opt-in DM, now and then, about new features. It is off unless you turn it on, in the dashboard's account menu or with `/mydata`, and every news DM has a button to stop it.",
          "People who added Rabble to their own account get an **Add Rabble to a server** button after a command, at most once a week.",
          "The dashboard's server list shows an **Add Rabble to a server** card when none of your servers has Rabble yet.",
        ],
      },
      {
        title: "Changed",
        items: ["A command used in a server that doesn't have Rabble is now followed by a note saying it needs Rabble there."],
      },
    ],
  },
  {
    version: "3.57.2",
    date: "2026-12-24",
    changes: [
      {
        title: "Changed",
        items: ["The dashboard's login cookies have new names, listed in the **Privacy Policy**. Nobody is logged out by the change."],
      },
    ],
  },
  {
    version: "3.57.1",
    date: "2026-12-24",
    changes: [
      {
        title: "Fixed",
        items: ["Fixed an issue with the rule switches in the **Basic** view of the dashboard's **Automod** page."],
      },
    ],
  },
  {
    version: "3.57.0",
    date: "2026-12-24",
    changes: [
      {
        title: "Added",
        items: [
          "**Dropdown role panels**: a role panel can show its roles as one dropdown instead of buttons, which keeps a long list tidy, and members can pick several roles in one go. Choose it in `/rolepanel setup`, with `/rolepanel create`, or on the **Roles & panels** page.",
          "**Ticket block list**: `/tickets block` stops a member from opening tickets, `/tickets unblock` lets them again, and `/tickets blocked` lists who is blocked.",
          "**Boost thank-you**: the bot thanks members in a channel when they start boosting the server, in your own words. Set it with `/welcome boost` or on the **Welcome & leave** page, and try it with `/test boost`.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed an issue with swapping roles on a one-role panel."],
      },
    ],
  },
  {
    version: "3.56.0",
    date: "2026-12-24",
    changes: [
      {
        title: "Added",
        items: [
          "**Flagged media rule in automod**: removes pictures, videos and link previews that Discord itself marks as explicit, gore or self-harm, and can warn or time out like any other rule. The bot never opens the files. Explicit media is left alone in age-restricted channels.",
          "The rule also acts when Discord marks a picture a few seconds after it was posted, and on files sent with a ticket form.",
        ],
      },
      {
        title: "Changed",
        items: [
          "**Automod reads forwarded messages and polls**: a forward is checked as the message it carries, and a poll's question and answers are checked for scam links, banned words, invites and links.",
          "The **Balanced** and **Strict** automod presets switch the new rule on when you pick them. Servers already on a preset keep their setup until they do.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed an issue with restoring automod from older settings backups."],
      },
    ],
  },
  {
    version: "3.55.0",
    date: "2026-12-24",
    changes: [
      {
        title: "Added",
        items: [
          "**Moderate from a right-click**: staff can right-click a member or a message, choose **Apps**, then **Moderate member** or **Moderate message**, and warn, time out, kick, ban or add a note from one short form. It does the same as the slash commands, and only lists what that moderator may do.",
          "**Moderate message** can delete the message in the same step.",
          "**Reports say what is wrong**: **Report message** asks the member to pick what the problem is, and they can add up to 3 screenshots. Staff see both on the report.",
          "**Ticket forms can ask for files**: a question can take up to 5 files, which are posted in the new ticket.",
          "**Pick-several questions** in ticket forms, with boxes to tick.",
        ],
      },
      {
        title: "Changed",
        items: [
          "**Pick-one questions** in ticket forms show every choice at once when there are up to 5, instead of a dropdown.",
          "A hint on a list or file question now shows under the question.",
        ],
      },
    ],
  },
  {
    version: "3.54.0",
    date: "2026-12-23",
    changes: [
      {
        title: "Added",
        items: [
          "**Server tags on `/userinfo`**: the card shows the server tag a person wears beside their name, and says when it is this server's own.",
          "**Reorders in the server log**: dragging channels or roles into a new order is logged, with who did it.",
        ],
      },
      {
        title: "Changed",
        items: [
          "**Exact member counts**: `/roleinfo`, `/role list` and `/role delete` take each role's member count from Discord, so the numbers are right on a server of any size and show at once.",
          "**Bigger files in logs**: deleted and edited messages keep attachments of up to 20 MB in the log, up from 10 MB, and quote GIFs can be larger before they are made smaller.",
          "The file pickers of `/play` and `/role icon` only offer files of the right kind.",
        ],
      },
    ],
  },
  {
    version: "3.53.2",
    date: "2026-12-23",
    changes: [
      {
        title: "Fixed",
        items: ["Fixed an issue where the changelog page showed formatting marks around bold text and command names."],
      },
    ],
  },
  {
    version: "3.53.1",
    date: "2026-12-23",
    changes: [
      {
        title: "Fixed",
        items: ["Fixed an issue where card messages showed as empty in ticket and purge transcripts.", "Fixed an issue with some links in transcripts."],
      },
    ],
  },
  {
    version: "3.53.0",
    date: "2026-12-23",
    changes: [
      {
        title: "Added",
        items: [
          "**Now playing card**: the music player shows the song with its artwork beside it, the next songs under an **Up next** fold, and a **⋯** menu with Back, Shuffle, Loop, Lyrics, Send to my DMs and Open the song.",
          "**Colour picker**: the `/embed` form lets you pick the embed's colour instead of typing a hex code.",
          "**`/purge everywhere`**: deletes one member's newest messages in every channel at once, with a transcript in the mod log.",
          "**Messages on `/userinfo`**: the card shows how many messages a member has sent in the server.",
        ],
      },
      {
        title: "Changed",
        items: ["The music player's main buttons are Pause, Skip, Stop and Queue. The rest moved into the **⋯** menu."],
      },
    ],
  },
  {
    version: "3.52.0",
    date: "2026-12-23",
    changes: [
      {
        title: "Added",
        items: [
          "**Song as the voice channel's status**: while music plays, the line under the voice channel's name shows the song. A status a member wrote is left alone. Turn it off on the Music page or with `/music settings channel-status`.",
          "**Voice status log**: the server log can post when a voice channel's status is set, changed or cleared, and who did it.",
        ],
      },
    ],
  },
  {
    version: "3.51.0",
    date: "2026-12-23",
    changes: [
      {
        title: "Added",
        items: [
          "**Card layouts**: `/botinfo`, `/serverinfo`, `/userinfo`, `/roleinfo` and the **User info** app now answer with cards, with the picture beside the text and the link buttons inside the card.",
          "**Folding sections**: long lists such as roles, key permissions and server features fold away under a heading that sums them up. Open one to read it all.",
          "`/botinfo` shows what's new in the latest version, with a button to the changelog.",
          "`/userinfo` says when a member is server muted or deafened in voice.",
        ],
      },
      {
        title: "Changed",
        items: [
          "`/help` and `/guide` pages are cards with a folding section for each part of a topic, and for each way to run a command.",
          "`/userinfo` lists up to 60 of a member's roles.",
          "Updated to the latest Discord library.",
        ],
      },
    ],
  },
  {
    version: "3.50.0",
    date: "2026-12-22",
    changes: [
      {
        title: "Added",
        items: [
          "**Several embeds in one message**: the Embed builder now takes up to 10 embeds per message. Add, duplicate, reorder and remove them, with the whole message in the preview.",
          "Importing and exporting JSON, and editing a message the bot already posted, work with all of its embeds.",
        ],
      },
    ],
  },
  {
    version: "3.49.0",
    date: "2026-12-21",
    changes: [
      {
        title: "Changed",
        items: [
          "**Only the claimer can reply or close**: once a ticket is claimed, only the staff member who claimed it can close it. The member can still accept the claimer's close request, and admins take over the claim first. The switch in the ticket panel editor turns both off.",
        ],
      },
    ],
  },
  {
    version: "3.48.0",
    date: "2026-12-20",
    changes: [
      {
        title: "Added",
        items: [
          "**Voice time page** on the dashboard: the server's total time in voice, members counted, the average and your own place, with the full leaderboard and the switch to turn counting on or off.",
        ],
      },
    ],
  },
  {
    version: "3.47.0",
    date: "2026-12-20",
    changes: [
      {
        title: "Added",
        items: [
          "**Voice time**: the bot counts how long each member spends in voice channels, whether or not leveling is on. `/voicetime member` shows someone's total and place, and `/voicetime top` lists the members with the most time.",
          "`/userinfo` shows a member's time in voice, and the dashboard's Members page has a Voice column you can sort by.",
          "Admins can switch counting off with `/voicetime tracking` or on the Members page, and members can delete their own totals with `/mydata`.",
        ],
      },
    ],
  },
  {
    version: "3.46.1",
    date: "2026-12-18",
    changes: [
      {
        title: "Changed",
        items: ["Sweet Al's SMP now shares one partner card with Al's Butterflies, with its own Minecraft server button."],
      },
    ],
  },
  {
    version: "3.46.0",
    date: "2026-12-18",
    changes: [
      {
        title: "Added",
        items: ["**New partner**: Sweet Al's SMP, a community Minecraft server, joins the partners on the home page and the Partners page."],
      },
    ],
  },
  {
    version: "3.45.0",
    date: "2026-12-17",
    changes: [
      {
        title: "Changed",
        items: ["**Claimed tickets are locked by default**: once a ticket is claimed, only the staff member who claimed it and their sub representatives can write in it. Turn off **Only the claimer can reply** in the panel editor to let all ticket staff write."],
      },
    ],
  },
  {
    version: "3.44.0",
    date: "2026-12-16",
    changes: [
      {
        title: "Added",
        items: ["**Quiet AFK returns**: `/afk welcome-back:False` stops the bot from saying welcome back when you return. Your choice is remembered."],
      },
    ],
  },
  {
    version: "3.43.0",
    date: "2026-12-16",
    changes: [
      {
        title: "Added",
        items: [
          "**/pro** shows the server's plan and the ways to get Pro, right in Discord.",
          "**Try Pro free** in Discord: server owners can start the free 7-day trial from `/pro`.",
          "**Back a server you're in**: members can put their own Pro on a server they don't manage. Managers can turn this off on the plan card.",
        ],
      },
      {
        title: "Changed",
        items: ["Reaching a free plan's limit in Discord now privately shows the ways to get Pro, at most once every 10 minutes.", "New prices for lifetime plans."],
      },
    ],
  },
  {
    version: "3.42.0",
    date: "2026-12-12",
    changes: [
      {
        title: "Added",
        items: [
          "**Guide sidebar**: every Guide page now has a sidebar listing all topics and commands, with a filter box and sections that fold. On phones it opens from the menu button.",
          "**On this page**: topics show their headings beside the page on wide screens, and mark the one you're reading.",
        ],
      },
      {
        title: "Changed",
        items: ["**Guide redesign**: cleaner page headers, topics split into headed sections, and a first page that links straight to every topic and command."],
      },
    ],
  },
  {
    version: "3.41.1",
    date: "2026-12-12",
    changes: [
      {
        title: "Fixed",
        items: ["Fixed an issue where the save bar on some dashboard pages stayed after saving."],
      },
    ],
  },
  {
    version: "3.41.0",
    date: "2026-12-12",
    changes: [
      {
        title: "Added",
        items: ["**Voter badge from more bot lists**: voting for Rabble on discordbotlist.com now gives the Voter badge on your rank card too, and `/vote` shows a button for each list."],
      },
    ],
  },
  {
    version: "3.40.0",
    date: "2026-12-11",
    changes: [
      {
        title: "Added",
        items: ["**`/whois`**: another name for `/userinfo`. Both show the same card."],
      },
    ],
  },
  {
    version: "3.39.0",
    date: "2026-12-11",
    changes: [
      {
        title: "Added",
        items: ["**Bot owner section**: `/userinfo` and the User info menu now mark the bot's owner."],
      },
    ],
  },
  {
    version: "3.38.1",
    date: "2026-12-10",
    changes: [
      {
        title: "Changed",
        items: ["**Faster first load**: the dashboard's scripts are about a third smaller to download."],
      },
    ],
  },
  {
    version: "3.38.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: [
          "**Custom branding plan**: everything in Pro, plus your own bot on the servers you choose. Monthly or yearly, on the Pro page.",
          "**Lifetime plans**: pay once for Pro or Custom branding and keep it, with nothing to renew.",
        ],
      },
      {
        title: "Changed",
        items: [
          "**Your own bot** is now part of the Custom branding plan. Bots that are already set up keep running on Pro.",
          "The Terms of Service cover the new plans.",
        ],
      },
    ],
  },
  {
    version: "3.37.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: [
          "**Buttons in custom commands**: up to 3 under an answer. A button can open a link, give or take a role, or show another custom command privately.",
          "**Limits for custom commands**: let only chosen roles post an answer, or allow it only in chosen channels. Set both under **Buttons and limits** on the Custom commands page.",
        ],
      },
    ],
  },
  {
    version: "3.36.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: [
          "**Feature pages** on the site: one page each for moderation, automod, tickets, leveling, welcome and autoroles, server logs, role panels, raid and anti-nuke, giveaways and polls, custom commands, feeds and music. Each says what you get, how to set it up, and links to the Guide. Find them under **Features** in the footer, the home page and search.",
        ],
      },
    ],
  },
  {
    version: "3.35.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: [
          "For people who host the bot: every error is counted per message and kept across restarts, listed on the Developer page with how often it happened and when. An optional private webhook (`ERROR_WEBHOOK_URL`) gets a note for new errors and crashes.",
        ],
      },
      {
        title: "Changed",
        items: ["Restarts are gentler: the bot and the dashboard finish what they are doing before they stop, and never hang while stopping."],
      },
    ],
  },
  {
    version: "3.34.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: ["For people who host the bot: each nightly database backup can also be uploaded to S3-compatible storage somewhere else (`BACKUP_S3_*` in `.env`), so losing the server does not lose the data. The Developer page shows the last upload and warns when one fails."],
      },
    ],
  },
  {
    version: "3.33.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: ["**Embed builder**: export the message you are building as JSON. Copy it or download it as a `.json` file, then import it again later or in another server."],
      },
    ],
  },
  {
    version: "3.32.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: ["Ticket form questions can be a **pick-one list**: give 2 to 10 choices and members choose from a dropdown instead of typing. Set it under a ticket type's questions on the Tickets page."],
      },
    ],
  },
  {
    version: "3.31.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: ["`/vote` gives you the bot's voting page, shows when you last voted and when you can vote again, and has a **Remind me** button. Reminders are only ever set by the person pressing it."],
      },
    ],
  },
  {
    version: "3.30.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: ["The Welcome page shows a **Top inviters** list under invite tracking: the ten members whose invites brought in the most people, with how many are still in the server and how many left."],
      },
    ],
  },
  {
    version: "3.29.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: ["A **Problems** page on the dashboard lists what Rabble had to skip in your server because it is missing a permission, with when it first and last happened and a link to the feature's page."],
      },
    ],
  },
  {
    version: "3.28.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Added",
        items: [
          "**Quick setup** on the dashboard: four short questions set up logs, moderators, spam protection and welcome messages in one pass. It opens right after you add Rabble, and from the Setup card on the Overview.",
          "Quick setup can make a private logs channel for you.",
        ],
      },
    ],
  },
  {
    version: "3.27.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Changed",
        items: ["Behind-the-scenes improvements to how we measure and improve the first-time setup experience."],
      },
    ],
  },
  {
    version: "3.26.0",
    date: "2026-12-10",
    changes: [
      {
        title: "Changed",
        items: [
          "The site and dashboard load faster: everything a page needs is fetched at once, and less is downloaded on a first visit.",
          "Moving between a server's pages no longer waits on Discord for details the dashboard was shown moments ago.",
          "Returning visitors reuse more of what their browser already has.",
        ],
      },
    ],
  },
  {
    version: "3.25.0",
    date: "2026-12-09",
    changes: [
      {
        title: "Changed",
        items: [
          "The dashboard **Tickets** page loads much faster on servers with a long ticket history.",
          "The ticket list is now a table: ticket, member, when it was opened, who is handling it and its status, with open tickets that nobody has claimed marked **Unclaimed**.",
          "The list opens on the open tickets while there are any, and the **Open**, **Closed** and **All** tabs show how many tickets each holds.",
          "Search and the link to **Staff statistics** sit on one bar with the tabs, and the list says how many tickets it is showing out of the total.",
        ],
      },
    ],
  },
  {
    version: "3.24.0",
    date: "2026-12-09",
    changes: [
      {
        title: "Changed",
        items: [
          "The secrets you find around the site are now saved to your Discord account, so they follow you to any browser or device you log in from.",
          "Secrets already found in a browser move to your account the next time you log in there.",
          "`/mydata` now lists the site secrets you found, and deletes them with the rest.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed an issue where a secret's message could show again after it was already found."],
      },
    ],
  },
  {
    version: "3.23.0",
    date: "2026-12-09",
    changes: [
      {
        title: "Added",
        items: [
          "The Members list on the dashboard sorts when you click a column heading: **Member**, **Joined**, **Account**, **Roles** or **Cases**. Click again to turn the order round.",
          "New ways to sort members: by highest role and by fewest cases.",
        ],
      },
    ],
  },
  {
    version: "3.22.1",
    date: "2026-12-09",
    changes: [
      {
        title: "Changed",
        items: [
          "The bars in the dashboard charts (**Staff statistics**, **Overview** and **Raid protection**) are slimmer and keep a sensible width on wide screens and short ranges.",
          "The dates under each chart now sit under the bars they belong to.",
        ],
      },
    ],
  },
  {
    version: "3.22.0",
    date: "2026-12-09",
    changes: [
      {
        title: "Added",
        items: [
          "`/modlogs` now shows a member's whole history in pages of 10, with **Previous** and **Next** buttons and a page count.",
          "A menu under the list opens any case in full: the whole reason, the moderator, the time, the duration and whether it is still active, with links to its mod log post and the dashboard.",
          "The **Moderation history** right-click app shows the same pages and case details.",
        ],
      },
    ],
  },
  {
    version: "3.21.0",
    date: "2026-12-09",
    changes: [
      {
        title: "Added",
        items: [
          "`/role create` makes a new role, `/role delete` removes one after you confirm, and `/role clone` copies one.",
          "`/role rename`, `/role color`, `/role hoist`, `/role mentionable` and `/role icon` change how a role looks and behaves.",
          "`/role move` places a role just above or below another, and `/role permissions` gives a role a permission or takes one away.",
          "`/role list` shows every role with its member count, and `/role info` shows a role's details.",
          "Every role change made with these commands is recorded in the mod log with who made it.",
        ],
      },
    ],
  },
  {
    version: "3.20.0",
    date: "2026-12-08",
    changes: [
      {
        title: "Added",
        items: [
          "`/poll` runs polls with one button per answer, up to 10. Members vote with a click and the results update live, with a bar, a share and a count for each answer.",
          "Polls can let members pick several answers, be limited to a role, keep votes anonymous, hide the results until the end, and close on their own after 1 minute to 90 days.",
          "`/poll edit` changes an open poll without losing its votes, `/poll end` closes one early and posts the outcome, `/poll reopen` opens an ended one again, and `/poll results`, `/poll list` and `/poll delete` cover the rest.",
          "Your poll votes are listed in `/mydata`, where you can delete them.",
        ],
      },
    ],
  },
  {
    version: "3.19.0",
    date: "2026-12-08",
    changes: [
      {
        title: "Added",
        items: [
          "`/tickets transfer` hands a ticket to another staff member, with an optional reason. They take over as the one who claimed it, are pinged in the ticket, and it shows in the ticket log.",
          "Ticket panels have an **Only the claimer can reply** switch. Once a ticket is claimed, only the staff member who claimed it can write in it, plus the sub representatives they add with `/tickets subrep-add`.",
        ],
      },
    ],
  },
  {
    version: "3.18.1",
    date: "2026-12-08",
    changes: [
      {
        title: "Changed",
        items: [
          "**Notify on replies** in tickets pings each side only once: several messages in a row are one notification, and the next one comes after the other side has answered.",
        ],
      },
    ],
  },
  {
    version: "3.18.0",
    date: "2026-12-08",
    changes: [
      {
        title: "Added",
        items: [
          "Ticket panels have a **Notify on replies** switch. When the member writes, the staff member who claimed the ticket is notified (the staff roles while nobody has claimed it), and when staff write, the member is. The ping is removed right away, and each side is notified at most once every 2 minutes.",
        ],
      },
    ],
  },
  {
    version: "3.17.1",
    date: "2026-12-08",
    changes: [
      {
        title: "Fixed",
        items: [
          "Fixed an issue with opening the dashboard right after adding Rabble to a server.",
          "Cancelling on Discord's page no longer shows a login error.",
        ],
      },
    ],
  },
  {
    version: "3.17.0",
    date: "2026-12-07",
    changes: [
      {
        title: "Added",
        items: [
          "A server can have up to 5 staff roles and up to 5 mod roles. A member with any one of them counts, for `/country-staff`, every moderation command, tickets and automod.",
        ],
      },
      {
        title: "Changed",
        items: [
          "The dashboard's Staff roles and Mod roles settings are lists you add roles to, shown in your server's role order. The role you had is kept.",
          "`/settings staff-role` and `/settings mod-role` add a role, or remove it if it already is one.",
        ],
      },
    ],
  },
  {
    version: "3.16.0",
    date: "2026-12-07",
    changes: [
      {
        title: "Changed",
        items: [
          "Test messages now ping the same roles and people as the real message, in every channel, so you can check that a ping works. This covers `/test` and the dashboard's test buttons.",
          "A test never pings @everyone or @here.",
        ],
      },
    ],
  },
  {
    version: "3.15.0",
    date: "2026-12-07",
    changes: [
      {
        title: "Added",
        items: [
          "Edit layout on the dashboard: arrange the cards of the Overview and of every settings page your own way. Drag a card to move it, drag its edge to make it wider or taller, hide the cards you don't use, and reset to the default at any time.",
          "Every layout change also works with the keyboard and on touch screens. On a phone the cards stay in one column.",
          "Your layout is saved to your account, so it follows you to any browser you log in from.",
        ],
      },
    ],
  },
  {
    version: "3.14.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Changed",
        items: [
          "Roles with admin or moderator permissions can no longer be given to many members at once with `/massrole` or `/role in`, by anyone.",
          "`/role add`, `/role change` and `/temprole add` only give a role with admin or moderator permissions when the server owner or an administrator runs them.",
        ],
      },
    ],
  },
  {
    version: "3.13.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: [
          "`/role in`: give a role to, or take it from, every member who has another role. It shows how many members it changes and asks you to confirm first.",
          "`/role change`: give a member one role and take another away in one command.",
        ],
      },
    ],
  },
  {
    version: "3.12.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Changed",
        items: [
          "Staff commands work as soon as a role is allowed: the mod role and roles given a command on the Permissions page no longer need to be added under Discord's Server Settings → Integrations.",
          "Staff commands now show in everyone's command list. Only members who are allowed can use them, and admins can still hide commands under Integrations.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed an issue with allowed roles being unable to use their commands."],
      },
    ],
  },
  {
    version: "3.11.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: [
          "Import from JSON in the Embed builder: paste an embed or a whole message as JSON, check it with Validate, and Import fills the builder. Mistakes are listed with where they are, along with anything that was left out.",
        ],
      },
    ],
  },
  {
    version: "3.10.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: [
          "Search works on every page and before you log in, and finds the site's pages, every Guide topic and every command.",
          "A Voter badge on your rank card for 7 days after you vote for the bot on a bot list, where voting is set up.",
        ],
      },
      {
        title: "Changed",
        items: [
          "The website loads faster: visitors no longer download the dashboard, and pages are kept by the browser between visits.",
          "Guide links inside a server's dashboard open the public Guide, so a Guide address is the same for everyone. Old links still work.",
        ],
      },
      {
        title: "Fixed",
        items: ["Fixed an issue with search not finding Guide pages."],
      },
    ],
  },
  {
    version: "3.9.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: [
          "Pricing: the Pro page is open to everyone, with plans, the Free and Pro comparison and billing questions, before you log in.",
          "Add to Discord on the website now brings you straight to your new server's dashboard, with the Setup steps first.",
          "Weekly report: last week's joins and leaves, cases, tickets and top commands, posted for staff every Monday. Pick its channel on the Logging page.",
          "Trials: a reminder two days before a Pro trial ends and when it has ended, by DM and on the Plan card.",
          "A Vote link on the website and in `/botinfo`, where the bot is listed on a bot list.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Website: pages load their numbers with fewer requests, and search engines and link previews can read every public page.",
          "The Plan card shows Get Pro during a trial.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Fixed an issue where logging in from a pricing button didn't return to the Pro page.",
        ],
      },
    ],
  },
  {
    version: "3.8.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Changed",
        items: [
          "Guide: the first page lists every command under its category, on the website and in `/help` and `/guide`, so you can see where each command belongs.",
          "Guide: each page shows its category above the title.",
        ],
      },
    ],
  },
  {
    version: "3.7.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: ["The uptime bars can be clicked: choose a day to see its uptime and any incidents that day, with a link to the full timeline."],
      },
    ],
  },
  {
    version: "3.6.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Changed",
        items: ["Event calendar: every theme is more colourful, with its own background objects such as butterflies, stars, petals and leaves behind the days."],
      },
    ],
  },
  {
    version: "3.5.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: [
          "Incidents on the status page: whenever Rabble is down, the page says why and shows each step with its time: Investigating, Identified, Fixing, Monitoring and Resolved.",
          "A notice across the site and dashboard while an incident is open, with a link to its timeline.",
          "Past incidents of the last 90 days on the status page, each with its cause.",
        ],
      },
    ],
  },
  {
    version: "3.4.1",
    date: "2026-12-06",
    changes: [{ title: "Fixed", items: ["Fixed an issue that could stop the bot from starting."] }],
  },
  {
    version: "3.4.0",
    date: "2026-12-06",
    changes: [
      {
        title: "Added",
        items: [
          "Event calendar: a calendar picture the bot keeps in a channel of your choice, with buttons to turn the months and a menu to open any event. Set it up with /calendar or on the new Events page.",
          "Events and RSVPs: staff and event manager roles add events with /event, and members answer Going, Maybe or Can't go. Times show in each member's own time zone.",
          "Event reminders in a channel with a role ping, calendar themes, a custom title, week start and 12 or 24-hour clock.",
          "Pro: up to 3 calendars and 60 upcoming events, six more calendar themes, your own accent colour, repeating events, limited spots with a waitlist, reminders by DM and matching Discord events.",
        ],
      },
    ],
  },
  {
    version: "3.3.1",
    date: "2026-12-05",
    changes: [{ title: "Changed", items: ["Updated a partner's website link on the Partners page."] }],
  },
  {
    version: "3.3.0",
    date: "2026-12-05",
    changes: [
      {
        title: "Added",
        items: ["A short link to the Rabble support server at rabble.bot/discord, also linked in the site footer."],
      },
    ],
  },
  {
    version: "3.2.1",
    date: "2026-12-05",
    changes: [
      {
        title: "Changed",
        items: ["The website and dashboard moved to rabble.bot. Old links keep working and take you to the new address."],
      },
    ],
  },
  {
    version: "3.2.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Server log: deleted and edited messages now show their text, author and files for up to 7 days, even after the bot restarts. Servers can turn this off with the new Remember recent messages log option.",
        ],
      },
      {
        title: "Changed",
        items: ["Server log: deleting or editing messages in a log channel is no longer logged."],
      },
    ],
  },
  {
    version: "3.1.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Partners: a section on the home page and a new Partners page featuring communities that use Rabble, with a way to apply to become one.",
        ],
      },
    ],
  },
  {
    version: "3.0.1",
    date: "2026-12-04",
    changes: [{ title: "Changed", items: ["Home page and status page totals for members, commands, cases and tickets are now rounded down to the nearest hundred."] }],
  },
  {
    version: "3.0.0",
    date: "2026-12-04",
    changes: [
      {
        title: "Added",
        items: [
          "Rabble Pro: higher limits for servers that want more, at about double the free plan. Free keeps every feature, with no ads, and safety tools work the same on both plans.",
          "A 7-day free Pro trial, once per server.",
          "Pay for Pro monthly or yearly by card. One subscription covers 3 servers you pick, and you can manage billing or cancel at any time.",
          "A Pro page with your plan, renewal date, servers used, a full Free vs Pro table and billing answers.",
          "A Free and Pro section on the home page, with Pricing in the top bar and footer.",
          "Card styles with a live preview for rank and welcome cards: two for everyone and five more on Pro, plus your own background picture on Pro.",
          "Pro looks: a Pro badge and butterfly on the Overview, two Pro dashboard styles, and four Pro quote card themes.",
          "Pro supporter badge on rank cards for members who have Pro.",
          "An optional supporter role in your server for whoever gives it Pro.",
          "Your own footer text on the bot's embeds (Pro).",
          "Automatic settings backups on Pro, daily or weekly, restored with one click.",
          "Faster feed checks and 15 and 30 minute repeats for scheduled messages on Pro, and a 3-hour repeat for everyone.",
          "A 90-day leaderboard period on Pro.",
          "Referrals: share your link and get a free month for every new subscriber it brings.",
          "A free Pro program for non-profit, education, partner and community servers, applied for on the Pro page.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Each server shows its plan (Free, Pro or Trial) in the server list, sidebar and Overview, and every limited list shows its free and Pro limits.",
          "Servers already above a free limit keep everything they have, and it keeps working.",
          "The Activity page keeps more history: 500 changes on free, up to 2,000 on Pro.",
          "Pro servers get more AI ticket assistant use each month.",
          "Clearer promises on the home page, with a banner confirming we never sell your personal data.",
        ],
      },
      {
        title: "Security",
        items: ["Security improvements to payments and subscriptions."],
      },
    ],
  },
  {
    version: "2.14.0",
    date: "2026-12-03",
    changes: [
      {
        title: "Added",
        items: [
          "Permission warnings on every dashboard page and on save when a feature is missing a Discord permission.",
          "/checkup lists what Rabble can't do in your server and why.",
          "Setup commands warn privately when a change needs a permission Rabble doesn't have.",
          "Staff are told in the logs channel when a feature had to skip something for a missing permission.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Tidier dashboard sidebar with clearer groups that fold away.",
          "Busy pages open on Basic settings, with everything else one click away under Advanced.",
          "Tickets page split into Tickets and Setup.",
          "Smaller Appearance menu that fits on one screen and closes when you click outside it.",
          "Refreshed home page: simpler layout, a livelier background and gentle animations.",
          "Every permission the bot asks for is explained under Questions on the home page.",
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
