const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const config = require('./config');
const { getGuildState, updateGuildState } = require('./storage');

const baseEmbed = (title, description) =>
  new EmbedBuilder()
    .setColor(config.primaryColor)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: `${config.clanName} | ${config.gameTitle}` })
    .setTimestamp();

const buildLinksRow = () => {
  const buttons = [];

  if (config.discordInviteUrl) {
    buttons.push(
      new ButtonBuilder()
        .setLabel('Join Server')
        .setStyle(ButtonStyle.Link)
        .setURL(config.discordInviteUrl),
    );
  }

  if (config.websiteUrl) {
    buttons.push(
      new ButtonBuilder()
        .setLabel('Website')
        .setStyle(ButtonStyle.Link)
        .setURL(config.websiteUrl),
    );
  }

  if (config.tiktokUrl) {
    buttons.push(
      new ButtonBuilder()
        .setLabel('TikTok')
        .setStyle(ButtonStyle.Link)
        .setURL(config.tiktokUrl),
    );
  }

  if (config.youtubeUrl) {
    buttons.push(
      new ButtonBuilder()
        .setLabel('YouTube')
        .setStyle(ButtonStyle.Link)
        .setURL(config.youtubeUrl),
    );
  }

  if (config.instagramUrl) {
    buttons.push(
      new ButtonBuilder()
        .setLabel('Instagram')
        .setStyle(ButtonStyle.Link)
        .setURL(config.instagramUrl),
    );
  }

  if (buttons.length === 0) {
    return [];
  }

  return [new ActionRowBuilder().addComponents(buttons.slice(0, 5))];
};

const buildRosterEmbed = (guildState) => {
  const roster = [...guildState.roster];

  if (!roster.length) {
    return baseEmbed(
      `${config.clanTag} Roster`,
      'No roster entries have been saved yet. Staff can use `/rosteradd` to build the lineup.',
    );
  }

  const starters = roster.filter((entry) => entry.status === 'starter');
  const subs = roster.filter((entry) => entry.status === 'sub');
  const trials = roster.filter((entry) => entry.status === 'trial');

  const formatEntries = (entries) =>
    entries.length
      ? entries
          .map((entry) => `<@${entry.memberId}> | ${entry.ign} | ${entry.role}`)
          .join('\n')
      : 'None yet';

  return baseEmbed(
    `${config.clanTag} Roster`,
    `${config.clanName} active lineup and development squad.`,
  ).addFields(
    { name: 'Starters', value: formatEntries(starters) },
    { name: 'Subs', value: formatEntries(subs) },
    { name: 'Trials', value: formatEntries(trials) },
    { name: 'Region', value: config.region, inline: true },
    { name: 'Total Players', value: String(roster.length), inline: true },
  );
};

const buildDashboardEmbeds = (guildState) => {
  const upcoming = guildState.scrims
    .filter((scrim) => new Date(scrim.startsAt).getTime() > Date.now())
    .sort((left, right) => new Date(left.startsAt) - new Date(right.startsAt))
    .slice(0, 3);
  const latestResults = guildState.stats.matches.slice(0, 3);

  const overview = baseEmbed(
    `${config.clanName} Command Center`,
    `${config.clanTag} live org snapshot`,
  ).addFields(
    { name: 'Team Record', value: formatTeamRecord(guildState.stats.record), inline: true },
    { name: 'Roster Size', value: String(guildState.roster.length), inline: true },
    { name: 'Upcoming Scrims', value: String(upcoming.length), inline: true },
  );

  const scrimEmbed = baseEmbed(
    `${config.clanName} Next Scrims`,
    upcoming.length
      ? upcoming
          .map(
            (scrim, index) =>
              `${index + 1}. vs **${scrim.opponent}** | ${scrim.mode} | ${formatScrimTime(scrim.startsAt)}`,
          )
          .join('\n')
      : 'No upcoming scrims scheduled.',
  );

  const resultsEmbed = baseEmbed(
    `${config.clanName} Latest Results`,
    latestResults.length
      ? latestResults
          .map(
            (match, index) =>
              `${index + 1}. ${match.outcome.toUpperCase()} vs **${match.opponent}** (${match.score})`,
          )
          .join('\n')
      : 'No results recorded yet.',
  );

  return [overview, scrimEmbed, resultsEmbed];
};

const upsertDashboard = async (guild, guildState) => {
  const channelId =
    guildState.dashboard.channelId || config.dashboardChannelId || config.announcementsChannelId;
  if (!channelId) {
    return;
  }

  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return;
  }

  const embeds = buildDashboardEmbeds(guildState);
  const existingMessageId = guildState.dashboard.messageId;

  if (existingMessageId) {
    const existingMessage = await channel.messages.fetch(existingMessageId).catch(() => null);
    if (existingMessage) {
      await existingMessage.edit({ embeds });
      return;
    }
  }

  const sent = await channel.send({ embeds });
  updateGuildState(guild.id, (state) => {
    state.dashboard.channelId = channel.id;
    state.dashboard.messageId = sent.id;
  });
};

