interface FindEscapeHandle {
  isOpen: () => boolean;
  close: () => void;
}

let diffFind: FindEscapeHandle | null = null;
let editorFind: FindEscapeHandle | null = null;

export function registerDiffFind(handle: FindEscapeHandle | null): void {
  diffFind = handle;
}

export function registerEditorFind(handle: FindEscapeHandle | null): void {
  editorFind = handle;
}

export function closeActiveInFileFind(): boolean {
  if (diffFind?.isOpen()) {
    diffFind.close();
    return true;
  }
  if (editorFind?.isOpen()) {
    editorFind.close();
    return true;
  }
  return false;
}