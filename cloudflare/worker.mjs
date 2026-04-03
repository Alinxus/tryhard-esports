import { Container, getContainer } from '@cloudflare/containers';

export class DiscordBotContainer extends Container {
  defaultPort = 8080;

  envVars = {
    DISCORD_TOKEN: this.env.DISCORD_TOKEN,
    DISCORD_CLIENT_ID: this.env.DISCORD_CLIENT_ID,
    DISCORD_GUILD_ID: this.env.DISCORD_GUILD_ID,
    DISCORD_PUBLIC_KEY: this.env.DISCORD_PUBLIC_KEY,
    DISCORD_CLIENT_SECRET: this.env.DISCORD_CLIENT_SECRET,
    CLAN_NAME: this.env.CLAN_NAME,
    CLAN_TAG: this.env.CLAN_TAG,
    GAME_TITLE: this.env.GAME_TITLE,
    COMMAND_PREFIX: this.env.COMMAND_PREFIX,
    TRYOUTS_OPEN: this.env.TRYOUTS_OPEN,
    LEADER_NAME: this.env.LEADER_NAME,
    REGION: this.env.REGION,
    PRIMARY_COLOR: this.env.PRIMARY_COLOR,
    WEBSITE_URL: this.env.WEBSITE_URL,
    DISCORD_INVITE_URL: this.env.DISCORD_INVITE_URL,
    TIKTOK_URL: this.env.TIKTOK_URL,
    YOUTUBE_URL: this.env.YOUTUBE_URL,
    INSTAGRAM_URL: this.env.INSTAGRAM_URL,
    STARBOARD_EMOJI: this.env.STARBOARD_EMOJI,
    STARBOARD_THRESHOLD: this.env.STARBOARD_THRESHOLD,
    STAFF_ROLE_ID: this.env.STAFF_ROLE_ID,
    TRYOUT_CATEGORY_ID: this.env.TRYOUT_CATEGORY_ID,
    TRIAL_ROLE_ID: this.env.TRIAL_ROLE_ID,
    MEMBER_ROLE_ID: this.env.MEMBER_ROLE_ID,
    CAPTAIN_ROLE_ID: this.env.CAPTAIN_ROLE_ID,
    ANNOUNCEMENTS_CHANNEL_ID: this.env.ANNOUNCEMENTS_CHANNEL_ID,
    DASHBOARD_CHANNEL_ID: this.env.DASHBOARD_CHANNEL_ID,
    HEALTH_PORT: '8080',
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const container = getContainer(env.DISCORD_BOT, 'discord-bot');

    if (url.pathname === '/health') {
      return container.fetch('http://container/health');
    }

    if (url.pathname === '/boot') {
      return container.fetch('http://container/boot');
    }

    return new Response(
      JSON.stringify({
        ok: true,
        service: 'tryhard-esports-bot',
        routes: ['/health', '/boot'],
      }),
      {
        headers: {
          'content-type': 'application/json',
        },
      },
    );
  },
};
