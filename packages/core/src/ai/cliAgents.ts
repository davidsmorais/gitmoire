import {
  AiAbortError,
  AiError,
  isAiAbortError,
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiConfig,
  type AiMessage,
  type AiProvider,
  type AiStreamOptions,
  type CliAgentId,
  type CliRunner,
  type CliStreamRunner,
} from './types';

export const CLI_OUTPUT_FILE = '{OUTPUT_FILE}';

export interface CliAgentSpec {
  id: CliAgentId;
  label: string;
  binary: string;
  promptVia: 'stdin' | 'arg';
  streamsStdout: boolean;
  args: (model: string) => string[];
}

export const CLI_AGENTS: Record<CliAgentId, CliAgentSpec> = {
  claude: {
    id: 'claude',
    label: 'Claude Code',
    binary: 'claude',
    promptVia: 'stdin',
    streamsStdout: true,
    args: (model) => ['-p', '--output-format', 'text', ...(model ? ['--model', model] : [])],
  },
  codex: {
    id: 'codex',
    label: 'Codex CLI',
    binary: 'codex',
    promptVia: 'arg',
    streamsStdout: false,
    args: (model) => [
      'exec',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      ...(model ? ['--model', model] : []),
      '--output-last-message',
      CLI_OUTPUT_FILE,
    ],
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini CLI',
    binary: 'gemini',
    promptVia: 'stdin',
    streamsStdout: true,
    args: (model) => (model ? ['-m', model] : []),
  },
  opencode: {
    id: 'opencode',
    label: 'OpenCode',
    binary: 'opencode',
    promptVia: 'arg',
    streamsStdout: true,
    args: (model) => ['run', ...(model ? ['--model', model] : [])],
  },
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity CLI',
    binary: 'agy',
    promptVia: 'arg',
    streamsStdout: true,
    args: (model) => ['--output-format', 'text', ...(model ? ['--model', model] : []), '-p'],
  },
  cursor: {
    id: 'cursor',
    label: 'Cursor CLI',
    binary: 'agent',
    promptVia: 'arg',
    streamsStdout: true,
    args: (model) => ['-p', '--trust', '--output-format', 'text', ...(model ? ['--model', model] : [])],
  },
  vibe: {
    id: 'vibe',
    label: 'Vibe CLI',
    binary: 'vibe',
    promptVia: 'arg',
    streamsStdout: false,
    args: (model) => [
      '--output',
      'text',
      '--trust',
      ...(model ? ['--model', model] : []),
      '--prompt',
    ],
  },
};

const ANSI_PATTERN = /\u001b(?:\[[0-9;?]*[0-9A-Za-z]|\][^\u0007]*(?:\u0007|\u001b\\))/g;

export function cleanCliOutput(raw: string): string {
  return raw.replace(ANSI_PATTERN, '').trim();
}

export function composeCliPrompt(messages: AiMessage[]): string {
  return messages.map((m) => m.content).join('\n\n');
}

export function cliAgentProvider(
  config: AiConfig,
  run: CliRunner,
  runStream?: CliStreamRunner,
): AiProvider {
  const spec = CLI_AGENTS[config.cliAgent ?? 'claude'];
  const program = config.cliPath || spec.binary;

  const buildRunRequest = (request: AiCompletionRequest) => {
    const prompt = composeCliPrompt(request.messages);
    const baseArgs = spec.args(config.model.trim());
    return {
      program,
      args: spec.promptVia === 'arg' ? [...baseArgs, prompt] : baseArgs,
      stdin: spec.promptVia === 'stdin' ? prompt : '',
      timeoutSecs: 240,
    };
  };

  const complete = async (request: AiCompletionRequest): Promise<AiCompletionResult> => {
    const result = await run(buildRunRequest(request));
    if (result.status !== 0) {
      const detail = cleanCliOutput(result.stderr || result.stdout).slice(0, 300);
      throw new AiError(
        `${spec.label} exited with code ${result.status}${detail ? `: ${detail}` : ''}`,
        spec.id,
        result.status,
      );
    }
    const text = cleanCliOutput(result.output || result.stdout);
    if (!text) throw new AiError(`${spec.label} returned no output`, spec.id);
    return { text, model: config.model || spec.label, provider: spec.id };
  };

  const stream =
    spec.streamsStdout && runStream
      ? async (request: AiCompletionRequest, options?: AiStreamOptions): Promise<AiCompletionResult> => {
          if (options?.signal?.aborted) throw new AiAbortError();
          let streamed = '';
          let result;
          try {
            result = await runStream(buildRunRequest(request), {
              signal: options?.signal,
              onChunk(chunk) {
                const cleaned = chunk.replace(ANSI_PATTERN, '');
                if (!cleaned) return;
                streamed += cleaned;
                options?.onDelta?.(cleaned);
              },
            });
          } catch (error) {
            if (isAiAbortError(error) || options?.signal?.aborted) throw new AiAbortError();
            throw error;
          }
          if (options?.signal?.aborted) throw new AiAbortError();
          if (result.status !== 0) {
            const detail = cleanCliOutput(result.stderr || result.stdout).slice(0, 300);
            throw new AiError(
              `${spec.label} exited with code ${result.status}${detail ? `: ${detail}` : ''}`,
              spec.id,
              result.status,
            );
          }
          const text = cleanCliOutput(result.output || result.stdout || streamed);
          if (!text) throw new AiError(`${spec.label} returned no output`, spec.id);
          return { text, model: config.model || spec.label, provider: spec.id };
        }
      : undefined;

  return {
    id: spec.id,
    label: spec.label,
    complete,
    ...(stream ? { stream } : {}),
    async ping() {
      try {
        const result = await complete({
          messages: [{ role: 'user', content: 'Reply with exactly one word: pong' }],
          maxTokens: 8,
        });
        return result.text.length > 0;
      } catch {
        return false;
      }
    },
  };
}