const syncMemberRosterRoles = async (guild, rosterEntry) => {
  const member = await guild.members.fetch(rosterEntry.memberId).catch(() => null);
  if (!member) {
    return;
  }

  const rosterRoleIds = [config.trialRoleId, config.memberRoleId, config.captainRoleId].filter(Boolean);
  if (rosterRoleIds.length) {
    await member.roles.remove(rosterRoleIds).catch(() => null);
  }

  if (rosterEntry.status === 'trial' && config.trialRoleId) {
    await member.roles.add(config.trialRoleId).catch(() => null);
  }

  if (['starter', 'sub'].includes(rosterEntry.status) && config.memberRoleId) {
    await member.roles.add(config.memberRoleId).catch(() => null);
  }

  if (rosterEntry.status === 'starter' && /igl|captain|leader/i.test(rosterEntry.role) && config.captainRoleId) {
    await member.roles.add(config.captainRoleId).catch(() => null);
  }
};

const findScrim = (guildState, scrimId) => guildState.scrims.find((scrim) => scrim.id === scrimId);

const scheduleEmbed = () =>
  baseEmbed(
    `${config.clanName} Schedule`,
    'Use this as your public scrim and event board until you wire in a database or calendar sync.',
  ).addFields(
    { name: 'Monday', value: '8:00 PM - Team practice', inline: true },
    { name: 'Wednesday', value: '8:00 PM - Ranked grind', inline: true },
    { name: 'Friday', value: '9:00 PM - Scrim block', inline: true },
    { name: 'Weekend', value: 'Tournament or VOD review', inline: true },
  );

const rulesEmbed = () =>
  baseEmbed(
    `${config.clanName} Rules`,
    'Keep the server competitive, respectful, and active.',
  ).addFields(
    { name: '1. Respect', value: 'No toxic harassment, hate speech, or personal attacks.' },
    { name: '2. Activity', value: 'Stay active in chat, matches, and practice when rostered.' },
    { name: '3. Team Play', value: 'Listen to calls, rotate on time, and play for the squad.' },
    { name: '4. Clean Play', value: 'No cheating, exploiting, or account sharing.' },
    { name: '5. Represent the Clan', value: 'Wear the tag with pride and keep the brand strong.' },
  );

const buildPlayerCardEmbed = ({ member, ign, role, rank }) =>
  baseEmbed(
    `${member.displayName} Player Card`,
    `${config.clanName} competitive profile`,
  )
    .setThumbnail(member.displayAvatarURL())
    .addFields(
      { name: 'Discord', value: `<@${member.id}>`, inline: true },
      { name: 'IGN', value: ign, inline: true },
      { name: 'Role', value: role, inline: true },
      { name: 'Rank', value: rank, inline: true },
      { name: 'Clan', value: config.clanName, inline: true },
      { name: 'Region', value: config.region, inline: true },
    );

const buildTryoutPanel = () => ({
  embeds: [
    baseEmbed(
      `${config.clanName} Join Desk`,
      'Want to join the squad? Tap the button below, fill in the application modal, and the bot will open a private review room for staff.',
    ).addFields(
      {
        name: 'What you will submit',
        value: 'IGN, rank, role, region, device, availability, and a short pitch.',
      },
      {
        name: 'What staff checks',
        value: 'Communication, gunskill, movement, rotations, teamwork, and attitude.',
      },
    ),
  ],
  components: [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('tryout_open_ticket')
        .setLabel('Apply To Join')
        .setStyle(ButtonStyle.Danger),
    ),
  ],
});

const buildApplicationModal = () =>
  new ModalBuilder()
    .setCustomId('tryout_application_modal')
    .setTitle(`${config.clanName} Application`)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('ign')
          .setLabel('In-game name')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(32),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('rank')
          .setLabel('Current rank')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(32),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('role')
          .setLabel('Main role')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(32),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('region_device')
          .setLabel('Region and device')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder('EU | iPad / Phone / Emulator?')
          .setMaxLength(64),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('availability')
          .setLabel('Availability and why you want to join')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setMaxLength(400),
      ),
    );

const resolveTicketOwnerId = (channel) => {
  const topic = channel?.topic || '';
  const match = topic.match(/\((\d{17,20})\)/);
  return match?.[1] || null;
};

const formatTeamRecord = (record) => `${record.wins}W - ${record.losses}L`;

const getPlayerStats = (guildState, memberId) => {
  if (!guildState.stats.players[memberId]) {
    guildState.stats.players[memberId] = {
      mvpCount: 0,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      kills: 0,
      deaths: 0,
      objectiveTime: 0,
      attendanceCount: 0,
    };
  }

  return guildState.stats.players[memberId];
};

const formatScrimTime = (startsAt) =>
  `<t:${Math.floor(new Date(startsAt).getTime() / 1000)}:F> (<t:${Math.floor(new Date(startsAt).getTime() / 1000)}:R>)`;

const formatDecimal = (value) =>
  Number.isFinite(value) ? value.toFixed(2).replace(/\.00$/, '') : '0';

const parseStatsInput = (value) => {
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const parsed = [];

  for (const entry of entries) {
    const [mentionPart, killsPart, deathsPart, objectivePart] = entry.split(':').map((part) => part.trim());
    const mentionMatch = mentionPart?.match(/^<@!?(\d+)>$/);

    if (!mentionMatch || !killsPart || !deathsPart || !objectivePart) {
      throw new Error(
        'Use this format: `@player:kills:deaths:objectiveMinutes`, separated by commas.',
      );
    }

    const kills = Number.parseInt(killsPart, 10);
    const deaths = Number.parseInt(deathsPart, 10);
    const objectiveTime = Number.parseFloat(objectivePart);

    if ([kills, deaths, objectiveTime].some((number) => Number.isNaN(number))) {
      throw new Error('Kills, deaths, and objective minutes must all be numbers.');
    }

    parsed.push({
      memberId: mentionMatch[1],
      kills,
      deaths,
      objectiveTime,
    });
  }

  return parsed;
};

