const { REST, Routes } = require('discord.js');
const config = require('./config');
const { commandData } = require('./commands');

if (!config.token || !config.clientId) {
  throw new Error('Missing DISCORD_TOKEN or DISCORD_CLIENT_ID in your environment.');
}

const rest = new REST({ version: '10' }).setToken(config.token);

const deploy = async () => {
  const route = config.guildId
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);

  await rest.put(route, { body: commandData });

  const scope = config.guildId ? `guild ${config.guildId}` : 'globally';
  console.log(`Deployed ${commandData.length} commands to ${scope}.`);
};

deploy().catch((error) => {
  console.error('Failed to deploy commands:', error);
  process.exitCode = 1;
});
