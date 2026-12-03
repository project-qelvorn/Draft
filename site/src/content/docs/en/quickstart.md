---
title: Quick Start
description: The shortest path from installation to a working /ping
---

The shortest path from installation to a working `/ping`, about five minutes.

> This quick start can also be generated with the scaffolder: `npm create @qelvorn/draft`. The `examples/basic-bot` in the repository has the same structure.

### 1. Create the project and install

Requires **Node.js 24.17.0 or later**.

```bash
mkdir my-bot && cd my-bot
npm init -y
npm pkg set type=module
npm install @qelvorn/draft discord.js
npm install -D tsx typescript @types/node dotenv
npm pkg set scripts.start="tsx src/index.ts" scripts.deploy="tsx src/index.ts --deploy" scripts.dev="tsx watch src/index.ts"
```

You also need a `tsconfig.json` (type checking will not pass without these settings):

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["src"]
}
```

Create a bot in the Discord Developer Portal and note its token and application ID (CLIENT_ID).

### 2. Layout

```
my-bot/
├── .env
└── src/
    ├── index.ts
    ├── commands/
    │   └── utility/
    │       └── ping.ts
    ├── events/
    │   └── ready.ts   (optional; works without it)
    ├── shared/        (a suggested home for shared guards/middleware; optional)
    └── tasks/         (for background tasks; created even when empty)
```

### 3. Add `.env`

```dotenv
DISCORD_TOKEN=your bot token
DISCORD_CLIENT_ID=your application ID
DISCORD_GUILD_ID=development server ID (optional; makes registration apply instantly)
```

### 4. Add a command (`src/commands/utility/ping.ts`)

```ts
import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '@qelvorn/draft';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check the bot latency'),
  async execute(interaction) {
    await interaction.reply('Pong!');
  },
});
```

File placement is all there is to loading. Category subfolders are optional and may nest to any depth.

Events work the same way with `defineEvent`, placed in the events directory (optional; `ready.ts` alone is enough for a minimal bot):

```ts
import { Events } from 'discord.js';
import { defineEvent } from '@qelvorn/draft';

export default defineEvent({
  name: Events.ClientReady,
  once: true,
  execute(client) {
    console.log(`Logged in as ${client.user?.tag}`);
  },
});
```

### 5. Write the entry point (`src/index.ts`)

Registration (with `--deploy`) and startup in a single minimal file:

```ts
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFramework, deployCommands } from '@qelvorn/draft';

const baseDir = path.dirname(fileURLToPath(import.meta.url));
const token = process.env.DISCORD_TOKEN!;
const commandsDir = path.join(baseDir, 'commands');

if (process.argv.includes('--deploy')) {
  const count = await deployCommands({
    token,
    clientId: process.env.DISCORD_CLIENT_ID!,
    guildId: process.env.DISCORD_GUILD_ID, // omit for global registration (takes time to propagate)
    commandsDir,
  });
  console.log(`Registered ${count} commands`);
  process.exit(0);
}

const app = createFramework({
  token,
  intents: ['Guilds'],
  commandsDir,
  eventsDir: path.join(baseDir, 'events'),
  tasksDir: path.join(baseDir, 'tasks'),
});

try {
  await app.start();
} catch (err) {
  console.error('[FATAL] Startup failed:', err);
  process.exit(1);
}
```

### 6. Register and start

```bash
npm run deploy  # register the slash commands with Discord
npm start       # start the bot
```

During development, `npm run dev` watches your files and restarts automatically (re-login takes a few seconds).

Run `/ping` in Discord; if it replies `Pong!`, you are done. If startup fails (for example, a wrong token), the process prints `[FATAL] Startup failed:` and exits. For a larger layout, see `examples/basic-bot`.
