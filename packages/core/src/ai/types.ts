
export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiCompletionRequest {
  messages: AiMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface AiCompletionResult {
  text: string;
  model: string;
  provider: string;
}

export interface AiStreamOptions {
  onDelta?: (delta: string) => void;
  signal?: AbortSignal;
}

export interface AiProvider {
  readonly id: string;
  readonly label: string;
  complete(request: AiCompletionRequest): Promise<AiCompletionResult>;
  stream?(request: AiCompletionRequest, options?: AiStreamOptions): Promise<AiCompletionResult>;
  ping(): Promise<boolean>;
}

export interface HttpRequest {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  body: string;
}

export type HttpClient = (request: HttpRequest) => Promise<HttpResponse>;

export interface HttpStreamHandlers {
  onChunk: (chunk: string) => void;
  signal?: AbortSignal;
}

export interface HttpStreamResult {
  status: number;
  error?: string;
}

export type HttpStreamClient = (
  request: HttpRequest,
  handlers: HttpStreamHandlers,
) => Promise<HttpStreamResult>;

export type CliStreamRunner = (
  request: CliRunRequest,
  handlers: HttpStreamHandlers,
) => Promise<CliRunResult>;

export type AiProviderKind =
  | 'cli'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'ollama'
  | 'lmstudio';

export type CliAgentId = 'claude' | 'codex' | 'gemini' | 'opencode' | 'antigravity' | 'cursor' | 'vibe';

export interface CliAgentInfo {
  id: CliAgentId;
  label: string;
  path: string;
  version: string;
}

export interface CliRunRequest {
  program: string;
  args: string[];
  stdin: string;
  timeoutSecs?: number;
}

export interface CliRunResult {
  status: number;
  stdout: string;
  stderr: string;
  output?: string | null;
}

export type CliRunner = (request: CliRunRequest) => Promise<CliRunResult>;

export interface CliReviewRequest {
  program: string;
  args: string[];
  stdin: string;
  cwd: string;
  timeoutSecs?: number;
  runId?: string;
}

export interface CliReviewLine {
  runId: string;
  stream: 'stdout' | 'stderr';
  line: string;
}

export interface CliReviewDone {
  runId: string;
  status: number;
  cancelled: boolean;
  timedOut: boolean;
  output: string;
  stderr: string;
}

export interface CliSessionInfo {
  id: string;
  title: string;
  updatedAt: number | null;
  createdAt: number | null;
  cwd: string;
  resumeArgs: string[];
}

export type AiConnectionStatus = 'untested' | 'stale' | 'ok' | 'fail';

export type AiReasoningEffort = 'minimal' | 'low' | 'medium' | 'high';

export interface AiConfig {
  provider: AiProviderKind;
  apiKey: string;
  model: string;
  baseUrl?: string;
  cliAgent?: CliAgentId;
  cliPath?: string;
  reasoningEffort?: AiReasoningEffort;
}

export class AiError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export class AiAbortError extends Error {
  constructor(message = 'AI request cancelled') {
    super(message);
    this.name = 'AiAbortError';
  }
}

export function isAiAbortError(error: unknown): boolean {
  return (
    error instanceof AiAbortError ||
    (error instanceof Error && (error.name === 'AbortError' || error.name === 'AiAbortError'))
  );
}
