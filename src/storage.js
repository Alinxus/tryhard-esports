const fs = require('node:fs');
const path = require('node:path');

const dataDir = path.join(__dirname, '..', 'data');
const statePath = path.join(dataDir, 'server-state.json');

const defaultState = {
  guilds: {},
};

const createGuildState = () => ({
  points: {},
  stats: {
    record: {
      wins: 0,
      losses: 0,
    },
    players: {},
    matches: [],
  },
  roster: [],
  scrims: [],
  dashboard: {
    channelId: '',
    messageId: '',
  },
  starboard: {
    channelId: '',
    threshold: 3,
    posts: {},
  },
  tickets: {
    panelChannelId: '',
    ticketChannelIds: [],
    claims: {},
  },
});

const normalizeGuildState = (guildState) => {
  guildState.points ||= {};
  guildState.stats ||= {};
  guildState.stats.record ||= { wins: 0, losses: 0 };
  guildState.stats.players ||= {};
  guildState.stats.matches ||= [];
  guildState.roster ||= [];
  guildState.scrims ||= [];
  guildState.dashboard ||= {};
  guildState.dashboard.channelId ||= '';
  guildState.dashboard.messageId ||= '';
  guildState.starboard ||= {};
  guildState.starboard.channelId ||= '';
  guildState.starboard.threshold ||= 3;
  guildState.starboard.posts ||= {};
  guildState.tickets ||= {};
  guildState.tickets.panelChannelId ||= '';
  guildState.tickets.ticketChannelIds ||= [];
  guildState.tickets.claims ||= {};

  return guildState;
};

const ensureStateFile = () => {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (!fs.existsSync(statePath)) {
    fs.writeFileSync(statePath, JSON.stringify(defaultState, null, 2));
  }
};

const readState = () => {
  ensureStateFile();

  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch (error) {
    console.error('Failed to read state file, resetting storage.', error);
    fs.writeFileSync(statePath, JSON.stringify(defaultState, null, 2));
    return structuredClone(defaultState);
  }
};

const writeState = (state) => {
  ensureStateFile();
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
};

const getGuildState = (guildId) => {
  const state = readState();

  if (!state.guilds[guildId]) {
    state.guilds[guildId] = createGuildState();
    writeState(state);
  }

  normalizeGuildState(state.guilds[guildId]);

  return state.guilds[guildId];
};

const updateGuildState = (guildId, updater) => {
  const state = readState();

  if (!state.guilds[guildId]) {
    state.guilds[guildId] = createGuildState();
  }

  normalizeGuildState(state.guilds[guildId]);

  updater(state.guilds[guildId]);
  writeState(state);
  return state.guilds[guildId];
};

module.exports = {
  createGuildState,
  getGuildState,
  normalizeGuildState,
  updateGuildState,
};
