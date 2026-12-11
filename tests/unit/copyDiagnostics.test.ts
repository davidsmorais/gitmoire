import { afterEach, expect, test, vi } from 'vitest';
import { ipc } from '@/core/ipc';
import { copyDiagnostics } from '@/features/settings/copyDiagnostics';

vi.mock('@/core/ipc', () => ({ ipc: { diagnosticsExport: vi.fn() } }));

afterEach(() => vi.unstubAllGlobals());

test('starts the clipboard write before the diagnostics IPC resolves', async () => {
  let finishExport!: (text: string) => void;
  vi.mocked(ipc.diagnosticsExport).mockReturnValue(new Promise((resolve) => {
    finishExport = resolve;
  }));
  class DeferredClipboardItem {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  }
  const write = vi.fn(async ([item]: DeferredClipboardItem[]) => {
    await item.data['text/plain'];
  });
  vi.stubGlobal('ClipboardItem', DeferredClipboardItem);
  vi.stubGlobal('navigator', { clipboard: { write } });

  const copying = copyDiagnostics();
  expect(write).toHaveBeenCalledOnce();
  finishExport('redacted report');
  await copying;
  const [[item]] = write.mock.calls[0];
  expect(await (await item.data['text/plain']).text()).toBe('redacted report');
});
