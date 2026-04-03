const {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
  OverwriteType,
  Partials,
} = require('discord.js');
const config = require('./config');
const {
  baseEmbed,
  buildApplicationModal,
  findScrim,
  commands,
} = require('./commands');
const { getGuildState, updateGuildState } = require('./storage');

if (!config.token) {
  throw new Error('Missing DISCORD_TOKEN in your environment.');
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

const commandMap = new Map(commands.map((command) => [command.data.name, command]));
const scrimTimers = new Map();

const sendScrimReminder = async (clientInstance, guildId, scrim, minutesBefore) => {
  const guild = await clientInstance.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    return;
  }

  const channel = await guild.channels.fetch(scrim.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return;
  }

  const message =
    minutesBefore === 0
      ? `Scrim time is live. ${config.clanTag} is up against **${scrim.opponent}** right now.`
      : `Countdown: **${minutesBefore} minutes** until ${config.clanTag} faces **${scrim.opponent}**.`;

  const embed = baseEmbed(`${config.clanName} Scrim Reminder`, message).addFields(
    { name: 'Starts', value: `<t:${Math.floor(new Date(scrim.startsAt).getTime() / 1000)}:F>` },
    { name: 'Mode', value: scrim.mode, inline: true },
  );

  if (scrim.notes) {
    embed.addFields({ name: 'Notes', value: scrim.notes });
  }

  await channel.send({ embeds: [embed] }).catch(() => null);
};

const scheduleScrimTimers = (clientInstance, guildId, scrim) => {
  const existing = scrimTimers.get(scrim.id) || [];
  for (const timer of existing) {
    clearTimeout(timer);
  }

  const timers = [];
  const startsAtMs = new Date(scrim.startsAt).getTime();
  const reminderMinutes = [...new Set([...(scrim.reminderMinutes || []), 0])];

  for (const minutesBefore of reminderMinutes) {
    const delay = startsAtMs - Date.now() - minutesBefore * 60 * 1000;
    if (delay <= 0 || delay > 2147483647) {
      continue;
    }

    const timer = setTimeout(() => {
      sendScrimReminder(clientInstance, guildId, scrim, minutesBefore);
    }, delay);

    timers.push(timer);
  }

  scrimTimers.set(scrim.id, timers);
};

const restoreScrimTimers = (clientInstance) => {
  for (const guild of clientInstance.guilds.cache.values()) {
    const guildState = getGuildState(guild.id);
    for (const scrim of guildState.scrims) {
      if (new Date(scrim.startsAt).getTime() > Date.now()) {
        scheduleScrimTimers(clientInstance, guild.id, scrim);
      }
    }
  }
};

client.once(Events.ClientReady, (readyClient) => {
  console.log(`${readyClient.user.tag} is online for ${config.clanName}.`);
  restoreScrimTimers(readyClient);
});

client.on(Events.MessageCreate, (message) => {
  if (!message.guild || message.author.bot) {
    return;
  }

  updateGuildState(message.guild.id, (state) => {
    state.points[message.author.id] = (state.points[message.author.id] || 0) + 1;
  });
});

