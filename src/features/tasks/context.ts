import {
  LINEAR_KEY_PROVIDER,
  registerBuiltinTaskProviders,
  type HttpRequest,
  type TaskProviderContext,
} from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

registerBuiltinTaskProviders();

export function buildTaskProviderContext(repoPath: string | null, projectId: string | null): TaskProviderContext {
  return {
    repoPath,
    projectId,
    readFile: (path, file) => ipc.readFile(path, file),
    httpRequest: (request) => ipc.httpRequest(request as HttpRequest),
    getApiKey: (providerId) => ipc.aiKeyGet(providerId === 'linear' ? LINEAR_KEY_PROVIDER : providerId),
  };
}
