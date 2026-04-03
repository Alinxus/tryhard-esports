require('dotenv').config();

const parseHexColor = (value, fallback) => {
  if (!value) {
    return fallback;
  }

  const normalized = value.replace('#', '');
  const parsed = Number.parseInt(normalized, 16);

  return Number.isNaN(parsed) ? fallback : parsed;
};

const truthy = (value, fallback = false) => {
  if (value == null || value === '') {
    return fallback;
  }

  return ['true', '1', 'yes', 'on'].includes(String(value).toLowerCase());
};

const config = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.DISCORD_CLIENT_ID,
  guildId: process.env.DISCORD_GUILD_ID,
  publicKey: process.env.DISCORD_PUBLIC_KEY,
  clientSecret: process.env.DISCORD_CLIENT_SECRET,
  clanName: process.env.CLAN_NAME || 'Tryhard Esports',
  clanTag: process.env.CLAN_TAG || 'TH',
  gameTitle: process.env.GAME_TITLE || 'Call of Duty: Mobile',
  commandPrefix: process.env.COMMAND_PREFIX || '/',
  tryoutsOpen: truthy(process.env.TRYOUTS_OPEN, true),
  leaderName: process.env.LEADER_NAME || 'Clan Leader',
  region: process.env.REGION || 'Global',
  primaryColor: parseHexColor(process.env.PRIMARY_COLOR, 0xe63946),
  websiteUrl: process.env.WEBSITE_URL || '',
  discordInviteUrl: process.env.DISCORD_INVITE_URL || '',
  tiktokUrl: process.env.TIKTOK_URL || '',
  youtubeUrl: process.env.YOUTUBE_URL || '',
  instagramUrl: process.env.INSTAGRAM_URL || '',
  starboardEmoji: process.env.STARBOARD_EMOJI || '⭐',
  starboardThreshold: Number.parseInt(process.env.STARBOARD_THRESHOLD || '3', 10),
  staffRoleId: process.env.STAFF_ROLE_ID || '',
  tryoutCategoryId: process.env.TRYOUT_CATEGORY_ID || '',
  trialRoleId: process.env.TRIAL_ROLE_ID || '',
  memberRoleId: process.env.MEMBER_ROLE_ID || '',
  captainRoleId: process.env.CAPTAIN_ROLE_ID || '',
  announcementsChannelId: process.env.ANNOUNCEMENTS_CHANNEL_ID || '',
  dashboardChannelId: process.env.DASHBOARD_CHANNEL_ID || '',
};

module.exports = config;
