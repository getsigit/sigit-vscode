# Configuration

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `sigit.agent.default` | string | `"sigit"` | Key of the agent used by default, looked up in `sigit.agents`. |
| `sigit.agents` | object | on-device `sigit` | Registry of ACP agents (`{ name, command, args, env }`). |
| `sigit.permission.mode` | enum | `"prompt"` | `prompt`, `allow`, or `deny` for agent-requested actions. |

## Add another ACP agent

The default registry contains only the on-device agent. To add another
ACP-compatible agent, extend `sigit.agents` in your `settings.json`:

```jsonc
{
  "sigit.agents": {
    "sigit": {
      "name": "siGit Code (on-device)",
      "command": "sigit",
      "args": [],
      "env": {}
    },
    "claude-code": {
      "name": "Claude Code (ACP)",
      "command": "claude-code-acp",
      "args": [],
      "env": {}
    },
    "gemini": {
      "name": "Gemini CLI (ACP)",
      "command": "gemini",
      "args": ["--experimental-acp"],
      "env": {}
    }
  },
  "sigit.agent.default": "sigit"
}
```

Then run **`siGit Code: Select Agent`** to switch between them.
