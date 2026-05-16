# pi-agent-core-browser-skills

Browser-compatible SKILL dynamic loading system for pi-agent-core.

## Features

- **Dynamic Skill Loading** - Load skills from remote URLs at runtime
- **Browser Compatible** - Works in browser environments with UMD/ESM/CJS builds
- **Skill Registry** - Central registry for managing available skills
- **Version Management** - Track and update skill versions
- **Local Storage** - Cache skills in browser storage for offline use
- **Context Compression** - Compress skill context to fit token limits
- **Tool Engine** - Execute skill tools with unified interface

## Modules

| Module | Description |
|--------|-------------|
| `registry` | Central skill registry for listing/enabling/disabling skills |
| `loader` | Load skills from URLs, GitHub, or local sources |
| `engine` | Execute skill tools and handle invocations |
| `storage` | Browser storage adapter with version checking |
| `parser` | Parse SKILL.md files |
| `compressor` | Context compression for token limit management |

## Installation

```bash
npm install pi-agent-core-browser-skills
```

## Usage

```typescript
import { createSkillSystem } from 'pi-agent-core-browser-skills';

const system = createSkillSystem({
  sources: {
    sources: [
      { name: 'clawhub', baseUrl: 'https://clawhub.ai/skills' },
    ],
  },
});

// Load a skill
await system.loadSkill('github');

// Search skills
const results = system.search('github');

// Execute a skill tool
const result = await system.engine.executeTool('invoke_skill_github', {
  action: 'info'
});
```

## API

### createSkillSystem(options?)

Create a complete skill system with all components wired up.

### system.loadSkill(skillName)

Quick load a single skill from configured source.

### system.search(query, limit?)

Search available skills by query string.

### system.getSkill(name)

Get a skill by name from the registry.

### system.engine.executeTool(toolName, params)

Execute a skill tool with parameters.

### system.getStorageStats()

Get storage statistics (cache size, skill count, etc.).

## Development

```bash
# Install dependencies
npm install

# Build
npm run build

# Watch mode
npm run dev

# Run tests
npm test

# Run demo
npm run demo
```

## Project Structure

```
src/
├── index.ts          # Main entry, exports createSkillSystem
├── registry.ts       # SkillRegistry - central skill management
├── loader.ts        # SkillLoader - remote/local skill loading
├── engine.ts        # SkillEngine - tool execution
├── storage.ts       # SkillStorage - browser storage adapter
├── parser.ts        # Skill parser
├── compressor.ts   # Context compression
└── types.ts         # TypeScript types

demo/
└── index.html       # Browser demo
```

## License

MIT
