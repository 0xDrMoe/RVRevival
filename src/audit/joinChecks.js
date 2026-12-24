// /serveraudit, the ways in and what Discord itself has flagged: invite links
// that hand out roles, who can prune members, and the raid, DM spam and paused
// DMs that Discord's own safety systems report for the server.
//
// Called by auditServer (audit/serverAudit.js) with its `add` and `pass`.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// A raid or DM spam Discord flagged this long ago still counts as happening.
const ONGOING_MS = 2 * DAY;
// ... and this long ago is still worth a line.
const RECENT_MS = 7 * DAY;

// "3 hours ago", "2 days ago"
export function ago(now, time) {
  const passed = Math.max(0, now - time);
  if (passed < HOUR) {
    return "less than an hour ago";
  }
  const hours = Math.floor(passed / HOUR);
  if (hours < 48) {
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  return `${Math.floor(passed / DAY)} days ago`;
}

const when = (time) => `${new Date(time).toISOString().replace("T", " ").slice(0, 16)} UTC`;

export function joinChecks({ snapshot, add, pass, Severity, Area, h }) {
  const { guild, roles } = snapshot;
  const now = snapshot.takenAt ?? Date.now();
  const roleById = new Map(roles.map((role) => [role.id, role]));
  const features = new Set(guild.features ?? []);

  // --- Invite links that give roles ---------------------------------------------------

  const giving = (snapshot.invites ?? []).filter((invite) => invite.roles?.length > 0);
  if (snapshot.invites) {
    const strong = [];
    const plain = [];
    const plainLinks = new Set();
    let control = false;
    for (const invite of giving) {
      const inviter = invite.inviterName ? h.clean(invite.inviterName) : "unknown";
      for (const given of invite.roles) {
        const role = roleById.get(given.id);
        const name = `@${h.clean(role?.name ?? given.name ?? given.id)}`;
        const critical = role ? h.held(role.permissions, h.CRITICAL_PERMISSIONS) : [];
        const staff = role ? h.held(role.permissions, h.STAFF_PERMISSIONS) : [];
        const line = `${invite.code} by ${inviter} gives ${name}`;
        if (critical.length > 0 || staff.length > 0) {
          control = control || critical.length > 0;
          strong.push(`${line}: ${h.names([...critical, ...(critical.includes("Administrator") ? [] : staff)])} (${h.plural(invite.uses ?? 0, "use")})`);
        } else {
          plain.push(`${line} (${h.plural(invite.uses ?? 0, "use")})`);
          plainLinks.add(invite.code);
        }
      }
    }
    if (strong.length > 0) {
      add(
        control ? Severity.CRITICAL : Severity.HIGH,
        Area.ACCESS,
        "invite-roles-strong",
        "Invite links hand out staff permissions",
        "Anyone who joins through one of these links gets the role at once. Nobody on the staff chooses them, and the link works for whoever finds it.",
        "Server Settings > Invites: revoke these links. Give staff roles by hand, to people you have picked.",
        strong,
      );
    }
    if (plain.length > 0) {
      add(
        Severity.INFO,
        Area.ACCESS,
        "invite-roles",
        plainLinks.size === 1 ? "1 invite link gives a role on joining" : `${plainLinks.size} invite links give roles on joining`,
        "Normal for partner, event or supporter links. Worth knowing which roles arrive this way, because none of them is checked by a person.",
        "Nothing to fix. Revoke a link in Server Settings > Invites once its event is over.",
        plain,
      );
    }
    if (strong.length === 0) {
      pass(giving.length === 0 ? "No invite link gives out a role." : "No invite link gives out a role with staff permissions.");
    }
  }

  // --- Pruning ------------------------------------------------------------------------

  // Pruning kicks every member who hasn't been seen for a number of days, in
  // one action. Discord asks for Manage Server and Kick Members together,
  // unless the owner has made it Administrator-only.
  if (features.has("PRUNE_REQUIRES_ADMIN")) {
    pass("Pruning members needs Administrator.");
  } else {
    const both = (permissions) => !h.isAdmin(permissions) && h.has(permissions, "ManageGuild") && h.has(permissions, "KickMembers");
    const people = Array.isArray(snapshot.staff) ? snapshot.staff.filter((member) => !member.owner && both(member.permissions)) : null;
    const holders = roles.filter((role) => both(role.permissions));
    const who = people
      ? people.map((member) => `${h.clean(member.name)} (${member.id})${member.topRole ? `, top role @${h.clean(member.topRole)}` : ""}`)
      : holders.map((role) => `${role.id === guild.id ? "@everyone" : h.roleLabel(role)}${role.members === null || role.members === undefined ? "" : ` (${h.plural(role.members, "member")})`}`);
    if (who.length > 0) {
      add(
        Severity.LOW,
        Area.MEMBERS,
        "prune-open",
        "Pruning doesn't need Administrator",
        `Pruning kicks every member who hasn't been seen for a number of days, in one action. Here ${people ? h.plural(who.length, "person", "people") : h.plural(who.length, "role")} below Administrator can do it, by holding Manage Server and Kick Members together.`,
        "The owner can make pruning Administrator-only in Server Settings. Otherwise keep Manage Server and Kick Members on different roles.",
        who,
      );
    } else {
      pass("Only Administrators can prune members.");
    }
  }

  // --- What Discord has flagged -------------------------------------------------------

  const incidents = snapshot.incidents ?? {};
  const recent = (time) => typeof time === "number" && now - time < RECENT_MS && time <= now;
  if (recent(incidents.raidDetectedAt)) {
    const ongoing = now - incidents.raidDetectedAt < ONGOING_MS;
    add(
      ongoing ? Severity.MEDIUM : Severity.INFO,
      Area.SAFETY,
      "raid-detected",
      ongoing ? "Discord detected a raid in the last two days" : "Discord detected a raid this week",
      `Discord's own raid detection went off ${ago(now, incidents.raidDetectedAt)} (${when(incidents.raidDetectedAt)}).`,
      "Read the join log for that time and remove the accounts that came in together. Dashboard > Raid protection pauses invites and locks the server down while it lasts.",
    );
  }
  if (recent(incidents.dmSpamDetectedAt)) {
    add(
      now - incidents.dmSpamDetectedAt < ONGOING_MS ? Severity.LOW : Severity.INFO,
      Area.SAFETY,
      "dm-spam-detected",
      "Discord detected DM spam among members",
      `Discord flagged members being sent spam in DMs ${ago(now, incidents.dmSpamDetectedAt)} (${when(incidents.dmSpamDetectedAt)}). It usually comes from accounts that joined to message everyone.`,
      "Server Settings > Safety Setup: pause DMs for a while, and remove the accounts sending them.",
    );
  }
  if (typeof incidents.dmsDisabledUntil === "number" && incidents.dmsDisabledUntil > now) {
    add(Severity.INFO, Area.SAFETY, "dms-paused", "DMs between members are paused", `Members who aren't friends can't message each other until ${when(incidents.dmsDisabledUntil)}.`, "Nothing to fix. Server Settings > Safety Setup resumes them sooner.");
  }
  if (!recent(incidents.raidDetectedAt) && !recent(incidents.dmSpamDetectedAt)) {
    pass("Discord has flagged no raid or DM spam here in the last 7 days.");
  }
}
