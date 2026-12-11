import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { failToast } from '@/shared/copy';

export async function copyDiagnostics(): Promise<void> {
  try {
    const text = await ipc.diagnosticsExport();
    await navigator.clipboard.writeText(text);
    toast.success('Diagnostics copied');
  } catch (error) {
    failToast('Copy diagnostics', error);
  }
}
