import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { failToast } from '@/shared/copy';

export async function copyDiagnostics(): Promise<void> {
  try {
    const text = ipc.diagnosticsExport();
    if (typeof ClipboardItem === 'function' && typeof navigator.clipboard.write === 'function') {
      const blob = text.then((report) => new Blob([report], { type: 'text/plain' }));
      await Promise.all([navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]), blob]);
    } else {
      await navigator.clipboard.writeText(await text);
    }
    toast.success('Diagnostics copied');
  } catch (error) {
    failToast('Copy diagnostics', error);
  }
}