client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) {
    return;
  }

  const safeReaction = reaction.partial ? await reaction.fetch() : reaction;
  const message = safeReaction.message.partial
    ? await safeReaction.message.fetch()
    : safeReaction.message;

  if (!message.guild || message.author.bot) {
    return;
  }

  if (safeReaction.emoji.name !== config.starboardEmoji) {
    return;
  }

  const guildState = getGuildState(message.guild.id);
  const channelId = guildState.starboard.channelId;
  const threshold = guildState.starboard.threshold || config.starboardThreshold || 3;

  if (!channelId || safeReaction.count < threshold) {
    return;
  }

  const starboardChannel = await message.guild.channels.fetch(channelId).catch(() => null);

  if (!starboardChannel || !starboardChannel.isTextBased()) {
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(config.primaryColor)
    .setAuthor({
      name: message.member?.displayName || message.author.username,
      iconURL: message.author.displayAvatarURL(),
    })
    .setDescription(message.content || '*Attachment / clip highlight*')
    .addFields(
      { name: 'Channel', value: `<#${message.channelId}>`, inline: true },
      { name: 'Stars', value: String(safeReaction.count), inline: true },
    )
    .setFooter({ text: `${config.clanName} highlight board` })
    .setTimestamp(message.createdAt);

  const firstAttachment = message.attachments.first();

  if (firstAttachment?.contentType?.startsWith('image/')) {
    embed.setImage(firstAttachment.url);
  }

  const existingPostId = guildState.starboard.posts[message.id];

  if (existingPostId) {
    const existingPost = await starboardChannel.messages.fetch(existingPostId).catch(() => null);

    if (existingPost) {
      await existingPost.edit({
        content: `${config.starboardEmoji} **${safeReaction.count}** | [Jump to message](${message.url})`,
        embeds: [embed],
      });
      return;
    }
  }

  const sent = await starboardChannel.send({
    content: `${config.starboardEmoji} **${safeReaction.count}** | [Jump to message](${message.url})`,
    embeds: [embed],
  });

  updateGuildState(message.guild.id, (state) => {
    state.starboard.posts[message.id] = sent.id;
  });
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isButton()) {
    if (interaction.customId === 'tryout_open_ticket') {
      await interaction.showModal(buildApplicationModal());
      return;
    }

    return;
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId !== 'tryout_application_modal') {
      return;
    }

    const guildState = getGuildState(interaction.guildId);
    const existingChannelId = guildState.tickets.ticketChannelIds.find((ticketChannelId) =>
      interaction.guild.channels.cache.get(ticketChannelId)?.topic?.includes(interaction.user.id),
    );

    if (existingChannelId) {
      await interaction.reply({
        content: `You already have an open application room: <#${existingChannelId}>`,
        ephemeral: true,
      });
      return;
    }

    const everyoneRole = interaction.guild.roles.everyone;
    const staffRoleId = config.staffRoleId;
    const overwrites = [
      {
        id: everyoneRole.id,
        deny: [PermissionFlagsBits.ViewChannel],
        type: OverwriteType.Role,
      },
      {
        id: interaction.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
        type: OverwriteType.Member,
      },
      {
        id: client.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ReadMessageHistory,
        ],
        type: OverwriteType.Member,
      },
    ];

    if (staffRoleId) {
      overwrites.push({
        id: staffRoleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
        ],
        type: OverwriteType.Role,
      });
    }

    const channel = await interaction.guild.channels.create({
      name: `tryout-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, ''),
      type: ChannelType.GuildText,
      parent: config.tryoutCategoryId || null,
      topic: `Tryout ticket for ${interaction.user.tag} (${interaction.user.id})`,
      permissionOverwrites: overwrites,
    });

    updateGuildState(interaction.guildId, (state) => {
      state.tickets.ticketChannelIds.push(channel.id);
    });

    const ign = interaction.fields.getTextInputValue('ign');
    const rank = interaction.fields.getTextInputValue('rank');
    const role = interaction.fields.getTextInputValue('role');
    const regionDevice = interaction.fields.getTextInputValue('region_device');
    const availability = interaction.fields.getTextInputValue('availability');

    await channel.send({
      content: `<@${interaction.user.id}> ${config.staffRoleId ? `<@&${config.staffRoleId}>` : ''}`,
      embeds: [
        baseEmbed(
          `${config.clanName} Application`,
          `New join application from <@${interaction.user.id}>.`,
        ).addFields(
          { name: 'IGN', value: ign, inline: true },
          { name: 'Rank', value: rank, inline: true },
          { name: 'Role', value: role, inline: true },
          { name: 'Region / Device', value: regionDevice },
          { name: 'Availability / Pitch', value: availability },
          { name: 'Staff Flow', value: 'Use `/claimtryout`, `/reviewtryout`, and `/closeticket` here.' },
        ),
      ],
    });

    await interaction.reply({
      content: `Your application is in. Staff can now review it here: <#${channel.id}>`,
      ephemeral: true,
    });
    return;
  }

  if (!interaction.isChatInputCommand()) {
    return;
  }

  if (interaction.commandName === 'scrimschedule') {
    try {
      await commandMap.get(interaction.commandName).execute(interaction);
      const guildState = getGuildState(interaction.guildId);
      const latestScrim = guildState.scrims[0];
      if (latestScrim) {
        scheduleScrimTimers(client, interaction.guildId, latestScrim);
      }
    } catch (error) {
      console.error(`Command "${interaction.commandName}" failed:`, error);

      const payload = {
        content: error.message || 'Something went wrong while running that command.',
        ephemeral: true,
      };

      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    }
    return;
  }

  if (interaction.commandName === 'scrimedit') {
    try {
      const scrimId = interaction.options.getString('scrim_id', true);
      await commandMap.get(interaction.commandName).execute(interaction);
      const guildState = getGuildState(interaction.guildId);
      const updatedScrim = findScrim(guildState, scrimId);
      if (updatedScrim) {
        scheduleScrimTimers(client, interaction.guildId, updatedScrim);
      }
    } catch (error) {
      console.error(`Command "${interaction.commandName}" failed:`, error);
      const payload = {
        content: error.message || 'Something went wrong while running that command.',
        ephemeral: true,
      };
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    }
    return;
  }

  if (interaction.commandName === 'scrimcancel') {
    const scrimId = interaction.options.getString('scrim_id', true);
    const existingTimers = scrimTimers.get(scrimId) || [];
    for (const timer of existingTimers) {
      clearTimeout(timer);
    }
    scrimTimers.delete(scrimId);
  }

  const command = commandMap.get(interaction.commandName);

  if (!command) {
    await interaction.reply({
      content: 'That command is not registered on this bot.',
      ephemeral: true,
    });
    return;
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    console.error(`Command "${interaction.commandName}" failed:`, error);

    const payload = {
      content: error.message || 'Something went wrong while running that command.',
      ephemeral: true,
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload);
      return;
    }

    await interaction.reply(payload);
  }
});

client.login(config.token);
