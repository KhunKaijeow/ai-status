export const QUOTA_CLI_SETUP = {
  codex: {
    name: 'Codex',
    cli: 'codex',
    install: 'https://learn.chatgpt.com/docs/codex/cli',
    notes: 'Codex CLI checks ChatGPT quota after a reset without starting a chat. Session files still provide local usage.',
  },
  antigravity: {
    name: 'Antigravity',
    cli: 'agy',
    install: 'https://antigravity.google/docs/cli/',
    notes: 'Antigravity CLI reports account quota and reset times for its model groups.',
  },
  copilot: {
    name: 'GitHub Copilot',
    cli: 'copilot',
    install: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli',
    notes: 'The standalone Copilot CLI reads account quotas. Local session files contain activity and token totals.',
  },
} as const;

export function isQuotaCliProvider(id: unknown): id is keyof typeof QUOTA_CLI_SETUP {
  return typeof id === 'string' && Object.hasOwn(QUOTA_CLI_SETUP, id);
}
