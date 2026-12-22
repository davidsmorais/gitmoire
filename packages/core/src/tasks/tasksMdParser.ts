import { taskSlugWithCollisionBase } from './slug';
import type { Task, TaskStatus } from './types';

const TASKS_FILE = 'TASKS.md';

export function tasksMdRelativePath(): string {
  return TASKS_FILE;
}

interface FenceState {
  open: boolean;
  marker: string;
}

function parseFence(line: string, state: FenceState): boolean {
  const match = line.match(/^(`{3,}|~{3,})/);
  if (!match) return false;
  const marker = match[1];
  if (!state.open) {
    state.open = true;
    state.marker = marker[0];
    return true;
  }
  if (marker[0] === state.marker) {
    state.open = false;
    state.marker = '';
    return true;
  }
  return false;
}

const CHECKBOX = /^(\s*)[-*]\s+\[([ xX])\]\s+(.+)$/;

export function parseTasksMd(content: string): Task[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const tasks: Task[] = [];
  const slugSeen = new Set<string>();
  let group: string | null = null;
  const fence: FenceState = { open: false, marker: '' };

  for (const line of lines) {
    if (parseFence(line, fence)) continue;
    if (fence.open) continue;
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      group = heading[2].trim() || null;
      continue;
    }
    const match = line.match(CHECKBOX);
    if (!match) continue;
    const status: TaskStatus = match[2].toLowerCase() === 'x' ? 'done' : 'open';
    const title = match[3].trim();
    if (!title) continue;
    const slug = taskSlugWithCollisionBase(title, slugSeen);
    tasks.push({
      id: slug,
      key: null,
      title,
      status,
      url: null,
      provider: 'tasks-md',
      group,
    });
  }
  return tasks;
}
