import { registerTaskProvider } from './registry';
import { linearTaskProvider } from './providers/linearTaskProvider';
import { tasksMdTaskProvider } from './providers/tasksMdProvider';

let registered = false;

export function registerBuiltinTaskProviders(): void {
  if (registered) return;
  registered = true;
  registerTaskProvider(linearTaskProvider);
  registerTaskProvider(tasksMdTaskProvider);
}