const commands = [
  {
    data: new SlashCommandBuilder()
      .setName('ping')
      .setDescription('Check if the bot is online'),
    async execute(interaction) {
      await interaction.reply({
        embeds: [
          baseEmbed('Bot Status', `Online and ready for ${config.clanName}.`),
        ],
        ephemeral: true,
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('about')
      .setDescription('Show the Tryhard Esports clan profile'),
    async execute(interaction) {
      const embed = baseEmbed(
        `${config.clanName} HQ`,
        `${config.clanName} is a ${config.gameTitle} clan built for disciplined players who want to compete, improve, and win together.`,
      ).addFields(
        { name: 'Clan Tag', value: config.clanTag, inline: true },
        { name: 'Leader', value: config.leaderName, inline: true },
        { name: 'Region', value: config.region, inline: true },
        {
          name: 'Focus',
          value: 'Ranked domination, scrims, tournaments, team chemistry, and high standards.',
        },
        {
          name: 'Commands',
          value: '`/roster` `/scrimschedule` `/record` `/playerstats` `/tryoutpanel` `/leaderboard`',
        },
      );

      await interaction.reply({
        embeds: [embed],
        components: buildLinksRow(),
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('roster')
      .setDescription('Show the current competitive roster'),
    async execute(interaction) {
      const guildState = getGuildState(interaction.guildId);
      await interaction.reply({ embeds: [buildRosterEmbed(guildState)] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('rosteradd')
      .setDescription('Add a player to the saved clan roster')
      .addUserOption((option) =>
        option.setName('member').setDescription('Player to add').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('ign').setDescription('In-game name').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('role').setDescription('Main role').setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName('status')
          .setDescription('Roster status')
          .setRequired(true)
          .addChoices(
            { name: 'Starter', value: 'starter' },
            { name: 'Sub', value: 'sub' },
            { name: 'Trial', value: 'trial' },
          ),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      const member = interaction.options.getUser('member', true);
      const ign = interaction.options.getString('ign', true);
      const role = interaction.options.getString('role', true);
      const status = interaction.options.getString('status', true);

      const guildState = updateGuildState(interaction.guildId, (state) => {
        state.roster = state.roster.filter((entry) => entry.memberId !== member.id);
        state.roster.push({ memberId: member.id, ign, role, status });
      });

      await syncMemberRosterRoles(interaction.guild, { memberId: member.id, ign, role, status });
      await upsertDashboard(interaction.guild, guildState);

      await interaction.reply({
        embeds: [
          baseEmbed(
            'Roster Updated',
            `<@${member.id}> has been added to the ${config.clanTag} roster as **${status}**.`,
          ),
          buildRosterEmbed(guildState),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('rosterupdate')
      .setDescription('Update a player roster role or status')
      .addUserOption((option) =>
        option.setName('member').setDescription('Player to update').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('ign').setDescription('New in-game name').setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('role').setDescription('New main role').setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName('status')
          .setDescription('New roster status')
          .setRequired(false)
          .addChoices(
            { name: 'Starter', value: 'starter' },
            { name: 'Sub', value: 'sub' },
            { name: 'Trial', value: 'trial' },
          ),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      const member = interaction.options.getUser('member', true);
      const ign = interaction.options.getString('ign');
      const role = interaction.options.getString('role');
      const status = interaction.options.getString('status');

      const guildState = updateGuildState(interaction.guildId, (state) => {
        const existing = state.roster.find((entry) => entry.memberId === member.id);

        if (!existing) {
          throw new Error('That player is not on the saved roster yet.');
        }

        if (ign) {
          existing.ign = ign;
        }
        if (role) {
          existing.role = role;
        }
        if (status) {
          existing.status = status;
        }
      });

      const updatedEntry = guildState.roster.find((entry) => entry.memberId === member.id);
      await syncMemberRosterRoles(interaction.guild, updatedEntry);
      await upsertDashboard(interaction.guild, guildState);

      await interaction.reply({
        embeds: [
          baseEmbed('Roster Updated', `<@${member.id}> has been updated on the saved roster.`),
          buildRosterEmbed(guildState),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('rosterremove')
      .setDescription('Remove a player from the saved roster')
      .addUserOption((option) =>
        option.setName('member').setDescription('Player to remove').setRequired(true),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      const member = interaction.options.getUser('member', true);

      const guildState = updateGuildState(interaction.guildId, (state) => {
        state.roster = state.roster.filter((entry) => entry.memberId !== member.id);
      });

      if (config.trialRoleId || config.memberRoleId || config.captainRoleId) {
        const guildMember = await interaction.guild.members.fetch(member.id).catch(() => null);
        if (guildMember) {
          await guildMember.roles
            .remove([config.trialRoleId, config.memberRoleId, config.captainRoleId].filter(Boolean))
            .catch(() => null);
        }
      }
      await upsertDashboard(interaction.guild, guildState);

      await interaction.reply({
        embeds: [
          baseEmbed('Roster Updated', `<@${member.id}> has been removed from the saved roster.`),
          buildRosterEmbed(guildState),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('schedule')
      .setDescription('Show the clan practice and scrim schedule'),
    async execute(interaction) {
      await interaction.reply({ embeds: [scheduleEmbed()] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('scrimschedule')
      .setDescription('Schedule a scrim with automatic countdown reminders')
      .addStringOption((option) =>
        option.setName('opponent').setDescription('Opponent name').setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName('starts_at')
          .setDescription('Use ISO time like 2026-04-05 20:00 or 2026-04-05T20:00:00Z')
          .setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('mode').setDescription('Scrim type or mode').setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName('reminders')
          .setDescription('Minutes before start, e.g. 60,15,5')
          .setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('notes').setDescription('Optional notes').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const opponent = interaction.options.getString('opponent', true);
      const startsAtInput = interaction.options.getString('starts_at', true);
      const mode = interaction.options.getString('mode', true);
      const remindersInput = interaction.options.getString('reminders') || '60,15,5';
      const notes = interaction.options.getString('notes') || '';

      const normalizedInput = startsAtInput.includes('T')
        ? startsAtInput
        : startsAtInput.replace(' ', 'T');
      const parsedDate = new Date(normalizedInput);

      if (Number.isNaN(parsedDate.getTime())) {
        await interaction.reply({
          content: 'I could not parse that time. Use something like `2026-04-05 20:00` or full ISO format.',
          ephemeral: true,
        });
        return;
      }

      const reminderMinutes = remindersInput
        .split(',')
        .map((value) => Number.parseInt(value.trim(), 10))
        .filter((value) => !Number.isNaN(value) && value >= 0)
        .sort((left, right) => right - left);

      const scrimId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      updateGuildState(interaction.guildId, (state) => {
        state.scrims.unshift({
          id: scrimId,
          opponent,
          startsAt: parsedDate.toISOString(),
          mode,
          notes,
          reminderMinutes,
          channelId: config.announcementsChannelId || interaction.channelId,
          createdBy: interaction.user.id,
        });
        state.scrims = state.scrims.slice(0, 25);
      });

      const guildState = getGuildState(interaction.guildId);
      await upsertDashboard(interaction.guild, guildState);

      const embed = baseEmbed(
        `${config.clanName} Scrim Scheduled`,
        `Scrim booked against **${opponent}**.`,
      ).addFields(
        { name: 'Starts', value: formatScrimTime(parsedDate.toISOString()) },
        { name: 'Mode', value: mode, inline: true },
        { name: 'Reminders', value: reminderMinutes.join(', ') || 'None', inline: true },
      );

      if (notes) {
        embed.addFields({ name: 'Notes', value: notes });
      }

      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('scrimedit')
      .setDescription('Edit an existing scheduled scrim')
      .addStringOption((option) =>
        option.setName('scrim_id').setDescription('Scrim ID from /scrims').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('starts_at').setDescription('New time').setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('opponent').setDescription('New opponent').setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('mode').setDescription('New mode').setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('reminders').setDescription('New reminders like 60,15,5').setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('notes').setDescription('New notes').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const scrimId = interaction.options.getString('scrim_id', true);
      const startsAtInput = interaction.options.getString('starts_at');
      const opponent = interaction.options.getString('opponent');
      const mode = interaction.options.getString('mode');
      const remindersInput = interaction.options.getString('reminders');
      const notes = interaction.options.getString('notes');

      const guildState = updateGuildState(interaction.guildId, (state) => {
        const scrim = findScrim(state, scrimId);
        if (!scrim) {
          throw new Error('Scrim not found. Use `/scrims` to see the current list.');
        }

        if (startsAtInput) {
          const normalizedInput = startsAtInput.includes('T')
            ? startsAtInput
            : startsAtInput.replace(' ', 'T');
          const parsedDate = new Date(normalizedInput);
          if (Number.isNaN(parsedDate.getTime())) {
            throw new Error('I could not parse that new time.');
          }
          scrim.startsAt = parsedDate.toISOString();
        }

        if (opponent) {
          scrim.opponent = opponent;
        }
        if (mode) {
          scrim.mode = mode;
        }
        if (remindersInput) {
          scrim.reminderMinutes = remindersInput
            .split(',')
            .map((value) => Number.parseInt(value.trim(), 10))
            .filter((value) => !Number.isNaN(value) && value >= 0)
            .sort((left, right) => right - left);
        }
        if (notes !== null) {
          scrim.notes = notes;
        }
      });

      await upsertDashboard(interaction.guild, guildState);
      const updated = findScrim(guildState, scrimId);
      await interaction.reply({
        embeds: [
          baseEmbed(
            'Scrim Updated',
            `Scrim \`${scrimId}\` is now set for **${updated.opponent}**.`,
          ).addFields(
            { name: 'Starts', value: formatScrimTime(updated.startsAt) },
            { name: 'Mode', value: updated.mode, inline: true },
            { name: 'Reminders', value: (updated.reminderMinutes || []).join(', ') || 'None', inline: true },
          ),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('scrimcancel')
      .setDescription('Cancel a scheduled scrim')
      .addStringOption((option) =>
        option.setName('scrim_id').setDescription('Scrim ID from /scrims').setRequired(true),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const scrimId = interaction.options.getString('scrim_id', true);
      const guildState = updateGuildState(interaction.guildId, (state) => {
        const before = state.scrims.length;
        state.scrims = state.scrims.filter((scrim) => scrim.id !== scrimId);
        if (state.scrims.length === before) {
          throw new Error('Scrim not found. Use `/scrims` to see the current list.');
        }
      });

      await upsertDashboard(interaction.guild, guildState);
      await interaction.reply({
        embeds: [baseEmbed('Scrim Cancelled', `Scrim \`${scrimId}\` has been removed.`)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('scrims')
      .setDescription('Show upcoming scheduled scrims'),
    async execute(interaction) {
      const guildState = getGuildState(interaction.guildId);
      const upcoming = guildState.scrims
        .filter((scrim) => new Date(scrim.startsAt).getTime() > Date.now())
        .sort((left, right) => new Date(left.startsAt) - new Date(right.startsAt))
        .slice(0, 10);

      const text = upcoming.length
        ? upcoming
            .map(
              (scrim, index) =>
                `${index + 1}. \`${scrim.id}\` | vs **${scrim.opponent}** | ${scrim.mode} | ${formatScrimTime(scrim.startsAt)}`,
            )
            .join('\n')
        : 'No upcoming scrims are scheduled yet.';

      await interaction.reply({
        embeds: [baseEmbed(`${config.clanName} Scrim Board`, text)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('tryout')
      .setDescription('Explain how players can try out for the clan'),
    async execute(interaction) {
      const status = config.tryoutsOpen ? 'OPEN' : 'CLOSED';
      const embed = baseEmbed(
        `${config.clanName} Tryouts`,
        `Tryouts are currently **${status}**.`,
      ).addFields(
        {
          name: 'Minimum Expectations',
          value: 'Strong communication, good map awareness, team-first attitude, and consistent activity.',
        },
        {
          name: 'How To Apply',
          value: 'Share your IGN, rank, role, region, device, and availability with staff.',
        },
        {
          name: 'Evaluation',
          value: 'Applicants are judged on comms, gunskill, movement, rotations, and mentality.',
        },
      );

      await interaction.reply({
        embeds: [embed],
        components: buildLinksRow(),
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('tryoutpanel')
      .setDescription('Post a button panel that opens private tryout tickets')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      updateGuildState(interaction.guildId, (guildState) => {
        guildState.tickets.panelChannelId = interaction.channelId;
      });

      await interaction.reply(buildTryoutPanel());
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('claimtryout')
      .setDescription('Claim the current tryout ticket for staff follow-up')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      const ownerId = resolveTicketOwnerId(interaction.channel);

      if (!ownerId) {
        await interaction.reply({
          content: 'This command only works inside a tryout ticket channel.',
          ephemeral: true,
        });
        return;
      }

      updateGuildState(interaction.guildId, (state) => {
        state.tickets.claims[interaction.channelId] = interaction.user.id;
      });

      await interaction.reply({
        embeds: [
          baseEmbed(
            'Tryout Claimed',
            `<@${interaction.user.id}> is now handling this application for <@${ownerId}>.`,
          ),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('rules')
      .setDescription('Show the server and clan rules'),
    async execute(interaction) {
      await interaction.reply({ embeds: [rulesEmbed()] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('announce')
      .setDescription('Post a Tryhard Esports announcement')
      .addStringOption((option) =>
        option
          .setName('title')
          .setDescription('Announcement title')
          .setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName('message')
          .setDescription('Announcement message')
          .setRequired(true),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const title = interaction.options.getString('title', true);
      const message = interaction.options.getString('message', true);

      await interaction.reply({
        embeds: [baseEmbed(title, message)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('reviewtryout')
      .setDescription('Approve, trial, or deny a tryout applicant')
      .addUserOption((option) =>
        option.setName('member').setDescription('Applicant to review').setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName('decision')
          .setDescription('Staff decision')
          .setRequired(true)
          .addChoices(
            { name: 'Accept', value: 'accept' },
            { name: 'Trial', value: 'trial' },
            { name: 'Deny', value: 'deny' },
          ),
      )
      .addStringOption((option) =>
        option.setName('notes').setDescription('Review notes').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      const member = await interaction.guild.members.fetch(
        interaction.options.getUser('member', true).id,
      );
      const decision = interaction.options.getString('decision', true);
      const notes = interaction.options.getString('notes') || 'No additional notes.';

      if (decision === 'trial' && config.trialRoleId) {
        await member.roles.add(config.trialRoleId).catch(() => null);
      }

      if (decision === 'accept') {
        if (config.trialRoleId) {
          await member.roles.remove(config.trialRoleId).catch(() => null);
        }
        if (config.memberRoleId) {
          await member.roles.add(config.memberRoleId).catch(() => null);
        }
      }

      if (decision === 'deny' && config.trialRoleId) {
        await member.roles.remove(config.trialRoleId).catch(() => null);
      }

      const decisionLabels = {
        accept: 'ACCEPTED',
        trial: 'PLACED ON TRIAL',
        deny: 'DENIED',
      };

      const announcement = baseEmbed(
        `${config.clanName} Tryout Review`,
        `<@${member.id}> has been **${decisionLabels[decision]}** by staff.`,
      ).addFields(
        { name: 'Reviewed By', value: `<@${interaction.user.id}>`, inline: true },
        { name: 'Decision', value: decisionLabels[decision], inline: true },
        { name: 'Notes', value: notes },
      );

      const announcementChannel = config.announcementsChannelId
        ? await interaction.guild.channels.fetch(config.announcementsChannelId).catch(() => null)
        : null;

      if (announcementChannel && announcementChannel.isTextBased()) {
        await announcementChannel.send({ embeds: [announcement] });
      }

      const guildState = getGuildState(interaction.guildId);
      await upsertDashboard(interaction.guild, guildState);
      await interaction.reply({ embeds: [announcement] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('match')
      .setDescription('Post a match, scrim, or tournament announcement')
      .addStringOption((option) =>
        option.setName('opponent').setDescription('Opponent name').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('time').setDescription('Match time').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('mode').setDescription('Mode or event type').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('notes').setDescription('Optional extra notes').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const opponent = interaction.options.getString('opponent', true);
      const time = interaction.options.getString('time', true);
      const mode = interaction.options.getString('mode', true);
      const notes = interaction.options.getString('notes');

      const embed = baseEmbed(
        `${config.clanName} Match Day`,
        `Locked in against **${opponent}**.`,
      ).addFields(
        { name: 'Event', value: mode, inline: true },
        { name: 'Time', value: time, inline: true },
        { name: 'Region', value: config.region, inline: true },
      );

      if (notes) {
        embed.addFields({ name: 'Notes', value: notes });
      }

      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('result')
      .setDescription('Record the result of a scrim, league match, or tournament set')
      .addStringOption((option) =>
        option.setName('opponent').setDescription('Opponent name').setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName('outcome')
          .setDescription('Did the team win or lose?')
          .setRequired(true)
          .addChoices(
            { name: 'Win', value: 'win' },
            { name: 'Loss', value: 'loss' },
          ),
      )
      .addStringOption((option) =>
        option.setName('score').setDescription('Series score, e.g. 3-1').setRequired(true),
      )
      .addUserOption((option) =>
        option.setName('mvp').setDescription('Match MVP').setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName('lineup')
          .setDescription('Comma-separated player mentions who played the match')
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName('stats')
          .setDescription('Format: @player:kills:deaths:objectiveMinutes, comma-separated')
          .setRequired(false),
      )
      .addStringOption((option) =>
        option.setName('notes').setDescription('Extra context or recap').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const opponent = interaction.options.getString('opponent', true);
      const outcome = interaction.options.getString('outcome', true);
      const score = interaction.options.getString('score', true);
      const mvpUser = interaction.options.getUser('mvp');
      const lineupInput = interaction.options.getString('lineup');
      const statsInput = interaction.options.getString('stats');
      const notes = interaction.options.getString('notes') || 'No recap added.';
      const lineupIds = lineupInput
        ? Array.from(new Set((lineupInput.match(/\d{17,20}/g) || [])))
        : [];

      let statLines = [];

      if (statsInput) {
        try {
          statLines = parseStatsInput(statsInput);
        } catch (error) {
          await interaction.reply({
            content: error.message,
            ephemeral: true,
          });
          return;
        }
      }

      const guildState = updateGuildState(interaction.guildId, (state) => {
        if (outcome === 'win') {
          state.stats.record.wins += 1;
        } else {
          state.stats.record.losses += 1;
        }

        const matchEntry = {
          opponent,
          outcome,
          score,
          notes,
          mvpId: mvpUser?.id || null,
          lineupIds,
          statLines,
          recordedBy: interaction.user.id,
          recordedAt: new Date().toISOString(),
        };

        state.stats.matches.unshift(matchEntry);
        state.stats.matches = state.stats.matches.slice(0, 20);

        for (const memberId of lineupIds) {
          const playerStats = getPlayerStats(state, memberId);
          playerStats.matchesPlayed += 1;
          playerStats.attendanceCount += 1;
          if (outcome === 'win') {
            playerStats.wins += 1;
          } else {
            playerStats.losses += 1;
          }
        }

        for (const statLine of statLines) {
          const playerStats = getPlayerStats(state, statLine.memberId);
          playerStats.kills += statLine.kills;
          playerStats.deaths += statLine.deaths;
          playerStats.objectiveTime += statLine.objectiveTime;
        }

        if (mvpUser) {
          const mvpStats = getPlayerStats(state, mvpUser.id);
          mvpStats.mvpCount += 1;
        }
      });

      const embed = baseEmbed(
        `${config.clanName} Match Result`,
        `${outcome === 'win' ? 'Victory secured' : 'Tough loss'} against **${opponent}**.`,
      ).addFields(
        { name: 'Score', value: score, inline: true },
        { name: 'Result', value: outcome.toUpperCase(), inline: true },
        { name: 'Team Record', value: formatTeamRecord(guildState.stats.record), inline: true },
      );

      if (mvpUser) {
        embed.addFields({ name: 'MVP', value: `<@${mvpUser.id}>`, inline: true });
      }

      if (lineupIds.length) {
        embed.addFields({
          name: 'Lineup',
          value: lineupIds.map((memberId) => `<@${memberId}>`).join(', '),
        });
      }

      if (statLines.length) {
        embed.addFields({
          name: 'Player Stats',
          value: statLines
            .map(
              (statLine) =>
                `<@${statLine.memberId}> | ${statLine.kills}/${statLine.deaths} | OBJ ${formatDecimal(statLine.objectiveTime)}m`,
            )
            .join('\n'),
        });
      }

      embed.addFields({ name: 'Notes', value: notes });

      const announcementChannel = config.announcementsChannelId
        ? await interaction.guild.channels.fetch(config.announcementsChannelId).catch(() => null)
        : null;

      if (announcementChannel && announcementChannel.isTextBased()) {
        await announcementChannel.send({ embeds: [embed] });
      }

      await upsertDashboard(interaction.guild, guildState);
      await interaction.reply({ embeds: [embed] });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('playercard')
      .setDescription('Create a player card for a member')
      .addUserOption((option) =>
        option.setName('member').setDescription('Clan member').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('ign').setDescription('In-game name').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('role').setDescription('Main role').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('rank').setDescription('Current rank').setRequired(true),
      ),
    async execute(interaction) {
      const member = await interaction.guild.members.fetch(
        interaction.options.getUser('member', true).id,
      );
      const ign = interaction.options.getString('ign', true);
      const role = interaction.options.getString('role', true);
      const rank = interaction.options.getString('rank', true);

      await interaction.reply({
        embeds: [buildPlayerCardEmbed({ member, ign, role, rank })],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('playerstats')
      .setDescription('Show a player MVP and match record snapshot')
      .addUserOption((option) =>
        option.setName('member').setDescription('Player to inspect').setRequired(true),
      ),
    async execute(interaction) {
      const member = await interaction.guild.members.fetch(
        interaction.options.getUser('member', true).id,
      );
      const guildState = getGuildState(interaction.guildId);
      const stats = guildState.stats.players[member.id] || {
        mvpCount: 0,
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        kills: 0,
        deaths: 0,
        objectiveTime: 0,
        attendanceCount: 0,
      };
      const kd = stats.deaths > 0 ? stats.kills / stats.deaths : stats.kills;
      const avgObjective =
        stats.matchesPlayed > 0 ? stats.objectiveTime / stats.matchesPlayed : 0;

      await interaction.reply({
        embeds: [
          baseEmbed(`${member.displayName} Stats`, 'Competitive snapshot for Tryhard Esports')
            .setThumbnail(member.displayAvatarURL())
            .addFields(
              { name: 'Matches Played', value: String(stats.matchesPlayed), inline: true },
              { name: 'MVP Awards', value: String(stats.mvpCount), inline: true },
              { name: 'Player Record', value: `${stats.wins}W - ${stats.losses}L`, inline: true },
              { name: 'Kills', value: String(stats.kills), inline: true },
              { name: 'Deaths', value: String(stats.deaths), inline: true },
              { name: 'K/D', value: formatDecimal(kd), inline: true },
              {
                name: 'Objective Time',
                value: `${formatDecimal(stats.objectiveTime)}m total`,
                inline: true,
              },
              {
                name: 'Avg OBJ / Match',
                value: `${formatDecimal(avgObjective)}m`,
                inline: true,
              },
              { name: 'Attendance', value: String(stats.attendanceCount), inline: true },
              { name: 'Team Record', value: formatTeamRecord(guildState.stats.record), inline: true },
            ),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('addpoints')
      .setDescription('Add activity points to a player')
      .addUserOption((option) =>
        option.setName('member').setDescription('Member to reward').setRequired(true),
      )
      .addIntegerOption((option) =>
        option.setName('amount').setDescription('Points to add').setRequired(true),
      )
      .addStringOption((option) =>
        option.setName('reason').setDescription('Why they earned it').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const member = interaction.options.getUser('member', true);
      const amount = interaction.options.getInteger('amount', true);
      const reason = interaction.options.getString('reason') || 'Clan activity';

      const guildState = updateGuildState(interaction.guildId, (state) => {
        state.points[member.id] = (state.points[member.id] || 0) + amount;
      });

      await interaction.reply({
        embeds: [
          baseEmbed(
            'Activity Updated',
            `<@${member.id}> earned **${amount}** points for ${reason}.`,
          ).addFields({
            name: 'New Total',
            value: String(guildState.points[member.id]),
            inline: true,
          }),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('leaderboard')
      .setDescription('Show the most active members in the clan'),
    async execute(interaction) {
      const guildState = getGuildState(interaction.guildId);
      const leaders = Object.entries(guildState.points)
        .sort(([, left], [, right]) => right - left)
        .slice(0, 10);

      const value = leaders.length
        ? leaders
            .map(([memberId, points], index) => `${index + 1}. <@${memberId}> - ${points} pts`)
            .join('\n')
        : 'No activity points have been awarded yet.';

      await interaction.reply({
        embeds: [baseEmbed(`${config.clanName} Leaderboard`, value)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('record')
      .setDescription('Show the team win-loss record and latest results'),
    async execute(interaction) {
      const guildState = getGuildState(interaction.guildId);
      const recentMatches = guildState.stats.matches.slice(0, 5);
      const summary = recentMatches.length
        ? recentMatches
            .map((match, index) => {
              const mvpText = match.mvpId ? ` | MVP: <@${match.mvpId}>` : '';
              return `${index + 1}. ${match.outcome.toUpperCase()} vs ${match.opponent} (${match.score})${mvpText}`;
            })
            .join('\n')
        : 'No match results have been recorded yet.';

      await interaction.reply({
        embeds: [
          baseEmbed(
            `${config.clanName} Team Record`,
            `Current record: **${formatTeamRecord(guildState.stats.record)}**`,
          ).addFields({ name: 'Recent Results', value: summary }),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('mvpleaderboard')
      .setDescription('Show who has earned the most MVP awards'),
    async execute(interaction) {
      const guildState = getGuildState(interaction.guildId);
      const leaders = Object.entries(guildState.stats.players)
        .sort(([, left], [, right]) => right.mvpCount - left.mvpCount)
        .slice(0, 10);

      const text = leaders.length
        ? leaders
            .map(
              ([memberId, stats], index) =>
                `${index + 1}. <@${memberId}> - ${stats.mvpCount} MVPs, ${stats.matchesPlayed} matches`,
            )
            .join('\n')
        : 'No MVP awards have been recorded yet.';

      await interaction.reply({
        embeds: [baseEmbed(`${config.clanName} MVP Board`, text)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('statleaderboard')
      .setDescription('Show top players by KD, kills, or objective time')
      .addStringOption((option) =>
        option
          .setName('category')
          .setDescription('Which stat to rank by')
          .setRequired(true)
          .addChoices(
            { name: 'Kills', value: 'kills' },
            { name: 'K/D', value: 'kd' },
            { name: 'Objective Time', value: 'objective' },
            { name: 'Attendance', value: 'attendance' },
          ),
      ),
    async execute(interaction) {
      const category = interaction.options.getString('category', true);
      const guildState = getGuildState(interaction.guildId);
      const players = Object.entries(guildState.stats.players);

      const ranked = players
        .map(([memberId, stats]) => {
          let score = 0;
          let label = '';

          if (category === 'kills') {
            score = stats.kills;
            label = `${stats.kills} kills`;
          } else if (category === 'kd') {
            score = stats.deaths > 0 ? stats.kills / stats.deaths : stats.kills;
            label = `${formatDecimal(score)} K/D`;
          } else if (category === 'objective') {
            score = stats.objectiveTime;
            label = `${formatDecimal(stats.objectiveTime)}m OBJ`;
          } else {
            score = stats.attendanceCount;
            label = `${stats.attendanceCount} matches`;
          }

          return { memberId, score, label };
        })
        .sort((left, right) => right.score - left.score)
        .slice(0, 10);

      const text = ranked.length
        ? ranked.map((entry, index) => `${index + 1}. <@${entry.memberId}> - ${entry.label}`).join('\n')
        : 'No player stats have been recorded yet.';

      await interaction.reply({
        embeds: [baseEmbed(`${config.clanName} ${category.toUpperCase()} Board`, text)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('syncroles')
      .setDescription('Sync Discord roles from the saved roster')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      const guildState = getGuildState(interaction.guildId);

      for (const rosterEntry of guildState.roster) {
        await syncMemberRosterRoles(interaction.guild, rosterEntry);
      }

      await interaction.reply({
        embeds: [baseEmbed('Roles Synced', `Roster roles have been synced for ${guildState.roster.length} players.`)],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('dashboardpost')
      .setDescription('Post or refresh the live org dashboard in this channel')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const guildState = updateGuildState(interaction.guildId, (state) => {
        state.dashboard.channelId = interaction.channelId;
      });
      await upsertDashboard(interaction.guild, guildState);
      await interaction.reply({
        embeds: [baseEmbed('Dashboard Ready', 'The live org dashboard has been posted and will refresh automatically.')],
        ephemeral: true,
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('closeticket')
      .setDescription('Close the current tryout ticket')
      .addStringOption((option) =>
        option.setName('reason').setDescription('Why the ticket is being closed').setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      const ownerId = resolveTicketOwnerId(interaction.channel);

      if (!ownerId) {
        await interaction.reply({
          content: 'This command only works inside a tryout ticket channel.',
          ephemeral: true,
        });
        return;
      }

      const reason = interaction.options.getString('reason') || 'Review completed';

      updateGuildState(interaction.guildId, (state) => {
        state.tickets.ticketChannelIds = state.tickets.ticketChannelIds.filter(
          (channelId) => channelId !== interaction.channelId,
        );
        delete state.tickets.claims[interaction.channelId];
      });

      await interaction.channel.permissionOverwrites.edit(ownerId, {
        ViewChannel: false,
      });

      await interaction.channel.setName(
        `closed-${interaction.channel.name.replace(/^tryout-/, '').slice(0, 80)}`,
      );

      await interaction.reply({
        embeds: [
          baseEmbed(
            'Ticket Closed',
            `This tryout ticket has been closed by <@${interaction.user.id}>.`,
          ).addFields({ name: 'Reason', value: reason }),
        ],
      });
    },
  },
  {
    data: new SlashCommandBuilder()
      .setName('starboard')
      .setDescription('Configure the highlight channel for starred clips and messages')
      .addChannelOption((option) =>
        option
          .setName('channel')
          .setDescription('Channel to post highlights into')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      )
      .addIntegerOption((option) =>
        option
          .setName('threshold')
          .setDescription('How many stars are needed')
          .setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      const channel = interaction.options.getChannel('channel', true);
      const threshold =
        interaction.options.getInteger('threshold') || config.starboardThreshold || 3;

      updateGuildState(interaction.guildId, (state) => {
        state.starboard.channelId = channel.id;
        state.starboard.threshold = threshold;
      });

      await interaction.reply({
        embeds: [
          baseEmbed(
            'Starboard Ready',
            `Highlights will now be posted in <#${channel.id}> after **${threshold}** ${config.starboardEmoji} reactions.`,
          ),
        ],
      });
    },
  },
];

module.exports = {
  commands,
  commandData: commands.map((command) => command.data.toJSON()),
  buildApplicationModal,
  buildDashboardEmbeds,
  buildTryoutPanel,
  baseEmbed,
  buildRosterEmbed,
  findScrim,
  resolveTicketOwnerId,
  syncMemberRosterRoles,
  upsertDashboard,
};
